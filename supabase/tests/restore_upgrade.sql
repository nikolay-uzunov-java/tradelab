-- Synthetic populated upgrade database only. COPY treats the archive as data.
begin;
create temporary table upgrade_file(payload text);
copy upgrade_file from stdin with (format csv, quote E'\x01', delimiter E'\x02');
-- UPGRADE PAYLOAD --
\.
do $$
declare
  destination uuid := gen_random_uuid();
  request uuid := gen_random_uuid();
  bytes text := (select payload from upgrade_file);
  digest text := encode(sha256(convert_to(bytes,'UTF8')),'hex');
  expires bigint := floor(extract(epoch from clock_timestamp()))+120;
  proof text;
  restored jsonb;
begin
  insert into auth.users(id) values (destination);
  perform set_config('request.jwt.claim.sub',destination::text,true);
  select encode(extensions.hmac(convert_to(concat_ws(':','restore-v1',destination,request,digest,expires,digest),'UTF8'),
    secret,'sha256'),'hex') into strict proof from restore_private.signing_key;
  perform public.restore_backup_v1(request,digest,expires,bytes,proof);
  set constraints all immediate;
  restored := public.export_backup_v1()::jsonb->'data';
  if restored is distinct from bytes::jsonb
    or restored #>> '{trading_accounts,0,current_balance}' is distinct from '1550.75'
    or restored #>> '{account_ledger,1,amount}' is distinct from '250.75'
    or restored #>> '{account_ledger,2,movement_type}' is distinct from 'legacy_settlement'
    or not exists (select from jsonb_array_elements(restored->'trade_revisions') r
      where not ((r->'snapshot') ? 'fixed_risk_amount') and not ((r->'snapshot') ? 'settlement_enabled')
        and r #>> '{snapshot,net_pnl}' = '150.00')
  then raise exception 'Pre-ledger or pre-fixed-risk history changed'; end if;
end;
$$;
rollback;
