-- Run only against the populated upgrade database.
begin;
do $$
declare
  rpc regprocedure;
begin
  foreach rpc in array array['public.analytics_options()'::regprocedure,
    'public.analytics_journal_v2(uuid,text[],jsonb)'::regprocedure,
    'public.analytics_account_v2(uuid,date,date)'::regprocedure,
    'public.calendar_journal_v2(uuid,text[],jsonb,date,integer)'::regprocedure] loop
    if has_function_privilege('anon', rpc, 'EXECUTE') or not has_function_privilege('authenticated', rpc, 'EXECUTE')
      or not exists (select 1 from pg_proc where oid = rpc and not prosecdef and provolatile = 's'
        and 'search_path=""' = any(proconfig))
    then raise exception 'Unexpected analytics RPC privileges %',rpc; end if;
  end loop;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000102';
  filters constant jsonb := '{"date_from":"2026-12-01","date_to":"2026-12-31"}';
  report jsonb := public.calendar_journal_v2(a,null,filters,'2026-12-10');
  original jsonb := public.calendar_journal_snapshot(a,null,filters,'2026-12-10');
begin
  if report - 'trades' is distinct from original - 'trades'
    or report - 'details' is distinct from public.analytics_journal_v2(a,null,filters)
    or report #>> '{trades,0,13}' is distinct from '150.00'
    or report #>> '{trades,0,22,0,4}' is distinct from original #>> '{trades,0,targets,0,realized_r}'
    or public.analytics_account_v2(a)->>'current_balance' is distinct from '1550.75'
    or not (public.analytics_options()->'accounts' @> jsonb_build_array(jsonb_build_object('id',a)))
  then raise exception 'Compact report changed populated history'; end if;
end;
$$;
rollback;

-- Grow synthetic rule metadata, measuring the actual binary JSONB footprint on this server.
-- The old representation remains the limiting format even when the new one fits.
begin;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000102';
  s constant uuid := '00000000-0000-4000-8000-000000000103';
  cap constant integer := 33554432;
  initial integer; step integer; replicas integer; padding integer;
begin
  insert into public.strategy_rules select auth.uid(),s,md5(i::text)::uuid from generate_series(2,3) i;
  insert into public.strategy_version_rules values (auth.uid(),s,1,md5('2')::uuid,'Test',repeat('x',3800),2);
  initial := pg_column_size(public.analytics_journal_snapshot(a));
  insert into public.strategy_version_rules values (auth.uid(),s,1,md5('3')::uuid,'Test',repeat('x',3800),3);
  step := pg_column_size(public.analytics_journal_snapshot(a)) - initial;
  replicas := (cap - initial) / step;
  insert into public.strategy_rules select auth.uid(),s,md5(i::text)::uuid from generate_series(4,replicas+3) i;
  insert into public.strategy_version_rules
    select auth.uid(),s,1,md5(i::text)::uuid,'Test',repeat('x',3800),i from generate_series(4,replicas+2) i;
  padding := 3800 + cap - (initial + (replicas+1)*step);
  if padding < 8 then
    update public.strategy_version_rules set description=repeat('x',3600) where strategy_id=s and position=2;
    padding := padding+200;
  end if;
  insert into public.strategy_version_rules
    values (auth.uid(),s,1,md5((replicas+3)::text)::uuid,'Test',repeat('x',padding-4),replicas+3);
  if pg_column_size(public.analytics_journal_snapshot(a)) <> cap-4 then raise exception 'Unexpected JSONB size below cap'; end if;
  perform public.analytics_journal_v2(a);
  update public.strategy_version_rules set description=repeat('x',padding) where strategy_id=s and position=replicas+3;
  if pg_column_size(public.analytics_journal_snapshot(a)) <> cap then raise exception 'Unexpected JSONB size at cap'; end if;
  perform public.analytics_journal_v2(a);
  update public.strategy_version_rules set description=repeat('x',padding+4) where strategy_id=s and position=replicas+3;
  begin
    perform public.analytics_journal_v2(a);
    raise exception 'Accepted oversized snapshot';
  exception when sqlstate 'TL008' then null;
  end;
end;
$$;
rollback;
