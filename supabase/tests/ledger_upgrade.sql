-- Runs only in the isolated upgrade database after a representative Phase 2.3 fixture.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  trade constant uuid := '00000000-0000-4000-8000-000000000104';
  strategy constant uuid := '00000000-0000-4000-8000-000000000103';
  original jsonb := (select snapshot from public.trade_revisions where trade_id = trade and revision = 1);
  request uuid := gen_random_uuid();
begin
  if (select initial_balance from public.trading_accounts where id = account) <> 1000
    or (select current_balance from public.trading_accounts where id = account) <> 1250.75
    or (select array_agg(amount order by sequence) from public.account_ledger where account_id = account)
      is distinct from array[1000,250.75]
    or (select array_agg(movement_type order by sequence) from public.account_ledger where account_id = account)
      is distinct from array['opening','migration_adjustment']
    or public.trade_detail(trade)->>'settlement_enabled' is distinct from 'false'
    or original->>'net_pnl' is distinct from '150.00'
    or original #>> '{rules,0,name}' is distinct from 'Original rule'
  then raise exception 'Upgrade changed existing balances, settlement state or historical trade snapshots'; end if;

  if public.edit_trade(trade, 1, jsonb_build_object(
    'account_id', account, 'strategy_id', strategy, 'strategy_version', 1, 'rule_ids', '[]'::jsonb,
    'instrument', 'ETH/USD', 'trade_date', '2026-12-10', 'direction', 'long', 'session_name', 'London',
    'outcome_label', 'Win', 'higher_timeframe', '4h', 'lower_timeframe', '3m', 'duration_days', 0,
    'duration_hours', 0, 'duration_minutes', 0, 'balance_before', '1000', 'risk_pct', '5', 'fees', '0',
    'commissions', '0', 'notes', 'Legacy edit', 'exits', '[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb
  ), gen_random_uuid()) <> 2 then raise exception 'Could not edit legacy trade'; end if;
  perform public.set_trade_deleted(trade, 2, true, gen_random_uuid());
  begin
    perform public.settle_legacy_trade(trade, 3, request, true);
    raise exception 'Deleted legacy trade was settled';
  exception when sqlstate 'TL004' then null;
  end;
  perform public.set_trade_deleted(trade, 3, false, gen_random_uuid());
  begin
    perform public.settle_legacy_trade(trade, 4, request, false);
    raise exception 'Missing legacy confirmation was ignored';
  exception when invalid_parameter_value then null;
  end;
  if (select current_balance from public.trading_accounts where id = account) <> 1250.75
    or (select count(*) from public.account_ledger where account_id = account) <> 2
  then raise exception 'Unsettled legacy history moved cash'; end if;
  perform public.settle_legacy_trade(trade, 4, request, true);
  perform public.settle_legacy_trade(trade, 4, request, true);
  if (select current_balance from public.trading_accounts where id = account) <> 1400.75
    or (select count(*) from public.account_ledger where account_id = account) <> 3
    or public.trade_detail(trade)->>'settlement_enabled' is distinct from 'true'
    or (select snapshot from public.trade_revisions where trade_id = trade and revision = 1) is distinct from original
  then raise exception 'Legacy activation duplicated cash or rewrote history'; end if;
  perform public.set_trade_deleted(trade, 4, true, gen_random_uuid());
  if (select current_balance from public.trading_accounts where id = account) <> 1250.75
  then raise exception 'Activated legacy deletion did not reverse settlement'; end if;
end;
$$;
set constraints all immediate;
rollback;
