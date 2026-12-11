begin;

create or replace function public.search_trades(p_filters jsonb, p_sort text, p_desc boolean, p_offset integer)
returns setof jsonb language plpgsql stable security invoker set search_path = ''
as $$
begin
  if p_sort is null or p_sort not in ('date','created','pnl','return','rr','r','duration')
    or p_desc is null or p_offset is null or p_offset < 0
    or jsonb_typeof(p_filters) is distinct from 'object' or octet_length(p_filters::text) > 4000 then
    raise invalid_parameter_value;
  end if;

  -- Let the owner/date index find the page, then enrich just its rows.
  if p_sort = 'date' and p_desc and (p_filters - 'state') = '{}'::jsonb then
    return query
    with page as materialized (
      select t.id, t.user_id, t.account_id, t.strategy_id, t.strategy_version, t.instrument,
        t.trade_date, t.created_at, t.direction, t.net_pnl
      from public.trades t
      where t.user_id = (select auth.uid())
        and (t.deleted_at is not null) = coalesce(p_filters->>'state' = 'deleted', false)
      order by t.trade_date desc, t.created_at desc, t.id desc
      limit 31 offset p_offset
    )
    select jsonb_build_object('id', t.id, 'instrument', t.instrument, 'trade_date', t.trade_date,
      'direction', t.direction, 'account', a.name, 'strategy', v.name,
      'strategy_version', t.strategy_version, 'net_pnl', t.net_pnl::text)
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

commit;
