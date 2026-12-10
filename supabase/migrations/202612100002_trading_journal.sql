begin;

create table public.trades (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null,
  strategy_id uuid not null,
  strategy_version integer not null,
  request_digest bytea not null check (octet_length(request_digest) = 32),
  instrument text not null check (char_length(instrument) between 1 and 80),
  trade_date date not null check (trade_date between date '1000-01-01' and date '9999-12-31'),
  direction text not null check (direction in ('long', 'short')),
  session_name text not null check (char_length(session_name) between 1 and 80),
  entry_price numeric(30,12) check (entry_price > 0),
  stop_price numeric(30,12) check (stop_price > 0),
  notes text check (char_length(notes) <= 8000),
  outcome_label text not null check (char_length(outcome_label) between 1 and 80),
  higher_timeframe text not null check (char_length(higher_timeframe) between 1 and 40),
  lower_timeframe text not null check (char_length(lower_timeframe) between 1 and 40),
  duration_days integer not null check (duration_days between 0 and 999999),
  duration_hours integer not null check (duration_hours between 0 and 23),
  duration_minutes integer not null check (duration_minutes between 0 and 59),
  entry_at timestamptz,
  exit_at timestamptz,
  balance_before numeric(18,2) not null check (balance_before >= 0),
  risk_pct numeric(15,12) not null check (risk_pct between 0 and 100),
  risk_amount numeric(32,16) generated always as (balance_before * risk_pct * 0.01) stored,
  planned_rr numeric(32,26) not null check (planned_rr > 0 and planned_rr < 10000),
  gross_r numeric(32,26) not null check (abs(gross_r) < 10000),
  fees numeric(18,2) not null check (fees >= 0),
  commissions numeric(18,2) not null check (commissions >= 0),
  gross_pnl numeric(24,2) not null,
  net_pnl numeric(24,2) not null,
  net_r numeric(64,12),
  return_pct numeric(64,12),
  balance_after numeric(24,2) not null,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, id, strategy_id, strategy_version),
  foreign key (user_id, account_id) references public.trading_accounts(user_id, id),
  foreign key (user_id, strategy_id, strategy_version) references public.strategy_versions(user_id, strategy_id, version),
  check (gross_pnl = round(balance_before * risk_pct * 0.01 * gross_r, 2)),
  check (net_pnl = round(balance_before * risk_pct * 0.01 * gross_r - fees - commissions, 2)),
  check (balance_after = balance_before + net_pnl),
  check ((net_r is null) = (balance_before * risk_pct = 0)),
  check ((return_pct is null) = (balance_before = 0)),
  check (entry_at is null or exit_at is null or (exit_at >= entry_at
    and floor(extract(epoch from (exit_at - entry_at)) / 60) =
      duration_days::bigint * 1440 + duration_hours * 60 + duration_minutes))
);

create index trades_owner_date on public.trades (user_id, trade_date desc, created_at desc, id desc);
create index trades_owner_account on public.trades (user_id, account_id);
create index trades_owner_strategy on public.trades (user_id, strategy_id, strategy_version);

create table public.trade_selected_rules (
  user_id uuid not null,
  trade_id uuid not null,
  strategy_id uuid not null,
  strategy_version integer not null,
  rule_id uuid not null,
  primary key (user_id, trade_id, rule_id),
  foreign key (user_id, trade_id, strategy_id, strategy_version)
    references public.trades(user_id, id, strategy_id, strategy_version) on delete cascade,
  foreign key (user_id, strategy_id, strategy_version, rule_id)
    references public.strategy_version_rules(user_id, strategy_id, version, rule_id)
);

create table public.trade_exits (
  user_id uuid not null,
  trade_id uuid not null,
  position integer not null check (position > 0),
  allocation_pct numeric(15,12) not null check (allocation_pct > 0 and allocation_pct <= 100),
  planned_rr numeric(16,12) not null check (planned_rr > 0),
  take_profit_price numeric(30,12) check (take_profit_price > 0),
  outcome text not null check (outcome in ('tp', 'sl', 'be', 'custom')),
  realized_r numeric(16,12) not null,
  primary key (user_id, trade_id, position),
  foreign key (user_id, trade_id) references public.trades(user_id, id) on delete cascade,
  check (outcome = 'custom' or (outcome = 'tp' and realized_r >= 0)
    or (outcome = 'sl' and realized_r = -1) or (outcome = 'be' and realized_r = 0))
);

alter table public.trades enable row level security;
alter table public.trade_selected_rules enable row level security;
alter table public.trade_exits enable row level security;
revoke all on public.trades, public.trade_selected_rules, public.trade_exits from public, anon, authenticated, service_role;
grant select on public.trades, public.trade_selected_rules, public.trade_exits to authenticated;
create policy trades_read_own on public.trades for select to authenticated using ((select auth.uid()) = user_id);
create policy trade_rules_read_own on public.trade_selected_rules for select to authenticated using ((select auth.uid()) = user_id);
create policy trade_exits_read_own on public.trade_exits for select to authenticated using ((select auth.uid()) = user_id);

