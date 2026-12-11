-- Disposable local Supabase only. All fixtures roll back.
begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000230');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000230', true);
do $$
declare
  owner_id constant uuid := auth.uid();
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  strategy uuid := gen_random_uuid();
  template uuid := gen_random_uuid();
  winner uuid := gen_random_uuid();
  cost_only uuid := gen_random_uuid();
  zero_trade uuid := gen_random_uuid();
  half_cent uuid := gen_random_uuid();
  retry uuid := gen_random_uuid();
  move_request uuid := gen_random_uuid();
  trade_input jsonb;
  changed jsonb;
  recipe jsonb;
  original jsonb;
begin
  perform public.create_ledger_account(a, 'First account', 'demo', '1000', '5');
  perform public.create_ledger_account(b, 'Second account', 'demo', '400', '5');
  perform public.record_account_movement(a, move_request, 'deposit', '250');
  perform public.record_account_movement(a, move_request, 'deposit', '250.00');
  perform public.record_account_movement(b, gen_random_uuid(), 'withdrawal', '50');
  perform public.record_account_movement(b, gen_random_uuid(), 'adjustment', '-10', null, 'Opening reconciliation', true);
  perform public.save_strategy(strategy, 0, 'Mixed position', null, '[]');
  trade_input := jsonb_build_object('account_id', a, 'strategy_id', strategy, 'strategy_version', 1)
    || '{"instrument":"ETH/USD","trade_date":"2026-01-03","direction":"long","session_name":"London",
         "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m",
         "duration_days":0,"duration_hours":0,"duration_minutes":0,"balance_before":"1000",
         "risk_pct":"5","fees":"1.25","commissions":"0.75","rule_ids":[],
         "exits":[{"allocation_pct":"60","planned_rr":"2.5","outcome":"tp"},
                  {"allocation_pct":"40","planned_rr":"5","outcome":"sl"}]}'::jsonb;
  recipe := (trade_input - 'exits') || '{"name":"Planning only","targets":[{"allocation_pct":"100","planned_rr":"3"}]}';
  perform public.mutate_trade_template(template, 0, gen_random_uuid(), recipe);
  perform public.load_trade_template(template);
  perform public.mutate_trade_template(template, 1, gen_random_uuid(), recipe || '{"name":"Updated planning"}');
  perform public.mutate_trade_template(template, 2, gen_random_uuid(), null);
  if (select count(*) from public.account_ledger) <> 5 or exists (select 1 from public.trades) then
    raise exception 'Template lifecycle wrote trade or ledger records';
  end if;

  perform public.record_trade(winner, trade_input);
  perform public.record_trade(winner, trade_input);
  original := (select snapshot from public.trade_revisions where trade_id = winner and revision = 1);
  if (original->>'net_pnl')::numeric is distinct from 53.00
    or (original->>'gross_pnl')::numeric is distinct from 55.00
    or (original->>'gross_r')::numeric is distinct from 1.10
    or (original->>'planned_rr')::numeric is distinct from 3.50
    or (original->>'risk_amount')::numeric is distinct from 50.00
    or (original->>'balance_before')::numeric is distinct from 1000.00
    or (select current_balance from public.trading_accounts where id = a) <> 1303 then
    raise exception 'Partial exits, costs, or historical balance changed the expected result';
  end if;
  perform public.record_trade(cost_only, trade_input || '{"balance_before":"0","fees":"0.01","commissions":"0"}');
  perform public.set_trade_deleted(cost_only, 1, true, gen_random_uuid());
  perform public.record_trade(zero_trade, trade_input || jsonb_build_object('account_id', b)
    || '{"risk_pct":"0","fees":"0","commissions":"0"}');
  perform public.record_trade(half_cent, trade_input || jsonb_build_object('account_id', b)
    || '{"balance_before":"100","risk_pct":"1","fees":"0","commissions":"0",
         "exits":[{"allocation_pct":"100","planned_rr":"2","outcome":"custom","actual_r":"0.005"}]}');
  changed := jsonb_set(trade_input, '{exits,1,outcome}', '"be"') || jsonb_build_object('account_id', b)
    || '{"fees":"3.25","commissions":"1.75"}';
  perform public.edit_trade(winner, 1, changed, retry);
  perform public.edit_trade(winner, 1, changed, retry);
  perform public.set_trade_deleted(winner, 2, true, gen_random_uuid());
  perform public.set_trade_deleted(winner, 3, false, gen_random_uuid());
  perform public.record_account_movement(b, gen_random_uuid(), 'adjustment', '-500', null, 'Close cash excess', true);
  begin
    perform public.record_account_movement(b, gen_random_uuid(), 'withdrawal', '0.01');
    raise exception 'Negative available balance accepted a withdrawal';
  exception when sqlstate 'TL007' then null;
  end;

  if (select current_balance from public.trading_accounts where id = a) <> 1250
    or (select current_balance from public.trading_accounts where id = b) <> -89.99
    or (select count(*) from public.trades) <> 4
    or (select count(*) from public.trade_revisions where trade_id = winner) <> 4
    or (select snapshot from public.trade_revisions where trade_id = winner and revision = 1) is distinct from original
    or (select count(*) from public.trade_settlements) <> 4
    or (select net_pnl from public.trades where id = cost_only) <> -0.01
    or exists (select 1 from public.trades where id = cost_only and (net_r is not null or return_pct is not null))
    or exists (select 1 from public.trades where id = zero_trade and (net_r is not null or return_pct <> 0))
    or exists (select 1 from public.account_ledger where trade_id = zero_trade)
    then raise exception 'Mixed operations did not preserve expected balances, revisions, or null ratios'; end if;

  if exists (
    select 1 from (
      select l.*, lag(balance_after, 1, 0::numeric) over (partition by account_id order by sequence) as previous,
        row_number() over (partition by account_id order by sequence) as expected_sequence
      from public.account_ledger l where l.user_id = owner_id
    ) chain where balance_before <> previous or sequence <> expected_sequence or balance_before + amount <> balance_after
  ) or exists (
    select 1 from public.trading_accounts acc where acc.current_balance <>
      (select sum(l.amount) from public.account_ledger l where l.account_id = acc.id)
  ) or exists (
    select 1 from public.trades t cross join public.trading_accounts acc
    where coalesce((select sum(l.amount) from public.account_ledger l where (l.trade_id, l.account_id) = (t.id, acc.id)), 0)
      <> case when t.deleted_at is null and t.account_id = acc.id then t.net_pnl else 0 end
  ) then raise exception 'Ledger continuity, cached balance, or active settlement invariant failed'; end if;

  if not exists (select 1 from public.account_ledger_summary(a) s where
      s->>'reconciled' = 'true' and (s->>'deposits')::numeric = 250 and (s->>'trading')::numeric = 0)
    or not exists (select 1 from public.account_ledger_summary(b) s where
      s->>'reconciled' = 'true' and (s->>'withdrawals')::numeric = 50 and (s->>'trading')::numeric = 70.01
      and (s->>'adjustments')::numeric = -510)
    then raise exception 'Cash flows were classified as P&L'; end if;
end;
$$;
set constraints all immediate;
rollback;