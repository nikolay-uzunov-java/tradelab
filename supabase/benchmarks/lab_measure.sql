begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select set_config('benchmark.count', :'count', false) as dataset \gset
create temporary table lab_samples (scenario text, iteration integer, milliseconds numeric, bytes integer);
do $$
declare
  scenario text;
  filters jsonb;
  started timestamptz;
  result jsonb;
  i integer;
begin
  foreach scenario in array array['realistic', 'stress'] loop
    filters := jsonb_build_object('strategy_id', benchmark.id('lab ' || scenario));
    for i in 0..15 loop
      started := clock_timestamp();
      result := public.analytics_journal_snapshot(benchmark.id('account 1 ' ||
        case scenario when 'realistic' then 0 else 1 end), null, filters);
      insert into lab_samples values (scenario, i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));
    end loop;
  end loop;
end;
$$;
select jsonb_build_object('dataset', current_setting('benchmark.count')::integer, 'scenario', scenario,
  'operation', 'snapshot', 'bytes', max(bytes),
  'first_ms', (max(milliseconds) filter (where iteration = 0))::numeric(10,3),
  'median_ms', (percentile_cont(0.5) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'p95_ms', (percentile_cont(0.95) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3))
from lab_samples group by scenario order by scenario;
rollback;