-- This script runs via the loopback-checked test stack only, using synthetic data.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000399') on conflict do nothing;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000399';
set statement_timeout = '120s';
create temporary table sample(payload text);
copy sample from stdin with (format csv, quote E'\x01', delimiter E'\x02');
-- PAYLOAD --
\.
create temporary table timings(iteration int, transaction_ms numeric, verification_ms numeric);
do $$
declare
  owner_id uuid := auth.uid();
  archive text := (select payload from sample);
  digest text := encode(sha256(convert_to(archive,'UTF8')),'hex');
  req uuid := gen_random_uuid();
  expiry bigint;
  proof text;
  started timestamptz;
  restored timestamptz;
  finished timestamptz;
begin
  for i in 0..5 loop
    expiry := floor(extract(epoch from clock_timestamp()))+120;
    select encode(extensions.hmac(convert_to(concat_ws(':','restore-v1',owner_id,req,digest,expiry,digest),'UTF8'),
      secret,'sha256'),'hex') into proof from restore_private.signing_key;
    begin
      started := clock_timestamp();
      perform public.restore_backup_v1(req,digest,expiry,archive,proof);
      set constraints all immediate;
      restored := clock_timestamp();
      perform restore_private.reconcile(owner_id);
      finished := clock_timestamp();
      raise exception using errcode='TL099',message='Rollback measurement';
    exception when sqlstate 'TL099' then null;
    end;
    insert into timings values(i,extract(epoch from restored-started)*1000,extract(epoch from finished-restored)*1000);
  end loop;
end;
$$;
select transaction_ms, verification_ms from timings order by iteration;
