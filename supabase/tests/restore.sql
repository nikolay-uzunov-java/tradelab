-- Runs only inside the temporary test databases. The helper simulates a
-- server signature so SQL invariants can be tested independently of Node.
begin;
do $$
declare
  routine regprocedure := 'public.restore_backup_v1(uuid,text,bigint,text,text)'::regprocedure;
  owner_id uuid := gen_random_uuid();
  account uuid := gen_random_uuid();
  req uuid := gen_random_uuid();
  expiry bigint := floor(extract(epoch from clock_timestamp()))+120;
  digest text := repeat('0',64);
  payload jsonb;
  proof text;
  reply jsonb;
begin
  if has_function_privilege('anon',routine,'EXECUTE')
    or not has_function_privilege('authenticated',routine,'EXECUTE')
    or has_schema_privilege('authenticated','restore_private','USAGE')
    or has_table_privilege('authenticated','restore_private.receipts','SELECT,INSERT,UPDATE,DELETE')
    or has_table_privilege('authenticated','restore_private.signing_key','SELECT,INSERT,UPDATE,DELETE')
  then raise exception 'Unexpected restore permissions'; end if;
  insert into auth.users(id) values(owner_id);
  perform set_config('request.jwt.claim.sub',owner_id::text,true);
  payload := public.export_backup_v1()::jsonb->'data';
  payload := payload || jsonb_build_object('trading_accounts',jsonb_build_array(jsonb_build_object(
    'id',account,'name','SQL restore','account_type','demo','currency','USD',
    'initial_balance','100.00','current_balance','100.00','default_risk_pct','5','created_at',now())));
  for i in 1..2 loop
    if i=2 then
      payload := payload || jsonb_build_object('account_ledger',jsonb_build_array(jsonb_build_object(
        'id',gen_random_uuid(),'account_id',account,'sequence','1','movement_type','opening',
        'amount','100.00','balance_before','0.00','balance_after','100.00','recorded_at',now())));
    end if;
    select encode(extensions.hmac(convert_to(concat_ws(':','restore-v1',owner_id,req,digest,expiry,
      encode(sha256(convert_to(payload::text,'UTF8')),'hex')),'UTF8'),secret,'sha256'),'hex')
      into proof from restore_private.signing_key;
    if i=1 then
      begin
        perform public.restore_backup_v1(req,digest,expiry,payload::text,proof);
        raise exception 'Missing ledger accepted';
      exception when sqlstate 'TL017' then null;
      end;
      if exists(select from restore_private.receipts where user_id=owner_id)
        or exists(select from public.trading_accounts where user_id=owner_id)
        then raise exception 'Partial restore'; end if;
    else
      reply := public.restore_backup_v1(req,digest,expiry,payload::text,proof);
      if reply->>'records'<>'2' or reply is distinct from public.restore_backup_v1(req,digest,expiry,payload::text,proof)
        or (select count(*) from public.account_ledger where user_id=owner_id)<>1 then raise exception 'Duplicate'; end if;
    end if;
  end loop;
  perform public.record_account_movement(account,gen_random_uuid(),'deposit','1');
  if not exists(select from public.account_ledger where account_id=account and sequence=2 and balance_after=101)
    then raise exception 'Broken continuation'; end if;
end;
$$;
rollback;
