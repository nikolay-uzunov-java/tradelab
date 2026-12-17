begin;
do $$
declare
  rpc constant regprocedure := 'public.calendar_journal_snapshot(uuid,text[],jsonb,date,integer)'::regprocedure;
begin
  if has_function_privilege('anon', rpc, 'EXECUTE') or not has_function_privilege('authenticated', rpc, 'EXECUTE')
    or not exists (select 1 from pg_proc where oid = rpc and not prosecdef and provolatile = 's'
      and 'search_path=""' = any(proconfig))
  then raise exception 'Unexpected calendar RPC privileges'; end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  filters constant jsonb := '{"date_from":"2026-12-01","date_to":"2026-12-31"}';
  report jsonb := public.calendar_journal_snapshot(account,null,filters,'2026-12-10');
begin
  if report - 'details' is distinct from public.analytics_journal_snapshot(account,null,filters)
    or report #>> '{details,00000000-0000-4000-8000-000000000104,risk}' is distinct from '50.0000000000000000'
    or report #>> '{details,00000000-0000-4000-8000-000000000104,fixed}' is distinct from 'false'
    or public.analytics_account_snapshot(account)->>'current_balance' is distinct from '1550.75'
  then raise exception 'Calendar changed populated history'; end if;
  begin
    perform public.calendar_journal_snapshot(account,null,filters,'2027-01-01');
    raise exception 'Outside day accepted';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true);
  begin
    perform public.calendar_journal_snapshot(account,null,filters);
    raise exception 'Foreign calendar access';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
