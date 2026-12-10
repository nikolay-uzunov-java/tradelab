-- Disposable database only. Fixtures and assertions roll back.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000011'), ('00000000-0000-4000-8000-000000000012');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000011', true);

do $$
declare
  strategy constant uuid := '00000000-0000-4000-8000-000000000021';
  copy_id constant uuid := '00000000-0000-4000-8000-000000000022';
  rule_a uuid;
  rule_b uuid;
  definition jsonb;
  history jsonb;
begin
  if exists (select 1 from public.list_strategies(false, 0)) then raise exception 'Unexpected seed strategies'; end if;
  perform public.save_strategy(strategy, 0, ' Setup ', null, '[{"name":"A"},{"name":"B"},{"name":"C"}]');
  perform public.save_strategy(strategy, 0, ' Setup ', null, '[{"name":"A"},{"name":"B"},{"name":"C"}]');
  if (select count(*) from public.strategy_versions) <> 1 then raise exception 'Duplicate creation'; end if;
  begin
    perform public.save_strategy(strategy, 0, 'Different definition', null, '[]');
    raise exception 'Creation identity was reused for a different definition';
  exception when invalid_parameter_value then null;
  end;

  history := public.strategy_detail(strategy, 1, 0);
  rule_a := (history #>> '{rules,0,id}')::uuid;
  rule_b := (history #>> '{rules,1,id}')::uuid;
  definition := jsonb_build_array(
    jsonb_build_object('id', rule_b, 'name', 'B revised'),
    jsonb_build_object('id', rule_a, 'name', 'A'),
    jsonb_build_object('name', 'D', 'description', 'New rule')
  );
  perform public.save_strategy(strategy, 1, 'Setup 2', 'Notes', definition);
  if public.strategy_detail(strategy, 2, 0) #>> '{rules,0,id}' <> rule_b::text
    or public.strategy_detail(strategy, 2, 0) #>> '{rules,1,id}' <> rule_a::text
    or public.strategy_detail(strategy, 2, 0) #>> '{rules,2,name}' <> 'D'
    or public.strategy_detail(strategy, 1, 0)->'rules' is distinct from history->'rules'
    or public.strategy_detail(strategy, 1, 0)->>'name' <> 'Setup' then
    raise exception 'Rule order, stable identities or immutable history failed';
  end if;

  definition := public.strategy_detail(strategy, 2, 0)->'rules';
  perform public.save_strategy(strategy, 2, ' Setup 2 ', 'Notes', definition);
  perform public.save_strategy(strategy, 1, 'Setup 2', 'Notes', definition);
  if (select count(*) from public.strategy_versions) <> 2 then raise exception 'Unchanged snapshot published'; end if;

  begin
    perform public.save_strategy(strategy, 1, 'Stale', null, '[]');
    raise exception 'Stale publication allowed';
  exception when sqlstate 'TL001' then null;
  end;

  begin
    perform public.save_strategy(strategy, 2, 'Broken', null, jsonb_build_array(
      jsonb_build_object('name', 'Would be inserted'),
      jsonb_build_object('id', rule_a, 'name', 'A'),
      jsonb_build_object('id', rule_a, 'name', 'Duplicate')
    ));
    raise exception 'Duplicate rule allowed';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.strategy_versions) <> 2 or (select count(*) from public.strategy_rules) <> 4 then
    raise exception 'Partial publication persisted';
  end if;

  begin
    perform public.save_strategy(strategy, 2, U&'\00A0\2003', null, '[]');
    raise exception 'Blank strategy name allowed';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.save_strategy(strategy, 2, 'Invalid rule', null, '[{"name":" "}]');
    raise exception 'Blank rule name allowed';
  exception when invalid_parameter_value then null;
  end;

  perform public.duplicate_strategy(strategy, 2, copy_id);
  perform public.duplicate_strategy(strategy, 2, copy_id);
  if (select count(*) from public.strategy_versions where strategy_id = copy_id) <> 1
    or public.strategy_detail(copy_id, 1, 0)->>'name' <> 'Setup 2 (copy)'
    or (select count(*) from public.strategy_version_rules where strategy_id = copy_id) <> 3
    or exists (select 1 from public.strategy_rules a join public.strategy_rules b using (id)
      where a.strategy_id = strategy and b.strategy_id = copy_id) then
    raise exception 'Duplication did not create an independent snapshot';
  end if;
  begin
    perform public.save_strategy(strategy, 2, 'Invalid association', null,
      public.strategy_detail(copy_id, 1, 0)->'rules');
    raise exception 'Other strategy rules accepted';
  exception when invalid_parameter_value then null;
  end;

  perform public.set_strategy_archived(strategy, true);
  perform public.set_strategy_archived(strategy, true);
  if (select count(*) from public.list_strategies(true, 0)) <> 1
    or (select count(*) from public.list_strategies(false, 0)) <> 1 then raise exception 'Archive filter failed'; end if;
  begin
    perform public.save_strategy(strategy, 2, 'Archived edit', null, '[]');
    raise exception 'Archived strategy edit allowed';
  exception when sqlstate 'TL002' then null;
  end;
  perform public.set_strategy_archived(strategy, false);
  if (select count(*) from public.list_strategies(false, 0)) <> 2
    or (select count(*) from public.strategy_versions where strategy_id = strategy) <> 2 then
    raise exception 'Restore changed strategy history';
  end if;

  if exists (
    select 1 from unnest(array['strategies','strategy_versions','strategy_rules','strategy_version_rules']) as t(name)
    where has_table_privilege('public.' || name, 'INSERT,UPDATE,DELETE')
  ) then raise exception 'Unexpected direct write grant'; end if;
  begin
    insert into public.strategy_rules (user_id, strategy_id, id) values (auth.uid(), strategy, gen_random_uuid());
    raise exception 'Direct INSERT allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.strategy_versions set name = 'Rewrite';
    raise exception 'Direct history UPDATE allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.strategy_version_rules;
    raise exception 'Direct history DELETE allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.strategies set user_id = '00000000-0000-4000-8000-000000000012';
    raise exception 'Ownership change allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000012', true);

do $$
begin
  if exists (select 1 from public.strategies) or exists (select 1 from public.strategy_versions)
    or exists (select 1 from public.strategy_rules) or exists (select 1 from public.strategy_version_rules)
    or public.strategy_detail('00000000-0000-4000-8000-000000000021', 1, 0) is not null then
    raise exception 'Cross-user read allowed';
  end if;
  begin
    perform public.save_strategy('00000000-0000-4000-8000-000000000021', 1, 'Unauthorized', null, '[]');
    raise exception 'Cross-user publication succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.duplicate_strategy('00000000-0000-4000-8000-000000000021', 2, gen_random_uuid());
    raise exception 'Cross-user duplication succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.set_strategy_archived('00000000-0000-4000-8000-000000000021', true);
    raise exception 'Cross-user archive succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;

reset role;
do $$
begin
  begin
    insert into public.strategy_rules (user_id, strategy_id, id)
      values ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000021', gen_random_uuid());
    raise exception 'Cross-user foreign key accepted';
  exception when foreign_key_violation then null;
  end;
end;
$$;

set local role anon;
do $$
begin
  begin
    perform public.list_strategies(false, 0);
    raise exception 'Anonymous strategy read allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.save_strategy(gen_random_uuid(), 0, 'Anonymous', null, '[]');
    raise exception 'Anonymous save allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
