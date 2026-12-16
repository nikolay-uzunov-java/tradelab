begin;

-- Keep the existing risk column and historical values. Canonical preparation now supplies it explicitly.
alter table public.trades
  alter column risk_amount drop expression,
  alter column risk_amount set not null,
  add column fixed_risk_amount numeric(18,2);

-- These three original unnamed checks used percentage-only risk expressions.
do $$
declare
  item record;
  removed integer := 0;
begin
  for item in select conname, pg_get_constraintdef(oid) as definition from pg_constraint
    where conrelid = 'public.trades'::regclass and contype = 'c'
  loop
    if item.definition like '%risk_pct%' and
      (item.definition like '%gross_pnl%' or item.definition like '%net_pnl%' or item.definition like '%net_r%') then
      execute format('alter table public.trades drop constraint %I', item.conname);
      removed := removed + 1;
    end if;
  end loop;
  if removed <> 3 then raise exception 'Unexpected legacy trade financial constraints'; end if;
end;
$$;

alter table public.trades
  add constraint trades_authoritative_risk check (
    risk_amount = coalesce(fixed_risk_amount, balance_before * risk_pct * 0.01)
    and (fixed_risk_amount is null or (
      fixed_risk_amount between 0 and balance_before
      and risk_pct = coalesce(public.trade_ratio(fixed_risk_amount * 100, balance_before), 0)
    ))
  ),
  add constraint trades_gross_pnl_consistent check (gross_pnl = round(risk_amount * gross_r, 2)),
  add constraint trades_net_pnl_consistent check (net_pnl = round(risk_amount * gross_r - fees - commissions, 2));

create or replace function public.prepare_trade(p_id uuid, p_input jsonb, owner_id uuid)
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
  fixed_risk numeric;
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
fixed_risk := public.trade_decimal(p_input->>'fixed_risk_amount', 16, 2);
  if fixed_risk is null then
    risk_pct_value := public.trade_decimal(p_input->>'risk_pct', 3, 12);
    risk := balance * risk_pct_value * 0.01;
  else
    if balance is null or fixed_risk < 0 or fixed_risk > balance then raise invalid_parameter_value; end if;
    risk_pct_value := coalesce(public.trade_ratio(fixed_risk * 100, balance), 0);
    risk := fixed_risk;
  end if;
  fee := public.trade_decimal(p_input->>'fees', 16, 2);
  commission := public.trade_decimal(p_input->>'commissions', 16, 2);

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
  trade_row.risk_amount := risk;
  trade_row.fixed_risk_amount := fixed_risk;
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

