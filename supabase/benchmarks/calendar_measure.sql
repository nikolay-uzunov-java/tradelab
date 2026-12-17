begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
create temporary table samples (operation text, iteration integer, milliseconds numeric, bytes integer);
do $$
declare
  account constant uuid := benchmark.id('backtesting project');
  filters constant jsonb := '{"date_from":"2024-01-01","date_to":"2024-01-31"}';
  started timestamptz;
  result jsonb;
  op text;
begin
  foreach op in array array['month','day'] loop
    for i in 0..15 loop
      started := clock_timestamp();
      result := public.calendar_journal_snapshot(account,null,filters,case when op = 'day' then date '2024-01-02' end);
      insert into samples values (op,i,1000 * extract(epoch from clock_timestamp() - started),octet_length(result::text));
    end loop;
  end loop;
end;
$$;
select jsonb_build_object('dataset', :count, 'operation', operation, 'bytes', max(bytes),
  'median_ms', (percentile_cont(.5) within group (order by milliseconds))::numeric(10,3),
  'p95_ms', (percentile_cont(.95) within group (order by milliseconds))::numeric(10,3))
from samples where iteration > 0 group by operation order by operation;
rollback;
