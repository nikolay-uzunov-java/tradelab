begin;

alter table public.trades
  add column revision integer not null default 1 check (revision > 0),
  add column deleted_at timestamptz,
  add column updated_at timestamptz;
update public.trades set updated_at = created_at;
alter table public.trades alter column updated_at set not null, alter column updated_at set default now();
create index trades_owner_state_date on public.trades (user_id, (deleted_at is not null), trade_date desc, created_at desc, id desc);

create table public.trade_revisions (
  user_id uuid not null,
  trade_id uuid not null,
  revision integer not null check (revision > 0),
  operation text not null check (operation in ('created', 'edited', 'deleted', 'restored')),
  recorded_at timestamptz not null default clock_timestamp(),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  request_id uuid,
  request_digest bytea check (request_digest is null or octet_length(request_digest) = 32),
  primary key (user_id, trade_id, revision),
  unique (user_id, trade_id, request_id),
  foreign key (user_id, trade_id) references public.trades(user_id, id) on delete cascade
);

alter table public.trade_revisions enable row level security;
create policy trade_revisions_read_own on public.trade_revisions for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.trade_revisions from public, anon, authenticated, service_role;
grant select (trade_id, revision, operation, recorded_at, snapshot) on public.trade_revisions to authenticated;

insert into public.trade_revisions (user_id, trade_id, revision, operation, recorded_at, snapshot)
select user_id, id, revision, 'created', created_at, public.trade_detail(id) from public.trades;

create type public.prepared_trade as (
  trade public.trades,
  exits public.trade_exits[],
  rules uuid[]
);

