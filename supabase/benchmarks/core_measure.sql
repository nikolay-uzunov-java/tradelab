begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
select set_config('benchmark.count', :'count', false);

create temporary table samples (operation text, iteration integer, milliseconds numeric, bytes integer);
do $$
declare
  dataset integer := current_setting('benchmark.count')::integer;
  started timestamptz;
  payload jsonb;
  result jsonb;
  account uuid := benchmark.id('account 1 1');
  key text;
  i integer;
begin
  foreach key in array array['journal_first', 'journal_filter_sort', 'journal_deep_page', 'summary', 'settled_write'] loop
    for i in 0..25 loop
      started := clock_timestamp();
      case key
        when 'journal_first' then select coalesce(jsonb_agg(r), '[]') into result from public.search_trades('{}', 'date', true, 0) r;
        when 'journal_filter_sort' then select coalesce(jsonb_agg(r), '[]') into result from public.search_trades(
          jsonb_build_object('account', account, 'instrument', 'BTC', 'from', '2024-01-05', 'result', 'win'), 'pnl', true, 0) r;
        when 'journal_deep_page' then select coalesce(jsonb_agg(r), '[]') into result from public.search_trades(
          '{}', 'date', true, floor(dataset * 0.6)::integer) r;
        when 'summary' then select jsonb_agg(r) into result from public.account_ledger_summary() r;
        when 'settled_write' then
          payload := benchmark.input(1);
          result := to_jsonb(public.record_trade(benchmark.id('write ' || dataset || ' ' || i), payload));
      end case;
      insert into samples values (key, i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));
    end loop;
  end loop;
end;
$$;
select jsonb_build_object('dataset', current_setting('benchmark.count')::integer, 'owner_visible_trades_before_writes',
  (select count(*) - 26 from public.trades), 'operation', operation,
  'first_ms', (max(milliseconds) filter (where iteration = 0))::numeric(10,3),
  'median_ms', (percentile_cont(0.5) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'p95_ms', (percentile_cont(0.95) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'max_bytes', max(bytes))
from samples group by operation order by operation;
rollback;