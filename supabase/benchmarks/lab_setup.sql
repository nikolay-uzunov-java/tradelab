-- Stored only in the guarded disposable benchmark database.
do $$
declare
  scenario text;
  owner_id uuid := benchmark.id('benchmark owner 1');
  strategy_id uuid;
  definitions jsonb;
begin
  perform set_config('request.jwt.claim.sub', owner_id::text, false);
  foreach scenario in array array['realistic', 'stress'] loop
    strategy_id := benchmark.id('lab ' || scenario);
    select jsonb_agg(jsonb_build_object('name', 'Rule ' || n) order by n)
    into definitions from generate_series(1,16) n;
    perform public.save_strategy(strategy_id, 0, 'Lab ' || scenario, null, definitions);
    select jsonb_agg(jsonb_build_object('id', rule_id, 'name',
      case when position = 1 then 'Revised rule 1' else name end) order by position)
    into definitions from public.strategy_version_rules where strategy_version_rules.strategy_id = benchmark.id('lab ' || scenario)
      and version = 1 and position <= 14;
    perform public.save_strategy(strategy_id, 1, 'Revised ' || scenario, null,
      definitions || '[{"name":"New confirmation"},{"name":"New exit context"}]'::jsonb);
  end loop;
end;
$$;