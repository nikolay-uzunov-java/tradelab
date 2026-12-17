-- A stable wrapper keeps the bounded detail page on the analytics statement snapshot.
create function public.calendar_journal_snapshot(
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

  snapshot := public.analytics_journal_snapshot(p_account, p_account_types, p_filters);
  if p_day is not null then
    with page as materialized (
      select (item->>'id')::uuid as id
      from jsonb_array_elements(snapshot->'trades') with ordinality as records(item, position)
      where item->>'trade_date' = to_char(p_day, 'YYYY-MM-DD')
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
  return snapshot;
end;
$$;
revoke all on function public.calendar_journal_snapshot(uuid, text[], jsonb, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.calendar_journal_snapshot(uuid, text[], jsonb, date, integer) to authenticated;
