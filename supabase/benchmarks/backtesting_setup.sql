set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
select public.save_backtesting_project(benchmark.id('backtesting project'), 0, jsonb_build_object(
  'name', 'Synthetic project', 'strategy_id', benchmark.id('strategy 1 0'), 'strategy_version', 2,
  'instrument', 'TEST/USD', 'higher_timeframe', '4h', 'lower_timeframe', '5m', 'risk_mode', 'fixed', 'risk_value', '50',
  'initial_balance', '1000', 'rule_ids', '[]'::jsonb, 'targets', '[{"allocation_pct":"100","planned_rr":"3"}]'::jsonb));
reset role;
create function benchmark.backtesting_input(i integer, balance numeric) returns jsonb language sql stable as $$
  select jsonb_build_object('account_id', benchmark.id('backtesting project'), 'strategy_id', benchmark.id('strategy 1 0'),
    'strategy_version', case when i % 2 = 0 then 1 else 2 end,
    'instrument', case when i % 7 = 0 then 'BTC/USD' else 'TEST/USD' end,
    'trade_date', date '2024-01-01' + i % 366, 'direction', case when i % 2 = 0 then 'long' else 'short' end,
    'session_name', 'Synthetic', 'outcome_label', 'Synthetic', 'higher_timeframe', '4h', 'lower_timeframe', '5m',
    'duration_days', 0, 'duration_hours', 0, 'duration_minutes', i % 60, 'balance_before', balance::text,
    'fixed_risk_amount', '50', 'fees', '0.50', 'commissions', '0.20', 'rule_ids', '[]'::jsonb,
    'exits', case when i % 4 = 0 then
      '[{"allocation_pct":"60","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"40","planned_rr":"4","outcome":"sl"}]'::jsonb
      when i % 3 = 0 then '[{"allocation_pct":"100","planned_rr":"3","outcome":"sl"}]'::jsonb
      else '[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb end);
$$;
