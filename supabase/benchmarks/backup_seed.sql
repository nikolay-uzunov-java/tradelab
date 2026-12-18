-- The runner allocates this database and synthetic Auth owner exclusively for this benchmark.
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000398') on conflict do nothing;
select set_config('benchmark.first', :'first', false), set_config('benchmark.last', :'last', false);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000370';
  strategy constant uuid := '00000000-0000-4000-8000-000000000371';
  start_n int := current_setting('benchmark.first')::int;
  end_n int := current_setting('benchmark.last')::int;
  v int;
  pattern int;
  rules jsonb;
  draft jsonb;
begin
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000398',true);
  if start_n = 1 then
    perform public.create_ledger_account(account,'Release sample','backtesting','10000','2');
    select jsonb_agg(jsonb_build_object('name','Signal ' || i) order by i) into rules from generate_series(1,16) i;
    perform public.save_strategy(strategy,0,'Release sample',null,rules);
    select jsonb_agg(jsonb_build_object('name','Revision ' || position,'id',rule_id) order by position)
      into rules from public.strategy_version_rules where strategy_id=strategy and version=1 and position<=15;
    perform public.save_strategy(strategy,1,'Release revised',null,rules || '[{"name":"Additional"}]');
  end if;
  for i in start_n..end_n loop
    v := 1 + i % 2;
    pattern := i % 4;
    select coalesce(jsonb_agg(rule_id order by position),'[]') into rules
      from public.strategy_version_rules where strategy_id=strategy and version=v and position<=15
      and (pattern & (1 << (position-1))) <> 0;
    draft := jsonb_build_object(
      'account_id',account,'strategy_id',strategy,'strategy_version',v,'rule_ids',rules,
      'instrument',case when i%100=0 then 'SELECTIVE' else 'BTC/USD' end,
      'direction',case when i%2=0 then 'long' else 'short' end,
      'trade_date',date '2024-01-01'+case when i%2=0 then 1 else i%31 end,
      'higher_timeframe','4h','lower_timeframe',case when i%2=0 then '1M' else '1m' end,
      'session_name','London','outcome_label','Observed','duration_days',0,'duration_hours',0,'duration_minutes',i%60,
      'balance_before','1000','risk_pct','2','fees','0.50','commissions','0.20',
      'exits',case when i%4=0 then '[{"allocation_pct":"60","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"40","planned_rr":"4","outcome":"sl"}]'::jsonb
        when i%3=0 then '[{"allocation_pct":"100","planned_rr":"3","outcome":"sl"}]'::jsonb
        else '[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb end);
    perform public.record_trade(md5('position '||i)::uuid,draft);
    if i % 10 = 0 then
      perform public.edit_trade(md5('position '||i)::uuid,1,draft || '{"notes":"Review"}',gen_random_uuid());
    end if;
  end loop;
  for i in greatest(2,(start_n-1)*3/2+1)..end_n*3/2 loop
    perform public.record_account_movement(account,md5('capital '||i)::uuid,
      (array['deposit','withdrawal','adjustment'])[i%3+1],'1',null,'Synthetic correction',true);
  end loop;
end;
$$;
analyze public.trades;
analyze public.trade_exits;
analyze public.trade_selected_rules;
analyze public.account_ledger;
analyze public.trade_settlements;
