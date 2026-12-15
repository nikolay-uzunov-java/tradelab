-- Check the additive contract after replacing the RPC on a populated Phase 3.3 installation.
begin;
do $$
declare
  rpc constant regprocedure := 'public.analytics_journal_snapshot(uuid,text[],jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', rpc, 'EXECUTE')
    or not has_function_privilege('authenticated', rpc, 'EXECUTE')
    or not exists (select 1 from pg_proc where oid = rpc and not prosecdef
      and 'search_path=""' = any(proconfig))
  then raise exception 'Unexpected analytics RPC security metadata'; end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  journal jsonb := public.analytics_journal_snapshot(account);
begin
  if jsonb_array_length(journal->'trades') <> 2
    or journal #>> '{versions,0,rules,0,name}' is distinct from 'Original rule'
    or journal #>> '{trades,1,net_pnl}' is distinct from '150.00'
    or journal #> '{trades,0,targets,0}' is distinct from
      '{"position":1,"outcome":"tp","allocation_pct":"100.000000000000","planned_rr":"3.000000000000","realized_r":"3.000000000000"}'::jsonb
    or journal #> '{trades,1,targets,0}' is distinct from journal #> '{trades,0,targets,0}'
    or public.analytics_account_snapshot(account)->>'current_balance' is distinct from '1550.75'
  then raise exception 'Target snapshot upgrade changed the populated historical fixture'; end if;
end;
$$;
rollback;