create function public.trade_decimal(p_value text, p_digits integer, p_scale integer)
returns numeric language plpgsql immutable strict set search_path = ''
as $$
declare amount numeric;
begin
  if length(p_value) > 40 or p_value !~ '^-?[0-9]+([.][0-9]+)?$' then raise invalid_parameter_value; end if;
  amount := p_value::numeric;
  if abs(amount) >= (10::numeric ^ p_digits) or scale(trim_scale(amount)) > p_scale then
    raise numeric_value_out_of_range;
  end if;
  return amount;
end;
$$;

-- Integer quotient before rescaling prevents double rounding in decimal ratios.
create function public.trade_ratio(p_value numeric, p_denominator numeric)
returns numeric language sql immutable strict set search_path = ''
as $$
  select sign(p_value) * div(abs(p_value) * 1000000000000 + p_denominator * 0.5,
    nullif(p_denominator, 0)) * 0.000000000001;
$$;

alter table public.trades
  add constraint trades_net_r_consistent check (net_r is not distinct from public.trade_ratio(net_pnl, risk_amount)),
  add constraint trades_return_pct_consistent check (return_pct is not distinct from public.trade_ratio(net_pnl * 100, balance_before));

create function public.record_trade(p_id uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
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

  insert into public.trades (id, user_id, account_id, strategy_id, strategy_version, request_digest,
    instrument, trade_date, direction, session_name, entry_price, stop_price, notes, outcome_label,
    higher_timeframe, lower_timeframe, duration_days, duration_hours, duration_minutes, entry_at, exit_at,
    balance_before, risk_pct, planned_rr, gross_r, fees, commissions, gross_pnl, net_pnl, net_r, return_pct, balance_after)
  values (p_id, owner_id, account_id_value, strategy_id_value, version_value, payload_digest,
    btrim(p_input->>'instrument', whitespace), (p_input->>'trade_date')::date, p_input->>'direction', btrim(p_input->>'session_name', whitespace),
    public.trade_decimal(p_input->>'entry_price', 18, 12), public.trade_decimal(p_input->>'stop_price', 18, 12),
    nullif(btrim(p_input->>'notes', whitespace), ''), btrim(p_input->>'outcome_label', whitespace), btrim(p_input->>'higher_timeframe', whitespace),
    btrim(p_input->>'lower_timeframe', whitespace), (p_input->>'duration_days')::integer, (p_input->>'duration_hours')::integer,
    (p_input->>'duration_minutes')::integer, entry_time, exit_time, balance, risk_pct_value, planned, realized, fee,
    commission, gross, net, public.trade_ratio(net, risk), public.trade_ratio(net * 100, balance), balance + net)
  on conflict (id) do nothing;
  if not found then
    if exists (select 1 from public.trades where id = p_id and user_id = owner_id and request_digest = payload_digest) then
      return p_id;
    end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;

  insert into public.trade_selected_rules (user_id, trade_id, strategy_id, strategy_version, rule_id)
    select owner_id, p_id, strategy_id_value, version_value, rule_id from unnest(rule_ids) as selected(rule_id);
  insert into public.trade_exits select * from unnest(exits);
  return p_id;
end;
$$;

create function public.journal_options()
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(to_jsonb(a) order by a.name, a.id) from
      (select id, name, current_balance::text, default_risk_pct::text from public.trading_accounts) a), '[]'::jsonb),
    'strategies', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', v.name,
      'archived', s.archived, 'current_version', s.current_version) order by v.name, s.id)
      from public.strategies s join public.strategy_versions v on
      (v.user_id, v.strategy_id, v.version) = (s.user_id, s.id, s.current_version)), '[]'::jsonb));
$$;

create function public.journal_strategy(p_id uuid, p_version integer)
returns jsonb language sql stable set search_path = ''
as $$
  select public.strategy_detail(p_id, p_version, 0) || jsonb_build_object('versions', (
    select jsonb_agg(version order by version desc)
      from public.strategy_versions where strategy_id = p_id
  ));
$$;

create function public.list_trades(p_offset integer)
returns setof jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', t.id, 'instrument', t.instrument, 'trade_date', t.trade_date,
    'direction', t.direction, 'account', a.name, 'strategy', v.name,
    'strategy_version', t.strategy_version, 'net_pnl', t.net_pnl::text)
  from public.trades t join public.trading_accounts a
    on (a.user_id, a.id) = (t.user_id, t.account_id)
  join public.strategy_versions v
    on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
  order by t.trade_date desc, t.created_at desc, t.id desc
  limit 31 offset greatest(0, p_offset);
$$;

create function public.trade_detail(p_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select (to_jsonb(t) - 'request_digest' - 'user_id') || jsonb_build_object(
    'account', a.name, 'strategy', v.name, 'entry_price', t.entry_price::text, 'stop_price', t.stop_price::text,
    'balance_before', t.balance_before::text, 'risk_pct', t.risk_pct::text, 'risk_amount', t.risk_amount::text,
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

revoke all on function public.trade_decimal(text, integer, integer), public.trade_ratio(numeric, numeric),
  public.record_trade(uuid, jsonb), public.journal_options(), public.journal_strategy(uuid, integer),
  public.list_trades(integer), public.trade_detail(uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_trade(uuid, jsonb), public.journal_options(),
  public.journal_strategy(uuid, integer), public.list_trades(integer), public.trade_detail(uuid) to authenticated;

commit;
