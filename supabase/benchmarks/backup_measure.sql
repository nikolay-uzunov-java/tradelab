set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000398',false) as participant \gset
do $$
declare
  samples float8[] := '{}';
  started timestamptz;
  result json;
begin
  for i in 0..5 loop
    started := clock_timestamp();
    result := public.export_backup_v1();
    if i > 0 then samples := array_append(samples,extract(epoch from clock_timestamp()-started)*1000); end if;
  end loop;
  select array_agg(v order by v) into samples from unnest(samples) v;
  raise notice 'SQL median % ms p95 % ms bytes %',samples[3],samples[5],octet_length(result::text);
end;
$$;
