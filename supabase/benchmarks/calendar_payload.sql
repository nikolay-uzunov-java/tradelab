set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select public.calendar_journal_snapshot(benchmark.id('backtesting project'),null,
  '{"date_from":"2024-01-01","date_to":"2024-01-31"}','2024-01-02');
