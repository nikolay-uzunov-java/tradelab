-- Structural probes for owner/state ordering and ledger access using the same predicates and indexes.
set role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
explain (analyze, buffers, summary)
  select t.id from public.trades t where t.user_id = (select auth.uid()) and t.deleted_at is null
  order by t.trade_date desc, t.created_at desc, t.id desc limit 31;
explain (analyze, buffers, summary)
  select t.id from public.trades t where t.user_id = (select auth.uid()) and t.deleted_at is null
    and t.account_id = benchmark.id('account 1 1') and strpos(lower(t.instrument), 'btc') > 0
    and t.trade_date >= date '2024-01-05' and t.net_pnl > 0
  order by t.net_pnl desc, t.trade_date desc, t.created_at desc, t.id desc limit 31;
explain (analyze, buffers, summary)
  select sum(amount) from public.account_ledger
  where user_id = (select auth.uid()) and account_id = benchmark.id('account 1 1');

reset role;
load 'auto_explain';
set auto_explain.log_min_duration = '0ms';
set auto_explain.log_nested_statements = on;
set auto_explain.log_analyze = on;
set auto_explain.log_buffers = on;
set auto_explain.log_timing = off;
set auto_explain.log_level = notice;
set role authenticated;
select count(*) from public.search_trades('{}', 'date', true, 0);