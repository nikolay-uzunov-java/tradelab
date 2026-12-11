-- Fully instrumented actual statements for the largest dataset.
load 'auto_explain';
set auto_explain.log_min_duration = '0ms';
set auto_explain.log_nested_statements = on;
set auto_explain.log_analyze = on;
set auto_explain.log_buffers = on;
set auto_explain.log_timing = off;
set auto_explain.log_level = notice;
set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select jsonb_array_length(public.analytics_journal_snapshot(null, array['demo'])->'trades') as eligible;
select jsonb_array_length(public.analytics_journal_snapshot(benchmark.id('account 1 1'), null,
  '{"instrument":"btc/usd","settlement":"settled","date_from":"2024-02-01","date_to":"2025-06-01"}')->'trades') as eligible;
select jsonb_array_length(public.analytics_account_snapshot(benchmark.id('account 1 1'))->'movements') as movements;