select set_config('benchmark.first', :'first', false), set_config('benchmark.last', :'last', false);
do $$
declare
  i integer;
  payload jsonb;
  movement_owner uuid;
begin
  for i in current_setting('benchmark.first')::integer..current_setting('benchmark.last')::integer loop
    movement_owner := benchmark.id('benchmark owner ' || case when i % 5 = 0 then 2 else 1 end);
    perform set_config('request.jwt.claim.sub', movement_owner::text, false);
    payload := benchmark.input(i);
    perform public.record_trade(benchmark.id('trade ' || i), payload);
    if i % 43 = 0 then perform public.set_trade_deleted(benchmark.id('trade ' || i), 1, true, gen_random_uuid()); end if;
  end loop;
end;
$$;
analyze public.trades;
analyze public.trading_accounts;
analyze public.account_ledger;
analyze public.strategy_versions;