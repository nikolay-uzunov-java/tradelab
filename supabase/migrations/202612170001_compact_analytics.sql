-- Compact rows omit repeated JSON object keys, never values. All numerics cross as text.
-- Near the byte limit, also check the existing object snapshot in this statement.
-- Headroom bounds key bytes, JEntry and alignment overhead per position (two exits) or movement.
create function public.analytics_journal_v2(
  p_account uuid default null, p_account_types text[] default null, p_filters jsonb default '{}'
) returns jsonb language plpgsql stable security invoker set search_path = ''
-- Broad type scopes and selective account filters need different join plans.
set plan_cache_mode = force_custom_plan
as $$
declare
  owner_id uuid := auth.uid();
  date_from date := (p_filters->>'date_from')::date;
  date_to date := (p_filters->>'date_to')::date;
  strategy uuid := (p_filters->>'strategy_id')::uuid;
  version_number integer := (p_filters->>'strategy_version')::integer;
  settlement text := coalesce(p_filters->>'settlement', 'all');
  lower_ascii constant text := 'abcdefghijklmnopqrstuvwxyz';
  upper_ascii constant text := 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  instrument_filter text := translate(btrim(p_filters->>'instrument'), upper_ascii, lower_ascii);
  session_filter text := translate(btrim(p_filters->>'session'), upper_ascii, lower_ascii);
  htf_filter text := btrim(p_filters->>'htf');
  ltf_filter text := btrim(p_filters->>'ltf');
  direction_filter text := p_filters->>'direction';
  snapshot jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if (p_account is null) = (p_account_types is null)
    or (p_account_types is not null and (cardinality(p_account_types) not between 1 and 4
      or not (p_account_types <@ array['personal', 'demo', 'backtesting', 'prop_firm'])))
    or jsonb_typeof(p_filters) is distinct from 'object'
    or octet_length(p_filters::text) > 2048
    or exists (select 1 from jsonb_object_keys(p_filters) k
      where k not in ('date_from', 'date_to', 'strategy_id', 'strategy_version',
        'settlement', 'instrument', 'direction', 'session', 'htf', 'ltf'))
    or date_from > date_to
    or (p_filters->>'date_from') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    or (p_filters->>'date_to') !~ '^[1-9][0-9]{3}-[0-9]{2}-[0-9]{2}$'
    or (version_number is not null and (version_number <= 0 or strategy is null))
    or settlement not in ('all', 'settled', 'legacy_unsettled')
    or direction_filter not in ('long', 'short')
    or char_length(instrument_filter) not between 1 and 80
    or char_length(session_filter) not between 1 and 80
    or char_length(htf_filter) not between 1 and 40
    or char_length(ltf_filter) not between 1 and 40
  then raise invalid_parameter_value; end if;

  if (p_account is not null and not exists (
      select 1 from public.trading_accounts where user_id=owner_id and id=p_account))
    or (strategy is not null and not exists (
      select 1 from public.strategy_versions v where v.user_id=owner_id and v.strategy_id=strategy
        and (version_number is null or v.version=version_number)))
  then raise insufficient_privilege; end if;

  with eligible as materialized (
    select t.id, a.account_type, t.strategy_id, t.strategy_version, t.trade_date, t.created_at, t.exit_at,
      t.instrument, t.direction, t.session_name, t.higher_timeframe, t.lower_timeframe,
      (t.duration_days::bigint * 1440 + t.duration_hours * 60 + t.duration_minutes) as duration_minutes,
      t.net_pnl::text, t.net_r::text, t.gross_r::text, t.planned_rr::text, t.return_pct::text,
      t.fees::text, t.commissions::text, (s.trade_id is not null) as settled
    from public.trades t
    join public.trading_accounts a on (a.user_id, a.id) = (t.user_id, t.account_id)
    left join public.trade_settlements s on (s.user_id, s.trade_id) = (t.user_id, t.id)
    where t.user_id = owner_id and t.deleted_at is null
      and (p_account is null or t.account_id = p_account)
      and (p_account_types is null or a.account_type = any(p_account_types))
      and (date_from is null or t.trade_date >= date_from)
      and (date_to is null or t.trade_date <= date_to)
      and (strategy is null or t.strategy_id = strategy)
      and (version_number is null or t.strategy_version = version_number)
      and (settlement = 'all' or (s.trade_id is not null) = (settlement = 'settled'))
      and (instrument_filter is null or translate(btrim(t.instrument), upper_ascii, lower_ascii) = instrument_filter)
      and (session_filter is null or translate(btrim(t.session_name), upper_ascii, lower_ascii) = session_filter)
      and (htf_filter is null or btrim(t.higher_timeframe) = htf_filter)
      and (ltf_filter is null or btrim(t.lower_timeframe) = ltf_filter)
      and (direction_filter is null or t.direction = direction_filter)
    limit 20001
  ), scope as (
    select count(*) as size, count(exit_at) = count(*) and count(*) > 0 as use_exit,
      coalesce(jsonb_agg(distinct account_type order by account_type), '[]') as account_types
    from eligible
  ), included as materialized (
    select eligible.* from eligible cross join scope where scope.size <= 20000
  ), selected as (
    select r.trade_id, jsonb_agg(r.rule_id order by r.rule_id) as ids
    from included t join public.trade_selected_rules r on (r.user_id, r.trade_id) = (owner_id, t.id)
    group by r.trade_id
  ), exits as (
    select x.trade_id, jsonb_agg(jsonb_build_array(x.position, x.outcome,
      x.allocation_pct::text, x.planned_rr::text, x.realized_r::text)
      order by x.position) as targets
    from included t join public.trade_exits x on (x.user_id, x.trade_id) = (owner_id, t.id)
    group by x.trade_id
  ), positions as (
    select coalesce(jsonb_agg(jsonb_build_array(t.id, t.account_type, t.strategy_id, t.strategy_version,
        t.trade_date, t.created_at, t.exit_at, t.instrument, t.direction, t.session_name, t.higher_timeframe,
        t.lower_timeframe, t.duration_minutes, t.net_pnl, t.net_r, t.gross_r, t.planned_rr, t.return_pct,
        t.fees, t.commissions, t.settled, coalesce(r.ids,'[]'), coalesce(x.targets,'[]'))
      order by t.trade_date, case when scope.use_exit then t.exit_at end, t.created_at, t.id), '[]') as items
    from included t cross join scope left join selected r on r.trade_id = t.id
    left join exits x on x.trade_id = t.id
  ), versions as (
    select distinct strategy_id, strategy_version from included
  ), definitions as (
    select v.strategy_id, v.version, v.name,
      coalesce(jsonb_agg(jsonb_build_object('id', r.rule_id, 'name', r.name,
        'description', r.description) order by r.position) filter (where r.rule_id is not null), '[]') as rules
    from versions i
    join public.strategy_versions v on (v.user_id, v.strategy_id, v.version) = (owner_id, i.strategy_id, i.strategy_version)
    left join public.strategy_version_rules r on (r.user_id, r.strategy_id, r.version) = (v.user_id, v.strategy_id, v.version)
    group by v.strategy_id, v.version, v.name
  ), historical as (
    select coalesce(jsonb_agg(to_jsonb(d) order by d.strategy_id, d.version), '[]') as items from definitions d
  )
  select case when scope.size <= 20000 then jsonb_build_object(
    'account_types', scope.account_types, 'use_exit_time', scope.use_exit,
    'trades', positions.items, 'versions', historical.items) end
  into snapshot from scope cross join positions cross join historical;

  if snapshot is null or pg_column_size(snapshot) > 33554432 then
    raise exception using errcode = 'TL008', message = 'Narrow the analytics scope or date range.';
  end if;
  if pg_column_size(snapshot) + 640 * jsonb_array_length(snapshot->'trades') > 33554432 then
    perform public.analytics_journal_snapshot(p_account,p_account_types,p_filters);
  end if;
  return snapshot;
