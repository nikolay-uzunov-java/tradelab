-- Executed after the populated upgrade chain in the disposable database only.
begin;
do $$
declare
  rpc constant regprocedure := 'public.export_backup_v1(boolean)'::regprocedure;
begin
  if has_function_privilege('anon',rpc,'EXECUTE')
    or not has_function_privilege('authenticated',rpc,'EXECUTE')
    or not exists(select from pg_proc where oid = rpc and not prosecdef
      and provolatile = 's' and 'search_path=""' = any(proconfig))
  then raise exception 'Unexpected backup privileges'; end if;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000101',true);
do $$
declare
  before_export jsonb := public.export_backup_v1(true);
  archive jsonb := public.export_backup_v1(false);
  original jsonb := public.analytics_account_snapshot('00000000-0000-4000-8000-000000000102');
begin
  if before_export <> archive->'manifest'
    or archive #>> '{data,trading_accounts,0,current_balance}' is distinct from '1550.75'
    or archive #>> '{data,account_ledger,1,amount}' is distinct from '250.75'
    or archive #>> '{data,account_ledger,1,movement_type}' is distinct from 'migration_adjustment'
    or archive #>> '{data,account_ledger,2,movement_type}' is distinct from 'legacy_settlement'
    or archive #>> '{data,trade_revisions,0,snapshot,net_pnl}' is distinct from '150.00'
    or archive #> '{data,trade_revisions,0,snapshot}' is distinct from
      (select snapshot from public.trade_revisions where trade_id='00000000-0000-4000-8000-000000000104' and revision=1)
    or archive::text ~ '"(request_id|user_id|request_digest|creation_digest|digest)"\s*:'
    or archive::text like '%00000000-0000-4000-8000-000000000101%'
    or public.export_backup_v1(false)::jsonb->'data' is distinct from archive->'data'
    or public.analytics_account_snapshot('00000000-0000-4000-8000-000000000102') <> original
  then raise exception 'Backup changed or omitted populated history'; end if;
  perform set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  if exists(select from jsonb_each(public.export_backup_v1()::jsonb->'data') where value <> '[]'::jsonb)
    then raise exception 'Cross-owner backup records'; end if;
  perform set_config('request.jwt.claim.sub','',true);
  begin
    perform public.export_backup_v1();
    raise exception 'Missing identity accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
