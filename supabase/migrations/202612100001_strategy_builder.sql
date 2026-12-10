begin;

create table public.strategies (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  archived boolean not null default false,
  current_version integer not null check (current_version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, id)
);

create index strategies_owner_status_updated on public.strategies (user_id, archived, updated_at desc, id);

create table public.strategy_versions (
  user_id uuid not null,
  strategy_id uuid not null,
  version integer not null check (version > 0),
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 4000),
  created_at timestamptz not null default now(),
  primary key (user_id, strategy_id, version),
  foreign key (user_id, strategy_id) references public.strategies(user_id, id) on delete cascade
);

alter table public.strategies add constraint strategy_current_version
  foreign key (user_id, id, current_version)
  references public.strategy_versions(user_id, strategy_id, version) deferrable initially deferred;

create table public.strategy_rules (
  user_id uuid not null,
  strategy_id uuid not null,
  id uuid not null,
  primary key (user_id, strategy_id, id),
  foreign key (user_id, strategy_id) references public.strategies(user_id, id) on delete cascade
);

create table public.strategy_version_rules (
  user_id uuid not null,
  strategy_id uuid not null,
  version integer not null,
  rule_id uuid not null,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 4000),
  position integer not null check (position > 0),
  primary key (user_id, strategy_id, version, rule_id),
  unique (user_id, strategy_id, version, position),
  foreign key (user_id, strategy_id, version)
    references public.strategy_versions(user_id, strategy_id, version) on delete cascade,
  foreign key (user_id, strategy_id, rule_id)
    references public.strategy_rules(user_id, strategy_id, id)
);

alter table public.strategies enable row level security;
alter table public.strategy_versions enable row level security;
alter table public.strategy_rules enable row level security;
alter table public.strategy_version_rules enable row level security;

revoke all on public.strategies, public.strategy_versions, public.strategy_rules, public.strategy_version_rules
  from public, anon, authenticated, service_role;
grant select on public.strategies, public.strategy_versions, public.strategy_rules, public.strategy_version_rules
  to authenticated;

create policy strategies_read_own on public.strategies for select to authenticated using ((select auth.uid()) = user_id);
create policy strategy_versions_read_own on public.strategy_versions for select to authenticated using ((select auth.uid()) = user_id);
create policy strategy_rules_read_own on public.strategy_rules for select to authenticated using ((select auth.uid()) = user_id);
create policy strategy_version_rules_read_own on public.strategy_version_rules for select to authenticated using ((select auth.uid()) = user_id);

create function public.save_strategy(p_id uuid, p_expected integer, p_name text, p_description text, p_rules jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  strategy public.strategies%rowtype;
  previous public.strategy_versions%rowtype;
  next_version integer;
  rule jsonb;
  logical_rule_id uuid;
  rule_position integer := 0;
  normalized jsonb;
  previous_rules jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null or p_expected is null or p_expected < 0
    or jsonb_typeof(p_rules) is distinct from 'array' or octet_length(p_rules::text) > 4000000 then
    raise exception using errcode = '22023', message = 'Invalid strategy input';
  end if;
  p_name := btrim(p_name, whitespace);
  p_description := nullif(btrim(p_description, whitespace), '');
  if p_name is null or char_length(p_name) not between 1 and 120 or char_length(p_description) > 4000 then
    raise exception using errcode = '22023', message = 'Invalid strategy definition';
  end if;

  if exists (
    select 1 from jsonb_array_elements(p_rules) as r(value)
    where jsonb_typeof(value) <> 'object'
      or jsonb_typeof(value->'name') is distinct from 'string'
      or char_length(btrim(value->>'name', whitespace)) not between 1 and 120
      or coalesce(jsonb_typeof(value->'description'), 'null') not in ('string', 'null')
      or char_length(btrim(value->>'description', whitespace)) > 4000
      or coalesce(jsonb_typeof(value->'id'), 'null') not in ('string', 'null')
  ) then
    raise exception using errcode = '22023', message = 'Invalid rule definition';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', (value->>'id')::uuid, 'name', btrim(value->>'name', whitespace),
    'description', nullif(btrim(value->>'description', whitespace), '')
  ) order by ordinality), '[]'::jsonb) into normalized
  from jsonb_array_elements(p_rules) with ordinality as r(value, ordinality);

  if p_expected = 0 then
    if exists (select 1 from jsonb_array_elements(normalized) as r(value) where value->>'id' is not null) then
      raise exception using errcode = '22023', message = 'New strategies need new rules';
    end if;
    insert into public.strategies (id, user_id, current_version) values (p_id, owner_id, 1)
      on conflict (id) do nothing;
    if found then
      next_version := 1;
    else
      select * into previous from public.strategy_versions
        where user_id = owner_id and strategy_id = p_id and version = 1;
      if not found then raise insufficient_privilege; end if;
      select coalesce(jsonb_agg(jsonb_build_object('id', null::uuid, 'name', name, 'description', description)
        order by position), '[]'::jsonb) into previous_rules from public.strategy_version_rules
        where user_id = owner_id and strategy_id = p_id and version = 1;
      if previous.name = p_name and previous.description is not distinct from p_description and previous_rules = normalized then
        return p_id;
      end if;
      raise exception using errcode = '22023', message = 'Creation identity already used';
    end if;
  else
    select * into strategy from public.strategies where id = p_id and user_id = owner_id for update;
    if not found then raise insufficient_privilege; end if;
    if strategy.archived then
      raise exception using errcode = 'TL002', message = 'Strategy is archived';
    end if;

    select * into strict previous from public.strategy_versions
      where user_id = owner_id and strategy_id = p_id and version = strategy.current_version;
    select coalesce(jsonb_agg(jsonb_build_object('id', rule_id, 'name', name, 'description', description)
      order by position), '[]'::jsonb) into previous_rules from public.strategy_version_rules
      where user_id = owner_id and strategy_id = p_id and version = strategy.current_version;
    if previous.name = p_name and previous.description is not distinct from p_description and previous_rules = normalized then
      return p_id;
    end if;
    if strategy.current_version <> p_expected then
      raise exception using errcode = 'TL001', message = 'Strategy version changed';
    end if;
    next_version := strategy.current_version + 1;
  end if;

  insert into public.strategy_versions (user_id, strategy_id, version, name, description)
    values (owner_id, p_id, next_version, p_name, p_description);
  for rule in select value from jsonb_array_elements(normalized) loop
    rule_position := rule_position + 1;
    logical_rule_id := (rule->>'id')::uuid;
    if logical_rule_id is null then
      logical_rule_id := gen_random_uuid();
      insert into public.strategy_rules (user_id, strategy_id, id) values (owner_id, p_id, logical_rule_id);
    elsif not exists (
      select 1 from public.strategy_version_rules r where r.user_id = owner_id and r.strategy_id = p_id
        and r.version = p_expected and r.rule_id = logical_rule_id
    ) then
      raise exception using errcode = '22023', message = 'Rule is not in the current strategy version';
    end if;

    insert into public.strategy_version_rules (user_id, strategy_id, version, rule_id, name, description, position)
      values (owner_id, p_id, next_version, logical_rule_id, rule->>'name', rule->>'description', rule_position);
  end loop;

  update public.strategies set current_version = next_version, updated_at = clock_timestamp()
    where id = p_id and user_id = owner_id;
  return p_id;