create function public.prepare_trade(p_id uuid, p_input jsonb, owner_id uuid)
returns public.prepared_trade language plpgsql set search_path = ''
as $$
declare
  trade_row public.trades;
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  account_id_value uuid;
  strategy_id_value uuid;
  version_value integer;
  payload_digest bytea;
  portion jsonb;
  exits public.trade_exits[] := '{}';
  exit_row public.trade_exits;
  rule_ids uuid[];
  allocation numeric := 0;
  planned numeric := 0;
  realized numeric := 0;
  balance numeric;
  risk_pct_value numeric;
  risk numeric;
  fee numeric;
  commission numeric;
  gross numeric;
  net numeric;
  entry_time timestamptz;
  exit_time timestamptz;
  price numeric;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null or jsonb_typeof(p_input) is distinct from 'object'
    or octet_length(p_input::text) > 1000000
    or jsonb_typeof(p_input->'rule_ids') is distinct from 'array'
    or jsonb_typeof(p_input->'exits') is distinct from 'array' then
    raise invalid_parameter_value;
  end if;

  account_id_value := (p_input->>'account_id')::uuid;
  strategy_id_value := (p_input->>'strategy_id')::uuid;
  version_value := (p_input->>'strategy_version')::integer;
  if not exists (select 1 from public.trading_accounts where user_id = owner_id and id = account_id_value)
    or not exists (select 1 from public.strategy_versions where user_id = owner_id
      and strategy_id = strategy_id_value and version = version_value) then
    raise insufficient_privilege;
  end if;

  select coalesce(array_agg(value::uuid order by value::uuid), '{}'::uuid[]) into rule_ids
    from jsonb_array_elements_text(p_input->'rule_ids') as selected(value);
  payload_digest := sha256(convert_to(jsonb_set(p_input, '{rule_ids}', to_jsonb(rule_ids))::text, 'UTF8'));

  balance := public.trade_decimal(p_input->>'balance_before', 16, 2);
  risk_pct_value := public.trade_decimal(p_input->>'risk_pct', 3, 12);
  fee := public.trade_decimal(p_input->>'fees', 16, 2);
  commission := public.trade_decimal(p_input->>'commissions', 16, 2);
  risk := balance * risk_pct_value * 0.01;

  if jsonb_array_length(p_input->'exits') not between 1 and 2 then raise invalid_parameter_value; end if;
  for portion in select value from jsonb_array_elements(p_input->'exits') loop
    if jsonb_typeof(portion) is distinct from 'object' then raise invalid_parameter_value; end if;
    exit_row.user_id := owner_id;
    exit_row.trade_id := p_id;
    exit_row.position := cardinality(exits) + 1;
    exit_row.allocation_pct := public.trade_decimal(portion->>'allocation_pct', 3, 12);
    exit_row.planned_rr := public.trade_decimal(portion->>'planned_rr', 4, 12);
    price := public.trade_decimal(portion->>'take_profit_price', 18, 12);
    exit_row.take_profit_price := price;
    exit_row.outcome := portion->>'outcome';
    exit_row.realized_r := case exit_row.outcome
      when 'sl' then -1
      when 'be' then 0
      when 'tp' then coalesce(public.trade_decimal(portion->>'actual_r', 4, 12), exit_row.planned_rr)
      when 'custom' then public.trade_decimal(portion->>'actual_r', 4, 12)
    end;
    allocation := allocation + exit_row.allocation_pct;
    planned := planned + exit_row.allocation_pct * exit_row.planned_rr * 0.01;
    realized := realized + exit_row.allocation_pct * exit_row.realized_r * 0.01;
    exits := array_append(exits, exit_row);
  end loop;
  if allocation is distinct from 100::numeric then raise invalid_parameter_value; end if;
  gross := round(risk * realized, 2);
  net := round(risk * realized - fee - commission, 2);

  if (p_input->>'entry_at' is not null and p_input->>'entry_at' !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00Z$')
    or (p_input->>'exit_at' is not null and p_input->>'exit_at' !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:00Z$')
    or (p_input->>'trade_date') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$' then
    raise invalid_datetime_format;
  end if;
  entry_time := (p_input->>'entry_at')::timestamptz;
  exit_time := (p_input->>'exit_at')::timestamptz;

  trade_row.id := p_id;
  trade_row.user_id := owner_id;
  trade_row.account_id := account_id_value;
  trade_row.strategy_id := strategy_id_value;
  trade_row.strategy_version := version_value;
  trade_row.request_digest := payload_digest;
  trade_row.instrument := btrim(p_input->>'instrument', whitespace);
  trade_row.trade_date := (p_input->>'trade_date')::date;
  trade_row.direction := p_input->>'direction';
  trade_row.session_name := btrim(p_input->>'session_name', whitespace);
  trade_row.entry_price := public.trade_decimal(p_input->>'entry_price', 18, 12);
  trade_row.stop_price := public.trade_decimal(p_input->>'stop_price', 18, 12);
  trade_row.notes := nullif(btrim(p_input->>'notes', whitespace), '');
  trade_row.outcome_label := btrim(p_input->>'outcome_label', whitespace);
  trade_row.higher_timeframe := btrim(p_input->>'higher_timeframe', whitespace);
  trade_row.lower_timeframe := btrim(p_input->>'lower_timeframe', whitespace);
  trade_row.duration_days := (p_input->>'duration_days')::integer;
  trade_row.duration_hours := (p_input->>'duration_hours')::integer;
  trade_row.duration_minutes := (p_input->>'duration_minutes')::integer;
  trade_row.entry_at := entry_time;
  trade_row.exit_at := exit_time;
  trade_row.balance_before := balance;
  trade_row.risk_pct := risk_pct_value;
  trade_row.planned_rr := planned;
  trade_row.gross_r := realized;
  trade_row.fees := fee;
  trade_row.commissions := commission;
  trade_row.gross_pnl := gross;
  trade_row.net_pnl := net;
  trade_row.net_r := public.trade_ratio(net, risk);
  trade_row.return_pct := public.trade_ratio(net * 100, balance);
  trade_row.balance_after := balance + net;
  return row(trade_row, exits, rule_ids)::public.prepared_trade;
end;
$$;

create function public.write_trade_children(p_trade public.trades, p_exits public.trade_exits[], p_rules uuid[])
returns void language sql set search_path = ''
as $$
  insert into public.trade_selected_rules (user_id, trade_id, strategy_id, strategy_version, rule_id)
    select p_trade.user_id, p_trade.id, p_trade.strategy_id, p_trade.strategy_version, rule_id
    from unnest(p_rules) as selected(rule_id);
  insert into public.trade_exits select * from unnest(p_exits);
$$;

create function public.append_trade_revision(p_trade public.trades, p_operation text, p_request uuid, p_digest bytea)
returns void language sql set search_path = ''
as $$
  insert into public.trade_revisions (user_id, trade_id, revision, operation, recorded_at, snapshot, request_id, request_digest)
  values (p_trade.user_id, p_trade.id, p_trade.revision, p_operation, p_trade.updated_at,
    public.trade_detail(p_trade.id), p_request, p_digest);
$$;

create or replace function public.record_trade(p_id uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  prepared public.prepared_trade;
  new_trade public.trades;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  prepared := public.prepare_trade(p_id, p_input, owner_id);
  new_trade := prepared.trade;

  insert into public.trades (id, user_id, account_id, strategy_id, strategy_version, request_digest, instrument, trade_date, direction,
    session_name, entry_price, stop_price, notes, outcome_label, higher_timeframe, lower_timeframe,
    duration_days, duration_hours, duration_minutes, entry_at, exit_at, balance_before, risk_pct, planned_rr,
    gross_r, fees, commissions, gross_pnl, net_pnl, net_r, return_pct, balance_after)
  select new_trade.id, new_trade.user_id, new_trade.account_id, new_trade.strategy_id, new_trade.strategy_version,
    new_trade.request_digest, new_trade.instrument, new_trade.trade_date, new_trade.direction,
    new_trade.session_name, new_trade.entry_price, new_trade.stop_price, new_trade.notes,
    new_trade.outcome_label, new_trade.higher_timeframe, new_trade.lower_timeframe, new_trade.duration_days,
    new_trade.duration_hours, new_trade.duration_minutes, new_trade.entry_at, new_trade.exit_at,
    new_trade.balance_before, new_trade.risk_pct, new_trade.planned_rr, new_trade.gross_r, new_trade.fees,
    new_trade.commissions, new_trade.gross_pnl, new_trade.net_pnl, new_trade.net_r, new_trade.return_pct,
    new_trade.balance_after
  on conflict (id) do nothing returning * into new_trade;
  if not found then
    if exists (select 1 from public.trades where id = p_id and user_id = owner_id
       and request_digest = (prepared.trade).request_digest) then
      return p_id;
    end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;
  perform public.write_trade_children(new_trade, prepared.exits, prepared.rules);
  perform public.append_trade_revision(new_trade, 'created', null, null);
  return p_id;
end;
$$;

create function public.edit_trade(p_id uuid, p_expected integer, p_input jsonb, p_request_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_trade public.trades;
  prepared public.prepared_trade;
  new_trade public.trades;
  replay public.trade_revisions;
  prior_exits jsonb;
  prior_rules uuid[];
  ignored constant text[] := array['request_digest', 'revision', 'created_at', 'updated_at', 'deleted_at', 'risk_amount'];
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_expected is null or p_expected < 1 or p_request_id is null then raise invalid_parameter_value; end if;
  select * into current_trade from public.trades where user_id = owner_id and id = p_id for update;
  if not found then raise insufficient_privilege; end if;

  prepared := public.prepare_trade(p_id, p_input, owner_id);
  new_trade := prepared.trade;
  select * into replay from public.trade_revisions
    where user_id = owner_id and trade_id = p_id and request_id = p_request_id;
  if found then
    if replay.operation = 'edited' and replay.revision - 1 = p_expected and replay.request_digest = new_trade.request_digest then
      return replay.revision;
    end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;
  if current_trade.revision <> p_expected or current_trade.deleted_at is not null then
    raise exception using errcode = 'TL004', message = 'Trade changed since it was opened';
  end if;

  select coalesce(jsonb_agg(to_jsonb(e) order by position), '[]'::jsonb) into prior_exits
    from public.trade_exits e where e.user_id = owner_id and e.trade_id = p_id;
  select coalesce(array_agg(rule_id order by rule_id), '{}'::uuid[]) into prior_rules
    from public.trade_selected_rules where user_id = owner_id and trade_id = p_id;
  if to_jsonb(current_trade) - ignored = to_jsonb(new_trade) - ignored
    and prior_exits = to_jsonb(prepared.exits) and prior_rules = prepared.rules then
    return current_trade.revision;
  end if;

  delete from public.trade_selected_rules where user_id = owner_id and trade_id = p_id;
  delete from public.trade_exits where user_id = owner_id and trade_id = p_id;
  update public.trades set
    account_id = new_trade.account_id,
    strategy_id = new_trade.strategy_id,
    strategy_version = new_trade.strategy_version,
    instrument = new_trade.instrument,
    trade_date = new_trade.trade_date,
    direction = new_trade.direction,
    session_name = new_trade.session_name,
    entry_price = new_trade.entry_price,
    stop_price = new_trade.stop_price,
    notes = new_trade.notes,
    outcome_label = new_trade.outcome_label,
    higher_timeframe = new_trade.higher_timeframe,
    lower_timeframe = new_trade.lower_timeframe,
    duration_days = new_trade.duration_days,
    duration_hours = new_trade.duration_hours,
    duration_minutes = new_trade.duration_minutes,
    entry_at = new_trade.entry_at,
    exit_at = new_trade.exit_at,
    balance_before = new_trade.balance_before,
    risk_pct = new_trade.risk_pct,
    planned_rr = new_trade.planned_rr,
    gross_r = new_trade.gross_r,
    fees = new_trade.fees,
    commissions = new_trade.commissions,
    gross_pnl = new_trade.gross_pnl,
    net_pnl = new_trade.net_pnl,
    net_r = new_trade.net_r,
    return_pct = new_trade.return_pct,
    balance_after = new_trade.balance_after,
    revision = current_trade.revision + 1, updated_at = clock_timestamp()
  where user_id = owner_id and id = p_id returning * into current_trade;
  perform public.write_trade_children(current_trade, prepared.exits, prepared.rules);
  perform public.append_trade_revision(current_trade, 'edited', p_request_id, new_trade.request_digest);
  return current_trade.revision;
end;
$$;

create function public.set_trade_deleted(p_id uuid, p_expected integer, p_deleted boolean, p_request_id uuid)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_trade public.trades;
  replay public.trade_revisions;
  action text := case when p_deleted then 'deleted' else 'restored' end;
  changed_at timestamptz;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_expected is null or p_expected < 1 or p_request_id is null or p_deleted is null then raise invalid_parameter_value; end if;
  select * into current_trade from public.trades where user_id = owner_id and id = p_id for update;
  if not found then raise insufficient_privilege; end if;
  select * into replay from public.trade_revisions
    where user_id = owner_id and trade_id = p_id and request_id = p_request_id;
  if found then
    if replay.operation = action and replay.revision - 1 = p_expected then return replay.revision; end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;
  if current_trade.revision <> p_expected then
    raise exception using errcode = 'TL004', message = 'Trade changed since it was opened';
  end if;
  if (current_trade.deleted_at is not null) = p_deleted then return current_trade.revision; end if;

  changed_at := clock_timestamp();
  update public.trades set deleted_at = case when p_deleted then changed_at end,
    revision = current_trade.revision + 1, updated_at = changed_at
  where user_id = owner_id and id = p_id returning * into current_trade;
  perform public.append_trade_revision(current_trade, action, p_request_id, null);
  return current_trade.revision;
end;
$$;

create function public.search_trades(p_filters jsonb, p_sort text, p_desc boolean, p_offset integer)
returns setof jsonb language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_sort is null or p_sort not in ('date','created','pnl','return','rr','r','duration')
    or p_desc is null or p_offset is null or p_offset < 0
    or jsonb_typeof(p_filters) is distinct from 'object' or octet_length(p_filters::text) > 4000 then
    raise invalid_parameter_value;
  end if;

  return query
  select jsonb_build_object('id', t.id, 'instrument', t.instrument, 'trade_date', t.trade_date,
    'direction', t.direction, 'account', a.name, 'strategy', v.name,
    'strategy_version', t.strategy_version, 'net_pnl', t.net_pnl::text)
  from public.trades t join public.trading_accounts a
    on (a.user_id, a.id) = (t.user_id, t.account_id)
  join public.strategy_versions v
    on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
  cross join lateral (select case p_sort
    when 'created' then extract(epoch from t.created_at)
    when 'pnl' then t.net_pnl
    when 'return' then t.return_pct
    when 'rr' then t.planned_rr
    when 'r' then t.net_r
    when 'duration' then (t.duration_days::bigint * 1440 + t.duration_hours * 60 + t.duration_minutes)::numeric
  end as sort_value) s
  where (t.deleted_at is not null) = coalesce(p_filters->>'state' = 'deleted', false)
    and (p_filters->>'account' is null or t.account_id = (p_filters->>'account')::uuid)
    and (p_filters->>'instrument' is null or strpos(lower(t.instrument), lower(p_filters->>'instrument')) > 0)
    and (p_filters->>'strategy' is null or t.strategy_id = (p_filters->>'strategy')::uuid)
    and (p_filters->>'version' is null or t.strategy_version = (p_filters->>'version')::integer)
    and (p_filters->>'direction' is null or t.direction = p_filters->>'direction')
    and (p_filters->>'result' is null or case p_filters->>'result'
      when 'win' then t.net_pnl > 0 when 'loss' then t.net_pnl < 0 when 'even' then t.net_pnl = 0 else false end)
    and (p_filters->>'session' is null or lower(t.session_name) = lower(p_filters->>'session'))
    and (p_filters->>'htf' is null or lower(t.higher_timeframe) = lower(p_filters->>'htf'))
    and (p_filters->>'ltf' is null or lower(t.lower_timeframe) = lower(p_filters->>'ltf'))
    and (p_filters->>'rrMin' is null or t.planned_rr >= (p_filters->>'rrMin')::numeric)
    and (p_filters->>'rrMax' is null or t.planned_rr <= (p_filters->>'rrMax')::numeric)
    and (p_filters->>'pnlMin' is null or t.net_pnl >= (p_filters->>'pnlMin')::numeric)
    and (p_filters->>'pnlMax' is null or t.net_pnl <= (p_filters->>'pnlMax')::numeric)
    and (p_filters->>'from' is null or t.trade_date >= (p_filters->>'from')::date)
    and (p_filters->>'to' is null or t.trade_date <= (p_filters->>'to')::date)
    and (p_filters->>'q' is null
      or strpos(lower(t.instrument), lower(p_filters->>'q')) > 0
      or strpos(lower(v.name), lower(p_filters->>'q')) > 0
      or strpos(lower(coalesce(t.notes, '')), lower(p_filters->>'q')) > 0)
  order by case when p_sort = 'date' and p_desc then t.trade_date end desc nulls last,
    case when p_sort = 'date' and not p_desc then t.trade_date end asc nulls last,
    case when p_desc then s.sort_value end desc nulls last,
    case when not p_desc then s.sort_value end asc nulls last, t.trade_date desc, t.created_at desc, t.id desc
  limit 31 offset p_offset;
end;
$$;

create or replace function public.list_trades(p_offset integer)
returns setof jsonb language sql stable set search_path = ''
as $$
  select * from public.search_trades('{}', 'date', true, greatest(0, p_offset));
$$;

revoke all on function public.prepare_trade(uuid, jsonb, uuid),
  public.write_trade_children(public.trades, public.trade_exits[], uuid[]),
  public.append_trade_revision(public.trades, text, uuid, bytea),
  public.edit_trade(uuid, integer, jsonb, uuid), public.set_trade_deleted(uuid, integer, boolean, uuid),
  public.search_trades(jsonb, text, boolean, integer) from public, anon, authenticated, service_role;
grant execute on function public.edit_trade(uuid, integer, jsonb, uuid),
  public.set_trade_deleted(uuid, integer, boolean, uuid), public.search_trades(jsonb, text, boolean, integer) to authenticated;

commit;