create or replace function public.record_trade(p_id uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  prepared public.prepared_trade;
  new_trade public.trades;
  original_digest bytea;
  project_state text;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(3501, (hashtextextended(p_id::text, 0) & 4095)::integer);
  prepared := public.prepare_trade(p_id, p_input, owner_id);
  new_trade := prepared.trade;
  -- Inspect a committed replay before attempting INSERT. A concurrent edit can hold a trade
  -- lock while waiting for the account which quick entry has already locked.
  select request_digest into original_digest from public.trades where id = p_id and user_id = owner_id;
  if found then
    if original_digest = new_trade.request_digest then return p_id; end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;
  perform 1 from public.trading_accounts where user_id = owner_id and id = new_trade.account_id for no key update;
  if not found then raise insufficient_privilege; end if;
  select state into project_state from public.backtesting_projects
    where user_id = owner_id and account_id = new_trade.account_id for share;
  if project_state is not null and project_state <> 'active' then
    raise exception using errcode = 'TL011', message = 'Backtesting project is closed';
  end if;

  insert into public.trades (id, user_id, account_id, strategy_id, strategy_version, request_digest, instrument, trade_date, direction,
    session_name, entry_price, stop_price, notes, outcome_label, higher_timeframe, lower_timeframe,
    duration_days, duration_hours, duration_minutes, entry_at, exit_at, balance_before, risk_pct, risk_amount, fixed_risk_amount, planned_rr,
    gross_r, fees, commissions, gross_pnl, net_pnl, net_r, return_pct, balance_after)
  select new_trade.id, new_trade.user_id, new_trade.account_id, new_trade.strategy_id, new_trade.strategy_version,
    new_trade.request_digest, new_trade.instrument, new_trade.trade_date, new_trade.direction,
    new_trade.session_name, new_trade.entry_price, new_trade.stop_price, new_trade.notes,
    new_trade.outcome_label, new_trade.higher_timeframe, new_trade.lower_timeframe, new_trade.duration_days,
    new_trade.duration_hours, new_trade.duration_minutes, new_trade.entry_at, new_trade.exit_at,
    new_trade.balance_before, new_trade.risk_pct, new_trade.risk_amount, new_trade.fixed_risk_amount, new_trade.planned_rr, new_trade.gross_r, new_trade.fees,
    new_trade.commissions, new_trade.gross_pnl, new_trade.net_pnl, new_trade.net_r, new_trade.return_pct,
    new_trade.balance_after
  -- Concurrent requests for the same trade can collide on any owner-aware unique key.
  on conflict do nothing returning * into new_trade;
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

create or replace function public.edit_trade(p_id uuid, p_expected integer, p_input jsonb, p_request_id uuid)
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
    risk_amount = new_trade.risk_amount,
    fixed_risk_amount = new_trade.fixed_risk_amount,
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

create or replace function public.trade_detail(p_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select (to_jsonb(t) - 'request_digest' - 'user_id') || jsonb_build_object(
    'account', a.name, 'strategy', v.name, 'account_current_balance', a.current_balance::text,
    'settlement_enabled', exists (select 1 from public.trade_settlements st where (st.user_id, st.trade_id) = (t.user_id, t.id)), 'entry_price', t.entry_price::text, 'stop_price', t.stop_price::text,
    'balance_before', t.balance_before::text, 'risk_pct', t.risk_pct::text, 'risk_amount', t.risk_amount::text,
    'fixed_risk_amount', t.fixed_risk_amount::text,
    'planned_rr', t.planned_rr::text, 'gross_r', t.gross_r::text, 'gross_pnl', t.gross_pnl::text,
    'fees', t.fees::text, 'commissions', t.commissions::text, 'net_pnl', t.net_pnl::text, 'net_r', t.net_r::text,
    'return_pct', t.return_pct::text, 'balance_after', t.balance_after::text,
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', r.rule_id, 'name', r.name,
      'description', r.description) order by r.position)
      from public.trade_selected_rules sr join public.strategy_version_rules r on
        (r.user_id, r.strategy_id, r.version, r.rule_id) = (sr.user_id, sr.strategy_id, sr.strategy_version, sr.rule_id)
      where (sr.user_id, sr.trade_id) = (t.user_id, t.id)), '[]'::jsonb),
    'exits', (select jsonb_agg(jsonb_build_object('position', e.position, 'allocation_pct', e.allocation_pct::text,
      'planned_rr', e.planned_rr::text, 'outcome', e.outcome, 'realized_r', e.realized_r::text,
      'take_profit_price', e.take_profit_price::text) order by e.position)
      from public.trade_exits e where (e.user_id, e.trade_id) = (t.user_id, t.id))
  )
  from public.trades t join public.trading_accounts a on (a.user_id, a.id) = (t.user_id, t.account_id)
  join public.strategy_versions v
    on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
  where t.id = p_id;
$$;

