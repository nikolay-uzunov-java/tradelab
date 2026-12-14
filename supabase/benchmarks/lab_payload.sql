set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select json_build_object(
  'realistic', public.analytics_journal_snapshot(benchmark.id('account 1 0'), null,
    jsonb_build_object('strategy_id', benchmark.id('lab realistic'))),
  'stress', public.analytics_journal_snapshot(benchmark.id('account 1 1'), null,
    jsonb_build_object('strategy_id', benchmark.id('lab stress'))));