end;
$$;

create function public.set_strategy_archived(p_id uuid, p_archived boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_status boolean;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_archived is null then raise invalid_parameter_value; end if;

  select archived into current_status from public.strategies where id = p_id and user_id = owner_id for update;
  if not found then raise insufficient_privilege; end if;

  if current_status <> p_archived then
    update public.strategies set archived = p_archived, updated_at = clock_timestamp()
      where id = p_id and user_id = owner_id;
  end if;
  return p_id;
end;
$$;

create function public.duplicate_strategy(p_source uuid, p_version integer, p_target uuid)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  source_version public.strategy_versions%rowtype;
  rules jsonb;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_source = p_target then raise invalid_parameter_value; end if;
  select * into source_version from public.strategy_versions
    where user_id = owner_id and strategy_id = p_source and version = p_version;
  if not found then raise insufficient_privilege; end if;
  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'description', description) order by position), '[]'::jsonb)
    into rules from public.strategy_version_rules where user_id = owner_id and strategy_id = p_source and version = p_version;
  return public.save_strategy(p_target, 0, left(source_version.name, 113) || ' (copy)', source_version.description, rules);
end;
$$;

create function public.list_strategies(p_archived boolean, p_offset integer)
returns setof jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'archived', s.archived, 'current_version', s.current_version,
    'updated_at', s.updated_at, 'name', v.name, 'description', v.description)
  from public.strategies s join public.strategy_versions v
    on (v.user_id, v.strategy_id, v.version) = (s.user_id, s.id, s.current_version)
  where s.archived = p_archived
  order by s.updated_at desc, s.id
  limit 31 offset greatest(0, p_offset);
$$;

create function public.strategy_detail(p_id uuid, p_version integer, p_offset integer)
returns jsonb language sql stable security invoker set search_path = ''
as $$
  select jsonb_build_object('id', s.id, 'archived', s.archived,
    'current_version', s.current_version, 'created_at', s.created_at, 'updated_at', s.updated_at,
    'version', v.version, 'name', v.name, 'description', v.description, 'published_at', v.created_at,
    'rules', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.rule_id, 'name', r.name, 'description', r.description) order by r.position)
      from public.strategy_version_rules r
      where (r.user_id, r.strategy_id, r.version) = (s.user_id, s.id, v.version)
    ), '[]'::jsonb),
    'history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.version desc) from (
        select version, name, created_at from public.strategy_versions
        where user_id = s.user_id and strategy_id = s.id order by version desc
        limit 31 offset greatest(0, p_offset)
      ) h
    ), '[]'::jsonb))
  from public.strategies s join public.strategy_versions v on (v.user_id, v.strategy_id) = (s.user_id, s.id)
  where s.id = p_id and v.version = coalesce(p_version, s.current_version);
$$;

revoke all on function public.save_strategy(uuid, integer, text, text, jsonb),
  public.set_strategy_archived(uuid, boolean), public.duplicate_strategy(uuid, integer, uuid),
  public.list_strategies(boolean, integer), public.strategy_detail(uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.save_strategy(uuid, integer, text, text, jsonb),
  public.set_strategy_archived(uuid, boolean), public.duplicate_strategy(uuid, integer, uuid),
  public.list_strategies(boolean, integer), public.strategy_detail(uuid, integer, integer)
  to authenticated;

commit;
