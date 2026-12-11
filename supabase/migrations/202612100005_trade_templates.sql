begin;

create table public.trade_templates (
  id uuid primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  account_id uuid not null,
  strategy_id uuid not null,
  strategy_version integer not null,
  name text not null check (char_length(name) between 1 and 120),
  description text check (char_length(description) <= 4000),
  instrument text not null check (char_length(instrument) between 1 and 80),
  direction text not null check (direction in ('long', 'short')),
  session_name text not null check (char_length(session_name) between 1 and 80),
  risk_pct numeric(15,12) not null check (risk_pct between 0 and 100),
  higher_timeframe text not null check (char_length(higher_timeframe) between 1 and 40),
  lower_timeframe text not null check (char_length(lower_timeframe) between 1 and 40),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default clock_timestamp(),
  unique (user_id, id),
  unique (user_id, id, strategy_id, strategy_version),
  foreign key (user_id, account_id) references public.trading_accounts(user_id, id),
  foreign key (user_id, strategy_id, strategy_version) references public.strategy_versions(user_id, strategy_id, version)
);
create index trade_templates_owner_updated on public.trade_templates (user_id, updated_at desc, id);
create index trade_templates_owner_account on public.trade_templates (user_id, account_id);
create index trade_templates_owner_strategy on public.trade_templates (user_id, strategy_id, strategy_version);

create table public.trade_template_rules (
  user_id uuid not null,
  template_id uuid not null,
  strategy_id uuid not null,
  strategy_version integer not null,
  rule_id uuid not null,
  primary key (user_id, template_id, rule_id),
  foreign key (user_id, template_id, strategy_id, strategy_version)
    references public.trade_templates(user_id, id, strategy_id, strategy_version) on delete cascade,
  foreign key (user_id, strategy_id, strategy_version, rule_id)
    references public.strategy_version_rules(user_id, strategy_id, version, rule_id)
);

create table public.trade_template_targets (
  user_id uuid not null,
  template_id uuid not null,
  position smallint not null check (position between 1 and 2),
  allocation_pct numeric(15,12) not null check (allocation_pct > 0 and allocation_pct <= 100),
  planned_rr numeric(16,12) not null check (planned_rr > 0 and planned_rr < 10000),
  primary key (user_id, template_id, position),
  foreign key (user_id, template_id) references public.trade_templates(user_id, id) on delete cascade
);

-- Retain only request receipts after deletion. They prevent retries from resurrecting a template.
create table public.trade_template_requests (
  user_id uuid not null references public.profiles(id) on delete cascade,
  template_id uuid not null,
  request_id uuid not null,
  digest bytea not null check (octet_length(digest) = 32),
  result_revision integer not null check (result_revision > 0),
  primary key (user_id, template_id, request_id)
);

alter table public.trade_templates enable row level security;
alter table public.trade_template_rules enable row level security;
alter table public.trade_template_targets enable row level security;
alter table public.trade_template_requests enable row level security;
create policy template_read_own on public.trade_templates for select to authenticated using (user_id = (select auth.uid()));
create policy template_rules_read_own on public.trade_template_rules for select to authenticated using (user_id = (select auth.uid()));
create policy template_targets_read_own on public.trade_template_targets for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.trade_templates, public.trade_template_rules, public.trade_template_targets, public.trade_template_requests
  from public, anon, authenticated, service_role;
grant select on public.trade_templates, public.trade_template_rules, public.trade_template_targets to authenticated;

