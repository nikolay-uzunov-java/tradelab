set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select json_build_object('journal', public.analytics_journal_snapshot(benchmark.id('backtesting project')),
  'ledger', public.analytics_account_snapshot(benchmark.id('backtesting project')));
