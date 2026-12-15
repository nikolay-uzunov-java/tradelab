select set_config('benchmark.first', :'first', false), set_config('benchmark.last', :'last', false);
select set_config('benchmark.advanced', :'advanced', false);
do $$
declare
  scenario text;
  i integer;
  strategy uuid;
  account_id uuid;
  version_number integer;
  pattern integer;
  selected jsonb;
  exits jsonb;
begin
  perform set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
  foreach scenario in array array['realistic', 'stress'] loop
    strategy := benchmark.id('lab ' || scenario);
    account_id := benchmark.id('account 1 ' || case scenario when 'realistic' then 0 else 1 end);
    for i in current_setting('benchmark.first')::integer..current_setting('benchmark.last')::integer loop
      version_number := case when i % 5 < 3 then 1 else 2 end;
      pattern := case scenario when 'realistic' then (i * 13 + i / 7) % 24 else i - 1 end;
      select coalesce(jsonb_agg(rule_id order by position), '[]'::jsonb) into selected
      from public.strategy_version_rules where strategy_id = strategy and version = version_number
        and position <= 14 and (pattern & (1 << (position - 1))) <> 0;
      exits := case when i % 4 = 0 then
        '[{"allocation_pct":"60","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"40","planned_rr":"4","outcome":"sl"}]'::jsonb
        when i % 3 = 0 then '[{"allocation_pct":"100","planned_rr":"3","outcome":"sl"}]'::jsonb
        else '[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb end;
      perform public.record_trade(benchmark.id('lab ' || scenario || ' trade ' || i), jsonb_build_object(
        'account_id', account_id, 'strategy_id', strategy, 'strategy_version', version_number,
        'instrument', case when i % 2 = 0 then 'BTC/USD' else 'ETH/USD' end,
        'trade_date', date '2024-01-01' + i % 731, 'direction', case when i % 2 = 0 then 'long' else 'short' end,
        'session_name', 'Synthetic', 'outcome_label', 'Synthetic',
        'higher_timeframe', case when not current_setting('benchmark.advanced')::boolean then '4h'
          when scenario = 'stress' then 'Structure ' || i % 53 else (array['1h','4h','1D'])[i % 3 + 1] end,
        'lower_timeframe', case when not current_setting('benchmark.advanced')::boolean then '5m'
          when scenario = 'stress' then 'Entry ' || i % 71 else (array['1m','5m','15m','1M'])[i % 4 + 1] end,
        'duration_days', 0, 'duration_hours', 0, 'duration_minutes', i % 60, 'balance_before', '1000',
        'risk_pct', '2', 'fees', '0.50', 'commissions', '0.20', 'rule_ids', selected, 'exits', exits));
    end loop;
  end loop;
end;
$$;
analyze public.trades;
analyze public.trade_selected_rules;
analyze public.trade_exits;
analyze public.trade_settlements;