create function public.mutate_trade_template(p_id uuid, p_expected integer, p_request uuid, p_input jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  spaces constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  draft public.trade_templates;
  selected_ids uuid[];
  portion jsonb;
  targets public.trade_template_targets[] := '{}';
  target public.trade_template_targets;
  allocated numeric := 0;
  current_revision integer;
  request_hash bytea;
  receipt public.trade_template_requests;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null or p_request is null or p_expected is null or p_expected < 0
    or (p_input is null and p_expected = 0) then raise invalid_parameter_value; end if;

  if p_input is not null then
    if jsonb_typeof(p_input) is distinct from 'object' or octet_length(p_input::text) > 950000
      or jsonb_typeof(p_input->'rule_ids') is distinct from 'array'
      or jsonb_typeof(p_input->'targets') is distinct from 'array'
      or not coalesce(p_input->>'strategy_version' ~ '^[1-9][0-9]{0,9}$', false)
      then raise invalid_parameter_value; end if;
    if jsonb_array_length(p_input->'targets') not between 1 and 2 then raise invalid_parameter_value; end if;

    draft.id := p_id;
    draft.user_id := owner_id;
    draft.account_id := (p_input->>'account_id')::uuid;
    draft.strategy_id := (p_input->>'strategy_id')::uuid;
    draft.strategy_version := (p_input->>'strategy_version')::integer;
    draft.name := btrim(p_input->>'name', spaces);
    draft.description := nullif(btrim(p_input->>'description', spaces), '');
    draft.instrument := btrim(p_input->>'instrument', spaces);
    draft.direction := p_input->>'direction';
    draft.session_name := btrim(p_input->>'session_name', spaces);
    draft.higher_timeframe := btrim(p_input->>'higher_timeframe', spaces);
    draft.lower_timeframe := btrim(p_input->>'lower_timeframe', spaces);
    draft.risk_pct := public.trade_decimal(p_input->>'risk_pct', 3, 12);
    if not coalesce(
      draft.direction in ('long', 'short') and draft.risk_pct between 0 and 100 and
      char_length(draft.name) between 1 and 120 and char_length(draft.instrument) between 1 and 80 and
      char_length(draft.session_name) between 1 and 80 and char_length(draft.higher_timeframe) between 1 and 40 and
      char_length(draft.lower_timeframe) between 1 and 40 and coalesce(char_length(draft.description), 0) <= 4000,
      false
    ) then raise invalid_parameter_value; end if;

    select coalesce(array_agg(distinct value::uuid order by value::uuid), '{}'::uuid[]) into selected_ids
      from jsonb_array_elements_text(p_input->'rule_ids');
    if array_position(selected_ids, null) is not null then raise invalid_parameter_value; end if;

    for portion in select value from jsonb_array_elements(p_input->'targets') loop
      target := (owner_id, p_id, cardinality(targets) + 1,
        public.trade_decimal(portion->>'allocation_pct', 3, 12),
        public.trade_decimal(portion->>'planned_rr', 4, 12));
      if not coalesce(target.allocation_pct > 0 and target.allocation_pct <= 100 and target.planned_rr > 0, false)
        then raise invalid_parameter_value; end if;
      allocated := allocated + target.allocation_pct;
      targets := array_append(targets, target);
    end loop;
    if allocated <> 100 then raise invalid_parameter_value; end if;
  end if;
  request_hash := sha256(convert_to(jsonb_build_array(p_expected, to_jsonb(draft), selected_ids, targets)::text, 'UTF8'));

  perform pg_advisory_xact_lock(hashtextextended(owner_id::text || ':' || p_id::text, 0));
  select * into receipt from public.trade_template_requests
    where (user_id, template_id, request_id) = (owner_id, p_id, p_request);
  if found then
    if receipt.digest = request_hash then return receipt.result_revision; end if;
    raise exception using errcode = 'TL005', message = 'Template request already used';
  end if;

  select revision into current_revision from public.trade_templates
    where (user_id, id) = (owner_id, p_id) for update;
  if p_expected = 0 then
    if found or exists (select 1 from public.trade_template_requests where (user_id, template_id) = (owner_id, p_id))
      then raise exception using errcode = 'TL005', message = 'Template identity already used'; end if;
  elsif not found then
    raise insufficient_privilege;
  elsif current_revision <> p_expected then
    raise exception using errcode = 'TL004', message = 'Template changed since it was opened';
  end if;

  draft.revision := p_expected + 1;
  if p_input is null then
    delete from public.trade_templates where (user_id, id) = (owner_id, p_id);
  else
    if not exists (select 1 from public.trading_accounts where (user_id, id) = (owner_id, draft.account_id))
      or not exists (select 1 from public.strategy_versions
        where (user_id, strategy_id, version) = (owner_id, draft.strategy_id, draft.strategy_version))
      then raise insufficient_privilege; end if;

    draft.updated_at := clock_timestamp();
    if p_expected = 0 then
      insert into public.trade_templates select (draft).*;
    else
      delete from public.trade_template_rules where (user_id, template_id) = (owner_id, p_id);
      delete from public.trade_template_targets where (user_id, template_id) = (owner_id, p_id);
      update public.trade_templates set (account_id, strategy_id, strategy_version, name, description, instrument,
        direction, session_name, risk_pct, higher_timeframe, lower_timeframe, revision, updated_at) =
        (draft.account_id, draft.strategy_id, draft.strategy_version, draft.name, draft.description, draft.instrument,
        draft.direction, draft.session_name, draft.risk_pct, draft.higher_timeframe, draft.lower_timeframe,
        draft.revision, draft.updated_at)
      where (user_id, id) = (owner_id, p_id);
    end if;
    insert into public.trade_template_rules
      select owner_id, p_id, draft.strategy_id, draft.strategy_version, value from unnest(selected_ids) as value;
    insert into public.trade_template_targets select * from unnest(targets);
  end if;
  insert into public.trade_template_requests values (owner_id, p_id, p_request, request_hash, draft.revision);
  return draft.revision;
end;
$$;

create view public.trade_template_details with (security_invoker = true) as
select t.id, t.account_id, t.strategy_id, t.strategy_version, t.name, t.description, t.instrument, t.direction, t.session_name,
  t.risk_pct::text as risk_pct, t.higher_timeframe, t.lower_timeframe, t.revision, t.updated_at,
  a.name as account, v.name as strategy, s.current_version, s.archived,
  coalesce((select jsonb_agg(r.rule_id order by r.rule_id) from public.trade_template_rules r
    where (r.user_id, r.template_id) = (t.user_id, t.id)), '[]'::jsonb) as rule_ids,
  coalesce((select jsonb_agg(jsonb_build_object('allocation_pct', x.allocation_pct::text, 'planned_rr', x.planned_rr::text)
    order by x.position) from public.trade_template_targets x
    where (x.user_id, x.template_id) = (t.user_id, t.id)), '[]'::jsonb) as targets
from public.trade_templates t
join public.trading_accounts a on (a.user_id, a.id) = (t.user_id, t.account_id)
join public.strategy_versions v on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
join public.strategies s on (s.user_id, s.id) = (t.user_id, t.strategy_id);

create function public.search_trade_templates(p_query text default '', p_account uuid default null,
  p_strategy uuid default null, p_sort text default 'updated', p_offset integer default 0)
returns setof jsonb language sql stable set search_path = ''
as $$
  select to_jsonb(t) from public.trade_template_details t
  where (p_account is null or t.account_id = p_account) and (p_strategy is null or t.strategy_id = p_strategy)
    and (coalesce(p_query, '') = '' or strpos(lower(t.name), lower(left(p_query, 120))) > 0
      or strpos(lower(t.instrument), lower(left(p_query, 120))) > 0 or strpos(lower(t.strategy), lower(left(p_query, 120))) > 0)
  order by case when p_sort = 'name' then lower(t.name) end, t.updated_at desc, t.id
  limit 31 offset greatest(0, p_offset);
$$;

create function public.load_trade_template(p_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('template', to_jsonb(t), 'strategy', public.journal_strategy(t.strategy_id, t.strategy_version),
    'account', jsonb_build_object('id', a.id, 'name', a.name, 'current_balance', a.current_balance::text,
    'default_risk_pct', a.default_risk_pct::text))
  from public.trade_template_details t join public.trading_accounts a on a.user_id = (select auth.uid()) and a.id = t.account_id
  where t.id = p_id;
$$;

revoke all on public.trade_template_details from public, anon, authenticated, service_role;
grant select on public.trade_template_details to authenticated;
revoke all on function public.mutate_trade_template(uuid, integer, uuid, jsonb),
  public.search_trade_templates(text, uuid, uuid, text, integer), public.load_trade_template(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.mutate_trade_template(uuid, integer, uuid, jsonb),
  public.search_trade_templates(text, uuid, uuid, text, integer), public.load_trade_template(uuid) to authenticated;

commit;