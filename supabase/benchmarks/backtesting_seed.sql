set role authenticated;
select set_config('benchmark.calendar', :'calendar', false);
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
select set_config('benchmark.first', :'first', false), set_config('benchmark.last', :'last', false);
do $$
declare
  account constant uuid := benchmark.id('backtesting project');
  current_capital numeric;
  i integer;
begin
  for i in current_setting('benchmark.first')::integer..current_setting('benchmark.last')::integer loop
    select current_balance into current_capital from public.trading_accounts where id = account;
    perform public.record_backtesting_trade(account, 1, benchmark.id('backtesting ' || i),
      benchmark.backtesting_input(i, current_capital) || case when current_setting('benchmark.calendar')::boolean
        then jsonb_build_object('trade_date', date '2024-01-01' + i % 31) else '{}'::jsonb end);
  end loop;
end;
$$;
reset role;
analyze public.trades;
analyze public.trade_exits;
analyze public.account_ledger;
