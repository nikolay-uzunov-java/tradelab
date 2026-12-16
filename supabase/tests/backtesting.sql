-- Only the disposable PostgreSQL stack runs this deliberately rolled-back fixture.
begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000270'), ('00000000-0000-4000-8000-000000000271');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000270', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000272';
  strategy constant uuid := '00000000-0000-4000-8000-000000000273';
  trade constant uuid := '00000000-0000-4000-8000-000000000274';
  rejected constant uuid := '00000000-0000-4000-8000-000000000275';
  settings jsonb;
  input jsonb;
begin
  perform public.save_strategy(strategy, 0, 'SQL testing strategy', null, '[]');
  settings := jsonb_build_object('name', 'Precision project', 'strategy_id', strategy, 'strategy_version', 1,
    'instrument','TEST/USD','higher_timeframe','4h','lower_timeframe','5m','risk_mode','fixed','risk_value','50',
    'initial_balance','1092.50','rule_ids','[]'::jsonb,'targets','[{"allocation_pct":"100","planned_rr":"3.7"}]'::jsonb);
  begin
    perform public.save_backtesting_project(rejected, 0, settings || '{"targets":[{"allocation_pct":"90","planned_rr":"3"}]}');
    raise exception 'Invalid allocations were accepted';
  exception when invalid_parameter_value then null;
  end;
  if exists (select 1 from public.trading_accounts where id = rejected)
    or public.save_backtesting_project(account, 0, settings) <> account
    or public.save_backtesting_project(account, 0, settings) <> account then
    raise exception 'Creation was not atomic and idempotent';
  end if;
  begin
    update public.trading_accounts set account_type = 'demo' where id = account;
    raise exception 'Changing a dedicated account type was accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    update public.backtesting_projects set name = 'Modified directly' where id = account;
    raise exception 'Direct project update was accepted';
  exception when insufficient_privilege then null;
  end;
  input := jsonb_build_object('account_id', account, 'strategy_id', strategy, 'strategy_version',1,
    'instrument','TEST/USD','direction','long','trade_date','2025-01-03','session_name','London',
    'outcome_label','Recorded','higher_timeframe','4h','lower_timeframe','5m','duration_days',0,
    'duration_hours',0,'duration_minutes',5,'balance_before','1092.50','fixed_risk_amount','50',
    'fees','0','commissions','0','rule_ids','[]'::jsonb,
    'exits','[{"allocation_pct":"50","planned_rr":"3.7","outcome":"tp"},{"allocation_pct":"50","planned_rr":"4","outcome":"be"}]'::jsonb);
  if public.record_backtesting_trade(account, 1, trade, input) <> trade then
    raise exception 'Initial quick entry did not return the trade identity';
  end if;
  if public.record_backtesting_trade(account, 1, trade, input) <> trade then
    raise exception 'Quick-entry replay did not return the original trade';
  end if;
  if public.trade_detail(trade)->>'risk_amount' is distinct from '50.0000000000000000'
    or public.trade_detail(trade)->>'fixed_risk_amount' is distinct from '50.00'
    or public.trade_detail(trade)->>'net_pnl' is distinct from '92.50'
    or public.trade_detail(trade)->>'net_r' is distinct from '1.850000000000'
    or (select sum(amount) from public.account_ledger where account_id = account) <> 1185.00
    or (select count(*) from public.account_ledger where account_id = account) <> 2
  then raise exception 'Fixed risk, weighted R or idempotent settlement failed'; end if;

  begin
    perform public.record_backtesting_trade(account, 1, rejected, input);
    raise exception 'Stale balance was accepted';
  exception when sqlstate 'TL010' then null;
  end;
  perform public.set_backtesting_state(account, 1, 'completed');
  begin
    perform public.record_backtesting_trade(account, 2, rejected, input || '{"balance_before":"1185.00"}');
    raise exception 'Closed project accepted a new entry';
  exception when sqlstate 'TL011' then null;
  end;
  begin
    perform public.record_trade(rejected, input || '{"balance_before":"1185.00"}');
    raise exception 'The ordinary journal bypassed the closed workspace';
  exception when sqlstate 'TL011' then null;
  end;
  if public.record_backtesting_trade(account, 1, trade, input) <> trade
    or public.edit_trade(trade, 1, input || '{"notes":"Documented correction"}', gen_random_uuid()) <> 2
    or public.trade_detail(trade)->>'fixed_risk_amount' is distinct from '50.00' then
    raise exception 'Replay or exact fixed-risk correction did not survive closure';
  end if;
  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000271', true);
  if exists (select 1 from public.backtesting_workspaces(array[account])) or exists (select 1 from public.backtesting_projects)
  then raise exception 'Another user can see the project'; end if;
  begin
    perform public.record_backtesting_trade(account, 1, trade, input);
    raise exception 'Another user can replay the project request';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