end;
$$;

create function public.analytics_account_v2(
  p_account uuid, p_from date default null, p_to date default null
) returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  start_at timestamptz := p_from::timestamp at time zone 'UTC';
  end_at timestamptz := (p_to + 1)::timestamp at time zone 'UTC';
  snapshot jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_account is null or p_from > p_to
    or p_from not between date '1000-01-01' and date '9999-12-31'
    or p_to not between date '1000-01-01' and date '9999-12-31'
  then raise invalid_parameter_value; end if;

  with account as (
    select id, account_type, current_balance from public.trading_accounts
    where user_id = owner_id and id = p_account
  ), prior as (
    select l.id, l.sequence::text, l.recorded_at, l.balance_after::text
    from account a join public.account_ledger l on (l.user_id, l.account_id) = (owner_id, a.id)
    where l.recorded_at < start_at order by l.sequence desc limit 1
  ), included as materialized (
    select l.id, l.sequence, l.movement_type, l.amount::text, l.balance_before::text,
      l.balance_after::text, l.recorded_at, l.effective_date, l.trade_id, l.trade_revision
    from account a join public.account_ledger l on (l.user_id, l.account_id) = (owner_id, a.id)
    where (start_at is null or l.recorded_at >= start_at) and (end_at is null or l.recorded_at < end_at)
    order by l.sequence limit 50001
  ), aggregate as (
    select case when count(*) <= 50000 then coalesce(
      jsonb_agg(jsonb_build_array(l.id, l.sequence::text, l.movement_type, l.amount,
        l.balance_before, l.balance_after, l.recorded_at, l.effective_date, l.trade_id, l.trade_revision) order by l.sequence), '[]') end as items
    from included l
  )
  select jsonb_build_object('account_id', a.id, 'account_type', a.account_type, 'opening', (select to_jsonb(prior) from prior),
    'current_balance', case when p_to is null then a.current_balance::text end, 'movements', aggregate.items)
  into snapshot from account a cross join aggregate;

  if snapshot is not null and (snapshot->'movements' = 'null'::jsonb or pg_column_size(snapshot) > 33554432) then
    raise exception using errcode = 'TL008', message = 'Narrow the analytics date range.';
  end if;
  if snapshot is null then raise insufficient_privilege; end if;
  if pg_column_size(snapshot) + 240 * jsonb_array_length(snapshot->'movements') > 33554432 then
    perform public.analytics_account_snapshot(p_account,p_from,p_to);
  end if;
  return snapshot;
