begin;
-- STABLE gives all nested reads the calling statement's snapshot, including comparisons.
create function public.csv_report_v1(p_kind text, p_accounts uuid[], p_types text[], p_filters jsonb)
returns jsonb language plpgsql stable security invoker
set search_path = '' set timezone = 'UTC' set plan_cache_mode = force_custom_plan as $$
declare
  owner_id constant uuid := auth.uid();
  selected uuid := p_accounts[1];
  p_sort text := coalesce(p_filters->>'sort','date');
  p_desc boolean := coalesce(p_filters->>'order','desc')='desc';
  date_from date := (p_filters->>'date_from')::date;
  date_to date := (p_filters->>'date_to')::date;
  scope_name text;
  snapshot jsonb;
  item jsonb;
  items jsonb[] := '{}';
  used bigint := 0;
  budget constant bigint := 67108864;
  workspace record;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_kind is null or p_kind not in ('history','journal','ledger','strategy','calendar','backtesting')
    or jsonb_typeof(p_filters) is distinct from 'object' or octet_length(p_filters::text)>8192
    or date_from > date_to or date_from < date '1000-01-01' or date_to > date '9999-12-31'
    or (p_accounts is null) = (p_types is null)
    or (p_types is not null and (p_kind in ('ledger','backtesting') or cardinality(p_types) not between 1 and 4
        or not p_types <@ array['personal','demo','prop_firm','backtesting']))
    or (p_accounts is not null and (selected is null or cardinality(p_accounts) not between 1 and
      (case when p_kind='backtesting' then 4 else 1 end)))
  then raise invalid_parameter_value; end if;
  if p_accounts is not null and cardinality(p_accounts) <> (
    select count(*) from public.trading_accounts a where a.user_id=owner_id and a.id=any(p_accounts)
      and (p_kind<>'backtesting' or a.account_type='backtesting')
  ) then raise insufficient_privilege; end if;
  if p_filters ? 'strategy' and not exists (
    select from public.strategy_versions v where v.user_id=owner_id and v.strategy_id=(p_filters->>'strategy')::uuid
      and (not p_filters ? 'version' or v.version=(p_filters->>'version')::integer)
  ) then raise insufficient_privilege; end if;

  if p_kind='backtesting' then
    for workspace in
      select a.id,a.name,a.initial_balance::text,a.current_balance::text,p.name as project,p.state,
        p.strategy_id,p.strategy_version,v.name as strategy,p.defaults->>'risk_mode' as risk_mode,
        p.defaults->>'risk_value' as risk_value
      from public.trading_accounts a left join public.backtesting_projects p
        on (p.user_id,p.account_id)=(a.user_id,a.id)
      left join public.strategy_versions v on (v.user_id,v.strategy_id,v.version)=(p.user_id,p.strategy_id,p.strategy_version)
      where a.user_id=owner_id and a.id=any(p_accounts) and a.account_type='backtesting'
      order by array_position(p_accounts,a.id)
    loop
      item := to_jsonb(workspace) || jsonb_build_object(
        'journal',public.analytics_journal_v2(workspace.id,null,p_filters),
        'ledger',public.analytics_account_v2(workspace.id,date_from,date_to));
      used := used + octet_length(item::text);
      if used>budget then raise exception using errcode='TL008'; end if;
      items := array_append(items,item);
    end loop;
    return to_jsonb(items);
  end if;

  if p_kind in ('calendar','strategy','journal') then
    snapshot := public.analytics_journal_v2(selected,p_types,p_filters);
    if p_kind<>'journal' then
      select concat_ws(' / ',a.name,p.name,a.account_type) into scope_name from public.trading_accounts a
        left join public.backtesting_projects p on (p.user_id,p.account_id)=(a.user_id,a.id)
        where a.user_id=owner_id and a.id=selected;
      return jsonb_build_object('scope',coalesce(scope_name,array_to_string(p_types,' + ')),'journal',snapshot);
    end if;
  end if;

  if p_kind='ledger' then
    for item in
      select jsonb_build_object('account_id',a.id,'account',a.name,'account_type',a.account_type,
        'project',p.name,'initial_balance',a.initial_balance::text,'current_balance',a.current_balance::text,
        'id',m.id,'sequence',m.sequence::text,'movement_type',m.movement_type,
        'recorded_at',m.recorded_at,'effective_date',m.effective_date,'reason',m.reason,
        'amount',m.amount::text,'balance_before',m.balance_before::text,'balance_after',m.balance_after::text,
        'trade_id',m.trade_id,'trade_revision',m.trade_revision)
      from public.account_ledger m join public.trading_accounts a on (a.user_id,a.id)=(m.user_id,m.account_id)
      left join public.backtesting_projects p on (p.user_id,p.account_id)=(a.user_id,a.id)
      cross join lateral (select case when p_filters->>'basis'='effective' then coalesce(m.effective_date,m.recorded_at::date)
        else m.recorded_at::date end as day) d
      where m.user_id=owner_id and m.account_id=selected
        and (date_from is null or d.day>=date_from) and (date_to is null or d.day<=date_to)
        and (p_filters->>'type' is null or m.movement_type=p_filters->>'type')
      order by m.sequence limit 50001
    loop
      used := used + octet_length(item::text)+2;
      if used>budget or cardinality(items)>=50000 then raise exception using errcode='TL008'; end if;
      items := array_append(items,item);
    end loop;
    return to_jsonb(items);
  end if;

  -- Native Journal keeps search_trades semantics. Overview membership comes
  -- directly from the compact engine, including case-sensitive timeframes.
  for item in
    with page as materialized (
      select t.id,t.revision,a.name as account,a.account_type,p.name as project,
        st.trade_id is not null as settled, row_number() over (order by case when p_sort = 'date' and p_desc then t.trade_date end desc nulls last,
    case when p_sort = 'date' and not p_desc then t.trade_date end asc nulls last,
    case when p_desc then s.sort_value end desc nulls last,
    case when not p_desc then s.sort_value end asc nulls last, t.trade_date desc, t.created_at desc, t.id desc) as ordinal
      from public.trades t join public.trading_accounts a on (a.user_id,a.id)=(t.user_id,t.account_id)
      join public.strategy_versions v on (v.user_id,v.strategy_id,v.version)=(t.user_id,t.strategy_id,t.strategy_version)
      left join public.backtesting_projects p on (p.user_id,p.account_id)=(t.user_id,t.account_id)
      left join public.trade_settlements st on (st.user_id,st.trade_id)=(t.user_id,t.id)
      cross join lateral (select case p_sort
    when 'created' then extract(epoch from t.created_at)
    when 'pnl' then t.net_pnl
    when 'return' then t.return_pct
    when 'rr' then t.planned_rr
    when 'r' then t.net_r
    when 'duration' then (t.duration_days::bigint * 1440 + t.duration_hours * 60 + t.duration_minutes)::numeric
  end as sort_value) s
      where t.user_id=owner_id and (selected is null or t.account_id=selected)
        and (p_types is null or a.account_type=any(p_types)) and
        (case when p_kind='journal' then t.id in (select (x->>0)::uuid from jsonb_array_elements(snapshot->'trades') x)
        else (t.deleted_at is not null) = coalesce(p_filters->>'state' = 'deleted', false)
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
      or strpos(lower(coalesce(t.notes, '')), lower(p_filters->>'q')) > 0) end)
      order by ordinal limit 20001
    )
    select jsonb_build_object('account',q.account,'account_type',q.account_type,'project',q.project,
      'settled',q.settled,'position',r.snapshot)
    from page q left join public.trade_revisions r on r.trade_id=q.id and r.revision=q.revision
    order by q.ordinal
  loop
    if item->>'position' is null then raise data_exception; end if;
    used := used + octet_length(item::text)+2;
    if used>budget or cardinality(items)>=20000 then raise exception using errcode='TL008'; end if;
    items := array_append(items,item);
  end loop;
  return to_jsonb(items);
end;
$$;
revoke all on function public.csv_report_v1(text,uuid[],text[],jsonb) from public,anon,authenticated,service_role;
grant execute on function public.csv_report_v1(text,uuid[],text[],jsonb) to authenticated;
commit;
