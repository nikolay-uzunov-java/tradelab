-- Disposable local Supabase only. All fixtures roll back.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000201'), ('00000000-0000-4000-8000-000000000202');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000201', true);

do $$
declare
  account uuid := gen_random_uuid();
  strategy uuid := gen_random_uuid();
  winner uuid := gen_random_uuid();
  loser uuid := gen_random_uuid();
  even_trade uuid := gen_random_uuid();
  fee_trade uuid := gen_random_uuid();
  deposit uuid := gen_random_uuid();
  edit_request uuid := gen_random_uuid();
  delete_request uuid := gen_random_uuid();
  restore_request uuid := gen_random_uuid();
  initial jsonb;
  changed jsonb;
  balances numeric[];
begin
  perform public.create_ledger_account(account, 'Ledger account', 'personal', '1000.00', '5');
  perform public.create_ledger_account(account, 'Ledger account', 'personal', '1000.0', '5.0');
  if (select count(*) from public.account_ledger where account_id = account) <> 1 then
    raise exception 'Opening balance duplicated';
  end if;
  perform public.record_account_movement(account, deposit, 'deposit', '500', '2026-01-02');
  perform public.record_account_movement(account, deposit, 'deposit', '500.00', '2026-01-02');
  begin
    perform public.record_account_movement(account, deposit, 'deposit', '501', '2026-01-02');
    raise exception 'Changed amount reused deposit identity';
  exception when sqlstate 'TL005' then null;
  end;
  perform public.save_strategy(strategy, 0, 'Ledger strategy', null, '[]');
  initial := jsonb_build_object('account_id', account, 'strategy_id', strategy, 'strategy_version', 1)
    || '{"instrument":"ETH/USD","trade_date":"2026-01-03","direction":"long","session_name":"London",
         "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m",
         "duration_days":0,"duration_hours":0,"duration_minutes":0,"balance_before":"1000",
         "risk_pct":"5","fees":"0","commissions":"0","rule_ids":[],
         "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]}'::jsonb;
  changed := initial || '{"fees":"2","commissions":"1.25","exits":[
    {"allocation_pct":"50","planned_rr":"2.5","outcome":"tp"},
    {"allocation_pct":"50","planned_rr":"5.5","outcome":"tp"}]}'::jsonb;
  perform public.record_trade(winner, initial);
  perform public.record_trade(winner, initial);
  perform public.edit_trade(winner, 1, changed, edit_request);
  perform public.edit_trade(winner, 1, changed, edit_request);
  perform public.set_trade_deleted(winner, 2, true, delete_request);
  perform public.set_trade_deleted(winner, 2, true, delete_request);
  perform public.set_trade_deleted(winner, 3, false, restore_request);
  perform public.set_trade_deleted(winner, 3, false, restore_request);
  perform public.record_trade(loser, jsonb_set(initial, '{exits,0,outcome}', '"sl"'));
  perform public.record_account_movement(account, gen_random_uuid(), 'withdrawal', '150', '2026-01-04');
  select array_agg(balance_after order by sequence) into balances from public.account_ledger where account_id = account;
  if balances is distinct from array[1000,1500,1650,1696.75,1500,1696.75,1646.75,1496.75] then
    raise exception 'Incorrect settlement chain %', balances;
  end if;
  perform public.set_trade_deleted(loser, 1, true, gen_random_uuid());
  perform public.set_trade_deleted(loser, 2, false, gen_random_uuid());
  perform public.record_trade(even_trade, jsonb_set(initial, '{exits,0,outcome}', '"be"'));
  perform public.record_trade(fee_trade, jsonb_set(initial, '{exits,0,outcome}', '"be"') || '{"fees":"3.25"}');
  perform public.edit_trade(winner, 4, changed || '{"notes":"Audit annotation"}', gen_random_uuid());

  if (select array_agg(amount order by sequence) from public.account_ledger where account_id = account and sequence > 8)
      is distinct from array[50,-50,-3.25]
    or (select amount from public.account_ledger where account_id = account and movement_type = 'trade_correction') <> 46.75
    or public.trade_detail(even_trade)->>'settlement_enabled' <> 'true'
    or (select array_agg((snapshot->>'net_pnl')::numeric order by revision) from public.trade_revisions where trade_id = winner)
      is distinct from array[150,196.75,196.75,196.75,196.75]
    or (select current_balance from public.trading_accounts where id = account) <> 1493.50
    or not exists (select 1 from public.account_ledger_summary(account) as s where s->>'reconciled' = 'true'
        and (s->>'ledger_balance')::numeric = 1493.50 and (s->>'trading')::numeric = 143.50)
    or (select count(*) from public.account_ledger_history(account, 'deposit', '2026-01-02', '2026-01-02', 0)) <> 1
  then raise exception 'Invalid accounting results, zero handling, revision history or reconciliation'; end if;

  begin
    perform public.record_account_movement(account, gen_random_uuid(), 'withdrawal', '1493.51');
    raise exception 'Overdraft withdrawal accepted';
  exception when sqlstate 'TL007' then null;
  end;
  begin
    perform public.record_account_movement(account, gen_random_uuid(), 'deposit', '9999999999999999.99');
    raise exception 'Overflow accepted';
  exception when numeric_value_out_of_range then null;
  end;
  begin
    perform public.record_account_movement(account, gen_random_uuid(), 'adjustment', '-1', null, U&'\0085\00A0', true);
    raise exception 'Whitespace-only reason accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_account_movement(account, gen_random_uuid(), 'adjustment', '-1', null, 'Reason');
    raise exception 'Unconfirmed adjustment accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.trading_accounts set current_balance = 1 where id = account;
    raise exception 'Direct balance write accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.account_ledger where account_id = account;
    raise exception 'Client deleted immutable ledger records';
  exception when insufficient_privilege then null;
  end;
  if (select count(*) from public.account_ledger where account_id = account) <> 11 then
    raise exception 'A rejected or non-financial operation mutated the ledger';
  end if;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000202', true);
  if exists (select 1 from public.account_ledger where account_id = account)
    or exists (select 1 from public.trade_settlements where trade_id = winner)
    or exists (select 1 from public.account_ledger_summary(account))
    or exists (select 1 from public.account_ledger_history(account, null, null, null, 0))
  then raise exception 'Cross-user ledger or marker leak'; end if;
  begin
    perform public.record_account_movement(account, gen_random_uuid(), 'deposit', '1');
    raise exception 'Cross-user movement accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
-- Force any deferred foreign-key violations to surface before rollback.
set constraints all immediate;
reset role;
do $$
declare
  owner_id constant uuid := '00000000-0000-4000-8000-000000000201';
  stranger_id constant uuid := '00000000-0000-4000-8000-000000000202';
  account uuid := (select id from public.trading_accounts where user_id = owner_id);
begin
  begin
    insert into public.account_ledger (user_id, account_id, sequence, movement_type, amount, balance_before, balance_after, request_id)
      values (stranger_id, account, 1, 'opening', 0, 0, 0, gen_random_uuid());
    raise exception 'Cross-owner account foreign key accepted';
  exception when foreign_key_violation then null;
  end;
  -- Simulate administrative corruption only inside this rolled-back fixture, preserving the total.
  update public.account_ledger set balance_before = balance_before + 1, balance_after = balance_after + 1
    where account_id = account and sequence = 2;
end;
$$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000201', true);
do $$
begin
  if not exists (
    select 1 from public.account_ledger_summary() as s
    where s->>'reconciled' = 'false' and s->>'ledger_balance' = s->>'current_balance'
  ) then raise exception 'Reconciliation missed a broken chain with an unchanged total'; end if;
end;
$$;
rollback;
