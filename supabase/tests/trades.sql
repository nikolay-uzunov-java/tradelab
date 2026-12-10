-- Disposable database only. All fixtures roll back.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000031'), ('00000000-0000-4000-8000-000000000032');
insert into public.trading_accounts (id, user_id, name, account_type, initial_balance, current_balance, default_risk_pct) values
  ('00000000-0000-4000-8000-000000000041', '00000000-0000-4000-8000-000000000031', 'Journal account', 'backtesting', 1000, 1000, 5),
  ('00000000-0000-4000-8000-000000000042', '00000000-0000-4000-8000-000000000032', 'Other account', 'personal', 1000, 1000, 5);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000032', true);
select public.save_strategy('00000000-0000-4000-8000-000000000052', 0, 'Other strategy', null, '[]');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000031', true);

do $$
declare
  strategy constant uuid := '00000000-0000-4000-8000-000000000051';
  account constant uuid := '00000000-0000-4000-8000-000000000041';
  trade constant uuid := '00000000-0000-4000-8000-000000000061';
  id_value uuid;
  rule_a uuid;
  rule_b uuid;
  rule_c uuid;
  input jsonb;
  sample record;
  result jsonb;
begin
  if exists (select 1 from public.list_trades(0)) then raise exception 'Unexpected seed trades'; end if;
  perform public.save_strategy(strategy, 0, 'Historical snapshot', null, '[{"name":"Old rule"},{"name":"Rule B"}]');
  rule_a := (public.strategy_detail(strategy, 1, 0) #>> '{rules,0,id}')::uuid;
  rule_b := (public.strategy_detail(strategy, 1, 0) #>> '{rules,1,id}')::uuid;
  perform public.save_strategy(strategy, 1, 'Current snapshot', null, '[{"name":"New rule"}]');
  rule_c := (public.strategy_detail(strategy, 2, 0) #>> '{rules,0,id}')::uuid;
  perform public.set_strategy_archived(strategy, true);
  if public.journal_strategy(strategy, null)->>'version' is distinct from '2'
    or public.journal_strategy(strategy, 1)->'versions' is distinct from '[2,1]'::jsonb then
    raise exception 'Version selector failed';
  end if;
  if public.journal_options() #>> '{accounts,0,current_balance}' is distinct from '1000.00' then
    raise exception 'Exact account prefill failed';
  end if;

  input := jsonb_build_object('account_id', account, 'strategy_id', strategy, 'strategy_version', 1,
    'instrument', 'ETH/USDT', 'trade_date', '2026-12-10', 'direction', 'short', 'session_name', 'London',
    'outcome_label', 'My outcome', 'higher_timeframe', '4h', 'lower_timeframe', '3m',
    'duration_days', 0, 'duration_hours', 0, 'duration_minutes', 5,
    'entry_at', '2026-12-10T09:00:00Z', 'exit_at', '2026-12-10T09:05:00Z', 'entry_price', '0.000000000001',
    'rule_ids', jsonb_build_array(rule_a, rule_b), 'balance_before', '1000', 'risk_pct', '5',
    'fees', '2', 'commissions', '1.25',
    'exits', '[{"allocation_pct":"50","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"50","planned_rr":"5.5","outcome":"tp"}]'::jsonb);
  perform public.record_trade(trade, input || '{"net_pnl":"987654"}');
  perform public.record_trade(trade, (input || '{"net_pnl":"987654"}') ||
    jsonb_build_object('rule_ids', jsonb_build_array(rule_b, rule_a)));

  result := public.trade_detail(trade);
  if result->>'net_pnl' is distinct from '196.75' or result->>'gross_pnl' is distinct from '200.00'
    or result->>'net_r' is distinct from '3.935000000000' or result->>'return_pct' is distinct from '19.675000000000'
    or result->>'balance_after' is distinct from '1196.75' or result->>'entry_price' is distinct from '0.000000000001'
    or result->>'outcome_label' is distinct from 'My outcome' or result->>'strategy' is distinct from 'Historical snapshot'
    or result #>> '{rules,0,name}' is distinct from 'Old rule'
    or jsonb_array_length(result->'exits') <> 2
    or (select count(*) from public.trades) <> 1
    or (select count(*) from public.trade_selected_rules) <> 2
    or (select current_balance from public.trading_accounts where id = account) <> 1000 then
    raise exception 'Financial calculation, exact history, idempotency or balance isolation failed: %', result;
  end if;

  begin
    perform public.record_trade(trade, input || '{"instrument":"Different"}');
    raise exception 'Different input reused a trade request';
  exception when sqlstate 'TL003' then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), input || jsonb_build_object('rule_ids', jsonb_build_array(rule_c)));
    raise exception 'Rule from a different version was accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), jsonb_set(input, '{exits,1,take_profit_price}', '"-1"'));
    raise exception 'Invalid exit was accepted';
  exception when check_violation then null;
  end;
  if (select count(*) from public.trades) <> 1 or (select count(*) from public.trade_selected_rules) <> 2
    or (select count(*) from public.trade_exits) <> 2 then raise exception 'Partial trade write persisted'; end if;

  begin
    perform public.record_trade(gen_random_uuid(), input || '{"account_id":"00000000-0000-4000-8000-000000000042"}');
    raise exception 'Cross-user account was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), input || '{"strategy_id":"00000000-0000-4000-8000-000000000052"}');
    raise exception 'Cross-user strategy was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), input || '{"balance_before":"10000000000000000"}');
    raise exception 'Out of range balance was accepted';
  exception when numeric_value_out_of_range then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), input || '{"risk_pct":"NaN"}');
    raise exception 'Nonfinite risk was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), input || '{"duration_minutes":4}');
    raise exception 'Mismatched duration was accepted';
  exception when check_violation then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), jsonb_set(input, '{exits,1,allocation_pct}', '"49.999999999999"'));
    raise exception 'Inexact allocations were accepted';
  exception when invalid_parameter_value then null;
  end;

  for sample in
    select * from (values
      ('[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb, '150.00'),
      ('[{"allocation_pct":"100","planned_rr":"3","outcome":"sl"}]', '-50.00'),
      ('[{"allocation_pct":"100","planned_rr":"3","outcome":"be"}]', '0.00'),
      ('[{"allocation_pct":"50","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"50","planned_rr":"5.5","outcome":"tp"}]', '200.00'),
      ('[{"allocation_pct":"50","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"50","planned_rr":"5.5","outcome":"sl"}]', '37.50'),
      ('[{"allocation_pct":"50","planned_rr":"3.7","outcome":"tp"},{"allocation_pct":"50","planned_rr":"8","outcome":"be"}]', '92.50'),
      ('[{"allocation_pct":"50","planned_rr":"3.7","outcome":"tp"},{"allocation_pct":"50","planned_rr":"8","outcome":"sl"}]', '67.50'),
      ('[{"allocation_pct":"33.333333333333","planned_rr":"2","outcome":"custom","actual_r":"-0.25"},{"allocation_pct":"66.666666666667","planned_rr":"4","outcome":"tp"}]', '129.17')
    ) as cases(exits, expected)
  loop
    id_value := public.record_trade(gen_random_uuid(), input || jsonb_build_object(
      'exits', sample.exits, 'fees', '0', 'commissions', '0', 'rule_ids', '[]'::jsonb));
    if public.trade_detail(id_value)->>'net_pnl' is distinct from sample.expected then
      raise exception 'Journal example failed: %', sample.expected;
    end if;
  end loop;

  id_value := public.record_trade(gen_random_uuid(), input ||
    '{"balance_before":"1","risk_pct":"0.5","fees":"0.01","commissions":"0","exits":[{"allocation_pct":"100","planned_rr":"1","outcome":"tp"}]}');
  result := public.trade_detail(id_value);
  if result->>'gross_pnl' is distinct from '0.01' or result->>'net_pnl' is distinct from '-0.01' then
    raise exception 'Half-cent settlement rounded early';
  end if;
  result := public.trade_detail(public.record_trade(gen_random_uuid(), input || '{"balance_before":"0"}'));
  if result->>'net_r' is not null or result->>'return_pct' is not null or result->>'net_pnl' <> '-3.25' then
    raise exception 'Zero-denominator metrics failed';
  end if;

  if exists (select 1 from unnest(array['trades','trade_selected_rules','trade_exits']) as t(name)
    where has_table_privilege('public.' || name, 'INSERT,UPDATE,DELETE')) then raise exception 'Direct write grant'; end if;
  begin
    delete from public.trade_exits;
    raise exception 'Direct exit delete accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000032', true);
do $$
begin
  if exists (select 1 from public.trades) or exists (select 1 from public.trade_exits)
    or exists (select 1 from public.trade_selected_rules) or exists (select 1 from public.list_trades(0))
    or public.trade_detail('00000000-0000-4000-8000-000000000061') is not null then
    raise exception 'Cross-user trade read';
  end if;
end;
$$;
reset role;
set local role anon;
do $$
begin
  begin
    perform public.list_trades(0);
    raise exception 'Anonymous trade reads allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_trade(gen_random_uuid(), '{}');
    raise exception 'Anonymous recording allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