create or replace function public.search_trades(p_filters jsonb, p_sort text, p_desc boolean, p_offset integer)
returns setof jsonb language plpgsql stable security invoker set search_path = '' set plan_cache_mode = force_custom_plan
as $$
begin
  if p_sort is null or p_sort not in ('date','created','pnl','return','rr','r','duration')
    or p_desc is null or p_offset is null or p_offset < 0
    or jsonb_typeof(p_filters) is distinct from 'object' or octet_length(p_filters::text) > 4000 then
    raise invalid_parameter_value;
  end if;

  -- Let the owner/date index find the page, then enrich just its rows.
  if p_sort = 'date' and p_desc and (p_filters - 'state' - 'account') = '{}'::jsonb then
    return query
    with page as materialized (
      select t.id, t.user_id, t.account_id, t.strategy_id, t.strategy_version, t.instrument,
        t.trade_date, t.created_at, t.direction, t.net_pnl, t.risk_amount, t.fixed_risk_amount, t.planned_rr, t.net_r, t.return_pct
      from public.trades t
      where t.user_id = (select auth.uid())
        and (t.deleted_at is not null) = coalesce(p_filters->>'state' = 'deleted', false)
        and (p_filters->>'account' is null or t.account_id = (p_filters->>'account')::uuid)
      order by t.trade_date desc, t.created_at desc, t.id desc
      limit 31 offset p_offset
    )
    select jsonb_build_object('id', t.id, 'instrument', t.instrument, 'trade_date', t.trade_date,
      'direction', t.direction, 'account', a.name, 'strategy', v.name,
      'strategy_version', t.strategy_version, 'net_pnl', t.net_pnl::text, 'risk_amount', t.risk_amount::text, 'fixed_risk_amount', t.fixed_risk_amount::text,
      'planned_rr', t.planned_rr::text, 'net_r', t.net_r::text, 'return_pct', t.return_pct::text)
    from page t join public.trading_accounts a
      on (a.user_id, a.id) = (t.user_id, t.account_id)
    join public.strategy_versions v
      on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
    order by t.trade_date desc, t.created_at desc, t.id desc;
    return;
  end if;

  return query
  select jsonb_build_object('id', t.id, 'instrument', t.instrument, 'trade_date', t.trade_date,
    'direction', t.direction, 'account', a.name, 'strategy', v.name,
    'strategy_version', t.strategy_version, 'net_pnl', t.net_pnl::text, 'risk_amount', t.risk_amount::text, 'fixed_risk_amount', t.fixed_risk_amount::text,
      'planned_rr', t.planned_rr::text, 'net_r', t.net_r::text, 'return_pct', t.return_pct::text)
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

create or replace function public.create_ledger_account(p_id uuid, p_name text, p_type text, p_opening text, p_risk text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  opening numeric := public.trade_decimal(p_opening, 16, 2);
  risk numeric := public.trade_decimal(p_risk, 3, 12);
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null then raise invalid_parameter_value; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text, 3502));
  insert into public.trading_accounts (id, user_id, name, account_type, initial_balance, current_balance, default_risk_pct)
  values (p_id, owner_id, btrim(p_name), p_type, opening, opening, risk) on conflict (id) do nothing;
  if found then return p_id; end if;
  if exists (select 1 from public.trading_accounts where id = p_id and user_id = owner_id
      and name = btrim(p_name) and account_type = p_type and initial_balance = opening and default_risk_pct = risk) then
    return p_id;
  end if;
  raise exception using errcode = 'TL005', message = 'Account request already used';
end;
$$;

create unique index trading_accounts_owner_type_key on public.trading_accounts(user_id, id, account_type);
create index trades_owner_account_active_date on public.trades (user_id, account_id, trade_date desc, created_at desc, id desc)
  where deleted_at is null;

