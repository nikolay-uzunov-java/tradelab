-- Only run through the disposable stack. The first line holds timings, the second the synthetic snapshot.
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-4000-8000-000000000398';
select set_config('benchmark.kind', :'kind', false) as benchmark_kind \gset
do $$
declare
  samples numeric[] := '{}';
  started timestamptz;
  kind text := current_setting('benchmark.kind');
  accounts uuid[] := array['00000000-0000-4000-8000-000000000370']::uuid[];
  filters jsonb := case when kind='calendar' then '{"date_from":"2024-01-01","date_to":"2024-01-31"}' else '{}' end;
  result jsonb;
begin
  for i in 0..5 loop
    started := clock_timestamp();
    result := public.csv_report_v1(kind,accounts,null,filters);
    if i>0 then
      samples := array_append(samples,extract(epoch from clock_timestamp()-started)*1000);
    end if;
  end loop;
  perform set_config('benchmark.samples', to_json(samples)::text, false);
end $$;
select current_setting('benchmark.samples');
select public.csv_report_v1(:'kind',array['00000000-0000-4000-8000-000000000370']::uuid[],null,
  case when :'kind'='calendar' then '{"date_from":"2024-01-01","date_to":"2024-01-31"}'::jsonb else '{}'::jsonb end);