end;
$$;

-- A stable wrapper keeps the bounded detail page on the analytics statement snapshot.
create function public.calendar_journal_v2(
  p_account uuid, p_account_types text[], p_filters jsonb, p_day date default null, p_offset integer default 0
) returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  first_day date := (p_filters->>'date_from')::date;
  last_day date := (p_filters->>'date_to')::date;
  snapshot jsonb;
  details jsonb := '{}'::jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if first_day is null or last_day is null or extract(day from first_day) <> 1
    or last_day <> (first_day + interval '1 month' - interval '1 day')::date
    or p_day not between first_day and last_day or p_offset is null
    or p_offset not between 0 and 19980 or p_offset % 30 <> 0 or (p_day is null and p_offset <> 0)
  then raise invalid_parameter_value; end if;
  if (p_account is not null and not exists (
      select 1 from public.trading_accounts where user_id = owner_id and id = p_account))
    or (p_filters->>'strategy_id' is not null and not exists (
      select 1 from public.strategy_versions v where v.user_id = owner_id
        and v.strategy_id = (p_filters->>'strategy_id')::uuid
        and (p_filters->>'strategy_version' is null or v.version = (p_filters->>'strategy_version')::integer)))
  then raise insufficient_privilege; end if;

  snapshot := public.analytics_journal_v2(p_account, p_account_types, p_filters);
  if p_day is not null then
    with page as materialized (
      select (item->>0)::uuid as id
      from jsonb_array_elements(snapshot->'trades') with ordinality as records(item, position)
      where item->>4 = to_char(p_day, 'YYYY-MM-DD')
      order by position desc limit 30 offset p_offset
    )
    select coalesce(jsonb_object_agg(t.id, jsonb_build_object(
      'account', a.name, 'project', b.name, 'risk', t.risk_amount::text,
      'fixed', t.fixed_risk_amount is not null)), '{}')
    into details
    from page join public.trades t on (t.user_id, t.id) = (owner_id, page.id)
    join public.trading_accounts a on (a.user_id, a.id) = (t.user_id, t.account_id)
    left join public.backtesting_projects b on (b.user_id, b.account_id) = (a.user_id, a.id);
  end if;
  snapshot := snapshot || jsonb_build_object('details', details);
  if pg_column_size(snapshot) > 33554432 then
    raise exception using errcode = 'TL008', message = 'Narrow the calendar scope.';
  end if;
  if pg_column_size(snapshot) + 640 * jsonb_array_length(snapshot->'trades') > 33554432 then
    perform public.calendar_journal_snapshot(p_account,p_account_types,p_filters,p_day,p_offset);
  end if;
  return snapshot;
end;
$$;

revoke all on function public.analytics_journal_v2(uuid,text[],jsonb),
  public.analytics_account_v2(uuid,date,date), public.calendar_journal_v2(uuid,text[],jsonb,date,integer)
  from public, anon, authenticated, service_role;
grant execute on function public.analytics_journal_v2(uuid,text[],jsonb),
  public.analytics_account_v2(uuid,date,date), public.calendar_journal_v2(uuid,text[],jsonb,date,integer) to authenticated;

-- One private options read replaces two account scans and the calendar's project lookup.
create function public.analytics_options()
returns jsonb language plpgsql stable security invoker set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  result jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  select jsonb_build_object(
    'accounts', coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,
      'account_type',a.account_type,'current_balance',a.current_balance::text,
      'project',case when p.id is not null then jsonb_build_object('name',p.name,'state',p.state) end)
      order by a.name,a.id)
      from public.trading_accounts a left join public.backtesting_projects p
        on (p.user_id,p.account_id)=(a.user_id,a.id) where a.user_id=owner_id), '[]'::jsonb),
    'strategies', coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',v.name,
      'archived',s.archived,'current_version',s.current_version) order by v.name,s.id)
      from public.strategies s join public.strategy_versions v
        on (v.user_id,v.strategy_id,v.version)=(s.user_id,s.id,s.current_version)
      where s.user_id=owner_id), '[]'::jsonb)) into result;
  if pg_column_size(result)>33554432 then
    raise exception using errcode='TL008', message='Analytics option list exceeds the supported size.';
  end if;
  return result;
end;
$$;
revoke all on function public.analytics_options() from public, anon, authenticated, service_role;
grant execute on function public.analytics_options() to authenticated;