create table public.backtesting_projects (
  id uuid primary key,
  user_id uuid not null,
  account_id uuid not null unique check (account_id = id),
  account_type text not null default 'backtesting' check (account_type = 'backtesting'),
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 4000),
  strategy_id uuid not null,
  strategy_version integer not null,
  defaults jsonb not null check (jsonb_typeof(defaults) = 'object'),
  state text not null default 'active' check (state in ('active', 'completed', 'archived')),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  creation_digest bytea not null check (octet_length(creation_digest) = 32),
  foreign key (user_id, account_id, account_type) references public.trading_accounts(user_id, id, account_type) on delete cascade,
  foreign key (user_id, strategy_id, strategy_version) references public.strategy_versions(user_id, strategy_id, version)
);
create index backtesting_projects_owner_created on public.backtesting_projects(user_id, created_at desc, id);
alter table public.backtesting_projects enable row level security;
create policy backtesting_projects_read_own on public.backtesting_projects for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.backtesting_projects from public, anon, authenticated, service_role;
grant select (id, user_id, account_id, account_type, name, description, strategy_id, strategy_version, defaults,
  state, revision, created_at, updated_at) on public.backtesting_projects to authenticated;

create function public.save_backtesting_project(p_id uuid, p_expected integer, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved public.backtesting_projects;
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  project_name text := btrim(p_input->>'name', whitespace);
  description_value text := nullif(btrim(p_input->>'description', whitespace), '');
  strategy uuid := (p_input->>'strategy_id')::uuid;
  version_number integer := (p_input->>'strategy_version')::integer;
  instrument text := btrim(p_input->>'instrument', whitespace);
  htf text := btrim(p_input->>'higher_timeframe', whitespace);
  ltf text := btrim(p_input->>'lower_timeframe', whitespace);
  session_name text := nullif(btrim(p_input->>'session_name', whitespace), '');
  direction text := p_input->>'direction';
  risk_mode text := p_input->>'risk_mode';
  amount numeric;
  opening numeric;
  date_from date := (p_input->>'date_from')::date;
  date_to date := (p_input->>'date_to')::date;
  trade_target integer := (p_input->>'trade_target')::integer;
  chosen uuid[];
  item jsonb;
  plan jsonb := '[]'::jsonb;
  allocation numeric := 0;
  share numeric;
  rr numeric;
  settings jsonb;
  digest bytea;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null or p_expected is null or p_expected < 0
    or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 1000000
    or coalesce(char_length(project_name), 0) not between 1 and 80 or char_length(description_value) > 4000
    or coalesce(char_length(instrument), 0) not between 1 and 80 or char_length(session_name) > 80
    or coalesce(char_length(htf), 0) not between 1 and 40 or coalesce(char_length(ltf), 0) not between 1 and 40
    or direction not in ('long', 'short')
    or risk_mode is null or risk_mode not in ('percentage', 'fixed')
    or trade_target not between 1 and 1000000
    or (p_input->>'date_from') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    or (p_input->>'date_to') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    or date_from > date_to
    or jsonb_typeof(p_input->'rule_ids') is distinct from 'array'
    or jsonb_typeof(p_input->'targets') is distinct from 'array' then
    raise invalid_parameter_value;
  end if;
  if not exists (select 1 from public.strategy_versions s
    where (s.user_id, s.strategy_id, s.version) = (owner_id, strategy, version_number)) then
    raise insufficient_privilege;
  end if;
  select coalesce(array_agg(distinct value::uuid order by value::uuid), '{}'::uuid[]) into chosen
    from jsonb_array_elements_text(p_input->'rule_ids');
  if exists (select 1 from unnest(chosen) as selected(id) where not exists (
    select 1 from public.strategy_version_rules r
    where (r.user_id, r.strategy_id, r.version, r.rule_id) = (owner_id, strategy, version_number, selected.id)
  )) then raise insufficient_privilege; end if;

  amount := case risk_mode when 'fixed' then public.trade_decimal(p_input->>'risk_value', 16, 2)
    else public.trade_decimal(p_input->>'risk_value', 3, 12) end;
  if amount is null or amount < 0 or (risk_mode = 'percentage' and amount > 100)
    or jsonb_array_length(p_input->'targets') not between 1 and 2 then raise invalid_parameter_value; end if;
  for item in select value from jsonb_array_elements(p_input->'targets') loop
    share := public.trade_decimal(item->>'allocation_pct', 3, 12);
    rr := public.trade_decimal(item->>'planned_rr', 4, 12);
    if share is null or share <= 0 or share > 100 or rr is null or rr <= 0 then raise invalid_parameter_value; end if;
    allocation := allocation + share;
    plan := plan || jsonb_build_array(jsonb_build_object('allocation_pct', trim_scale(share)::text, 'planned_rr', trim_scale(rr)::text));
  end loop;
  if allocation <> 100 then raise invalid_parameter_value; end if;
  settings := jsonb_build_object('instrument', instrument, 'higher_timeframe', htf, 'lower_timeframe', ltf,
    'session_name', session_name, 'direction', direction, 'risk_mode', risk_mode, 'risk_value', trim_scale(amount)::text,
    'rule_ids', chosen, 'targets', plan, 'date_from', date_from, 'date_to', date_to, 'trade_target', trade_target);

  if p_expected = 0 then
    opening := public.trade_decimal(p_input->>'initial_balance', 16, 2);
    if opening is null or opening < 0 or (risk_mode = 'fixed' and amount > opening) then raise invalid_parameter_value; end if;
    digest := sha256(convert_to(jsonb_build_array(project_name, description_value, strategy, version_number,
      trim_scale(opening)::text, settings)::text, 'UTF8'));
    perform pg_advisory_xact_lock(hashtextextended(p_id::text, 3502));
    select * into saved from public.backtesting_projects where user_id = owner_id and id = p_id;
    if found then
      if saved.creation_digest = digest then return p_id; end if;
      raise exception using errcode = 'TL003', message = 'Backtesting request identity already used';
    end if;
    -- Serialize with ordinary account creation. A pre-existing account is never adopted.
    if exists (select 1 from public.trading_accounts where id = p_id) then
      raise exception using errcode = 'TL003', message = 'Backtesting request identity already used';
    end if;
    perform public.create_ledger_account(p_id, project_name, 'backtesting', opening::text,
      case risk_mode when 'percentage' then amount::text else '0' end);
    insert into public.backtesting_projects(id, user_id, account_id, name, description, strategy_id,
      strategy_version, defaults, creation_digest)
    values (p_id, owner_id, p_id, project_name, description_value, strategy, version_number, settings, digest);
  else
    select * into saved from public.backtesting_projects where user_id = owner_id and id = p_id for no key update;
    if not found then raise insufficient_privilege; end if;
    if saved.revision <> p_expected then raise exception using errcode = 'TL009', message = 'Backtesting settings changed'; end if;
    if saved.state <> 'active' then raise exception using errcode = 'TL011', message = 'Backtesting project is closed'; end if;
    if (saved.name, saved.description, saved.strategy_id, saved.strategy_version, saved.defaults)
      is distinct from (project_name, description_value, strategy, version_number, settings) then
      update public.backtesting_projects set name = project_name, description = description_value, strategy_id = strategy,
        strategy_version = version_number, defaults = settings, revision = revision + 1, updated_at = clock_timestamp()
      where id = p_id and user_id = owner_id;
    end if;
  end if;
  return p_id;
end;
$$;

create function public.set_backtesting_state(p_id uuid, p_expected integer, p_state text)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  saved public.backtesting_projects;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_expected is null or p_expected < 1 or p_state is null or p_state not in ('active', 'completed', 'archived')
  then raise invalid_parameter_value; end if;
  select * into saved from public.backtesting_projects where user_id = owner_id and id = p_id for no key update;
  if not found then raise insufficient_privilege; end if;
  if saved.revision <> p_expected then raise exception using errcode = 'TL009', message = 'Backtesting settings changed'; end if;
  if saved.state = p_state then return saved.revision; end if;
  if p_state = 'completed' and saved.state <> 'active' then raise invalid_parameter_value; end if;
  update public.backtesting_projects set state = p_state, revision = revision + 1, updated_at = clock_timestamp()
    where id = p_id and user_id = owner_id returning revision into saved.revision;
  return saved.revision;
end;
$$;

create function public.backtesting_workspaces(p_ids uuid[] default null, p_offset integer default 0)
returns setof jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_offset is null or p_offset < 0 or (p_ids is not null and cardinality(p_ids) not between 1 and 4)
    then raise invalid_parameter_value; end if;
  return query
    select jsonb_build_object('id', a.id, 'account_name', a.name, 'initial_balance', a.initial_balance::text,
      'current_balance', a.current_balance::text, 'default_risk_pct', a.default_risk_pct::text,
      'project', case when p.id is not null then jsonb_build_object('name', p.name, 'description', p.description,
        'strategy_id', p.strategy_id, 'strategy_version', p.strategy_version, 'strategy_name', v.name,
        'defaults', p.defaults, 'state', p.state, 'revision', p.revision, 'updated_at', p.updated_at) end)
    from public.trading_accounts a
    left join public.backtesting_projects p on (p.user_id, p.account_id) = (a.user_id, a.id)
    left join public.strategy_versions v on (v.user_id, v.strategy_id, v.version) = (p.user_id, p.strategy_id, p.strategy_version)
    where a.user_id = owner_id and a.account_type = 'backtesting' and (p_ids is null or a.id = any(p_ids))
    order by a.created_at desc, a.id desc limit 21 offset p_offset;
end;
$$;

create function public.record_backtesting_trade(p_account uuid, p_expected integer, p_id uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  balance numeric;
  expected_balance numeric;
  project public.backtesting_projects;
  scoped jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_account is null or p_id is null or p_expected is null or p_expected < 0
    or jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 1000000
    or (p_input->>'account_id')::uuid is distinct from p_account then raise invalid_parameter_value; end if;
  expected_balance := public.trade_decimal(p_input->>'balance_before', 16, 2);
  if expected_balance is null or expected_balance < 0 then raise invalid_parameter_value; end if;
  scoped := p_input || jsonb_build_object('_backtesting_revision', p_expected);
  -- An ordinary recorder using the same trade UUID takes the same lock before inserting.
  perform pg_advisory_xact_lock(3501, (hashtextextended(p_id::text, 0) & 4095)::integer);
  select current_balance into balance from public.trading_accounts
    where user_id = owner_id and id = p_account and account_type = 'backtesting' for no key update;
  if not found then raise insufficient_privilege; end if;
  if exists (select 1 from public.trades t where t.user_id = owner_id and t.id = p_id) then
    -- The canonical record function verifies the original request digest before allowing a replay.
    return public.record_trade(p_id, scoped);
  end if;
  select * into project from public.backtesting_projects
    where user_id = owner_id and account_id = p_account for share;
  if coalesce(project.revision, 0) <> p_expected then
    raise exception using errcode = 'TL009', message = 'Backtesting settings changed';
  end if;
  if project.state is not null and project.state <> 'active' then
    raise exception using errcode = 'TL011', message = 'Backtesting project is closed';
  end if;
  if balance is distinct from expected_balance then
    raise exception using errcode = 'TL010', message = 'The virtual balance changed';
  end if;
  if (p_input->>'trade_date')::date > (clock_timestamp() at time zone 'UTC')::date then raise invalid_parameter_value; end if;
  return public.record_trade(p_id, scoped);
end;
$$;

revoke all on function public.save_backtesting_project(uuid, integer, jsonb),
  public.set_backtesting_state(uuid, integer, text), public.backtesting_workspaces(uuid[], integer),
  public.record_backtesting_trade(uuid, integer, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.save_backtesting_project(uuid, integer, jsonb),
  public.set_backtesting_state(uuid, integer, text), public.backtesting_workspaces(uuid[], integer),
  public.record_backtesting_trade(uuid, integer, uuid, jsonb) to authenticated;

commit;
