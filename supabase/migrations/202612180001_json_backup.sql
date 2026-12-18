-- One stable, read-only statement snapshot. Never accept a source user identifier.
create function public.export_backup_v1(p_preview boolean default false)
returns json language plpgsql stable security invoker
set search_path = '' set timezone = 'UTC' set datestyle = 'ISO, YMD'
as $$
declare
  owner_id constant uuid := auth.uid();
  counts jsonb;
  sections json;
  result json;
  byte_limit constant bigint := 134217728;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_preview is null then raise invalid_parameter_value; end if;
  if not p_preview and not pg_try_advisory_xact_lock(hashtextextended('tradelab:backup:' || owner_id::text, 0)) then
    raise exception using errcode = 'TL013', message = 'Backup already in progress';
  end if;

  -- trade_revisions.user_id is intentionally not granted. Its RLS and the owned trade
  -- predicate both apply. The globally unique trade ID identifies the parent.
  select jsonb_build_object(
    'trading_accounts', (select count(*) from public.trading_accounts r where r.user_id = owner_id),
    'strategies', (select count(*) from public.strategies r where r.user_id = owner_id),
    'strategy_versions', (select count(*) from public.strategy_versions r where r.user_id = owner_id),
    'strategy_rules', (select count(*) from public.strategy_rules r where r.user_id = owner_id),
    'strategy_version_rules', (select count(*) from public.strategy_version_rules r where r.user_id = owner_id),
    'trades', (select count(*) from public.trades r where r.user_id = owner_id),
    'trade_selected_rules', (select count(*) from public.trade_selected_rules r where r.user_id = owner_id),
    'trade_exits', (select count(*) from public.trade_exits r where r.user_id = owner_id),
    'trade_revisions', (select count(*) from public.trade_revisions r where exists (select 1 from public.trades t where t.user_id = owner_id and t.id = r.trade_id)),
    'trade_settlements', (select count(*) from public.trade_settlements r where r.user_id = owner_id),
    'account_ledger', (select count(*) from public.account_ledger r where r.user_id = owner_id),
    'trade_templates', (select count(*) from public.trade_templates r where r.user_id = owner_id),
    'trade_template_rules', (select count(*) from public.trade_template_rules r where r.user_id = owner_id),
    'trade_template_targets', (select count(*) from public.trade_template_targets r where r.user_id = owner_id),
    'backtesting_projects', (select count(*) from public.backtesting_projects r where r.user_id = owner_id)
  ) into counts;
  if p_preview then return counts::json; end if;
  if (select sum(value::bigint) from jsonb_each_text(counts)) > 350000 then
    raise exception using errcode = 'TL012', message = 'Backup record limit exceeded';
  end if;

  -- Reject unknown keys even inside historical JSON. Older revisions precede the
  -- settlement and fixed-risk fields, so their absence is preserved.
  if exists (
    select from public.trade_revisions r
    where exists (select 1 from public.trades t where t.user_id = owner_id and t.id = r.trade_id)
      and (r.snapshot - array[
        'id', 'account_id', 'strategy_id', 'strategy_version', 'instrument', 'trade_date',
        'direction', 'session_name', 'entry_price', 'stop_price', 'notes', 'outcome_label',
        'higher_timeframe', 'lower_timeframe', 'duration_days', 'duration_hours', 'duration_minutes', 'entry_at',
        'exit_at', 'balance_before', 'risk_pct', 'risk_amount', 'fixed_risk_amount', 'planned_rr',
        'gross_r', 'fees', 'commissions', 'gross_pnl', 'net_pnl', 'net_r',
        'return_pct', 'balance_after', 'created_at', 'updated_at', 'deleted_at', 'revision',
        'account', 'strategy', 'account_current_balance', 'settlement_enabled', 'rules', 'exits'
      ] <> '{}'::jsonb
      or exists (select from jsonb_array_elements(r.snapshot->'rules') x
        where x - array['id','name','description'] <> '{}'::jsonb)
      or exists (select from jsonb_array_elements(r.snapshot->'exits') x
        where x - array['position','allocation_pct','planned_rr','take_profit_price','outcome','realized_r'] <> '{}'::jsonb))
  ) or exists (
    select from public.backtesting_projects p where p.user_id = owner_id
      and (p.defaults - array['instrument','higher_timeframe','lower_timeframe','session_name','direction',
        'risk_mode','risk_value','rule_ids','targets','date_from','date_to','trade_target'] <> '{}'::jsonb
      or exists (select from jsonb_array_elements(p.defaults->'targets') x
        where x - array['allocation_pct','planned_rr'] <> '{}'::jsonb))
  ) then raise exception using errcode = 'TL014', message = 'Unsupported historical data'; end if;

  -- Only named columns cross the boundary. Materialization permits a size check
  -- before building a large JSON aggregate. Empty tables must still have arrays.
  with items as materialized (
    select 'trading_accounts' as section, row_number() over (order by r.id) as ordinal,
      row_to_json(fields) as item
    from public.trading_accounts r
    cross join lateral (select
      r.id, r.name, r.account_type, r.currency,
      r.initial_balance::text as initial_balance, r.current_balance::text as current_balance, r.default_risk_pct::text as default_risk_pct, r.created_at
    ) fields
    where r.user_id = owner_id
    union all
    select 'strategies' as section, row_number() over (order by r.id) as ordinal,
      row_to_json(fields) as item
    from public.strategies r
    cross join lateral (select
      r.id, r.archived, r.current_version, r.created_at,
      r.updated_at
    ) fields
    where r.user_id = owner_id
    union all
    select 'strategy_versions' as section, row_number() over (order by r.strategy_id, r.version) as ordinal,
      row_to_json(fields) as item
    from public.strategy_versions r
    cross join lateral (select
      r.strategy_id, r.version, r.name, r.description,
      r.created_at
    ) fields
    where r.user_id = owner_id
    union all
    select 'strategy_rules' as section, row_number() over (order by r.strategy_id, r.id) as ordinal,
      row_to_json(fields) as item
    from public.strategy_rules r
    cross join lateral (select
      r.strategy_id, r.id
    ) fields
    where r.user_id = owner_id
    union all
    select 'strategy_version_rules' as section, row_number() over (order by r.strategy_id, r.version, r.position) as ordinal,
      row_to_json(fields) as item
    from public.strategy_version_rules r
    cross join lateral (select
      r.strategy_id, r.version, r.rule_id, r.name,
      r.description, r.position
    ) fields
    where r.user_id = owner_id
    union all
    select 'trades' as section, row_number() over (order by r.id) as ordinal,
      row_to_json(fields) as item
    from public.trades r
    cross join lateral (select
      r.id, r.account_id, r.strategy_id, r.strategy_version,
      r.instrument, r.trade_date, r.direction, r.session_name,
      r.entry_price::text as entry_price, r.stop_price::text as stop_price, r.notes, r.outcome_label,
      r.higher_timeframe, r.lower_timeframe, r.duration_days, r.duration_hours,
      r.duration_minutes, r.entry_at, r.exit_at, r.balance_before::text as balance_before,
      r.risk_pct::text as risk_pct, r.risk_amount::text as risk_amount, r.fixed_risk_amount::text as fixed_risk_amount, r.planned_rr::text as planned_rr,
      r.gross_r::text as gross_r, r.fees::text as fees, r.commissions::text as commissions, r.gross_pnl::text as gross_pnl,
      r.net_pnl::text as net_pnl, r.net_r::text as net_r, r.return_pct::text as return_pct, r.balance_after::text as balance_after,
      r.created_at, r.updated_at, r.deleted_at, r.revision
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_selected_rules' as section, row_number() over (order by r.trade_id, r.rule_id) as ordinal,
      row_to_json(fields) as item
    from public.trade_selected_rules r
    cross join lateral (select
      r.trade_id, r.strategy_id, r.strategy_version, r.rule_id
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_exits' as section, row_number() over (order by r.trade_id, r.position) as ordinal,
      row_to_json(fields) as item
    from public.trade_exits r
    cross join lateral (select
      r.trade_id, r.position, r.allocation_pct::text as allocation_pct, r.planned_rr::text as planned_rr,
      r.take_profit_price::text as take_profit_price, r.outcome, r.realized_r::text as realized_r
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_revisions' as section, row_number() over (order by r.trade_id, r.revision) as ordinal,
      row_to_json(fields) as item
    from public.trade_revisions r
    cross join lateral (select
      r.trade_id, r.revision, r.operation, r.recorded_at,
      r.snapshot
    ) fields
    where exists (select 1 from public.trades t where t.user_id = owner_id and t.id = r.trade_id)
    union all
    select 'trade_settlements' as section, row_number() over (order by r.trade_id) as ordinal,
      row_to_json(fields) as item
    from public.trade_settlements r
    cross join lateral (select
      r.trade_id, r.activated_revision, r.mode, r.activated_at
    ) fields
    where r.user_id = owner_id
    union all
    select 'account_ledger' as section, row_number() over (order by r.account_id, r.sequence) as ordinal,
      row_to_json(fields) as item
    from public.account_ledger r
    cross join lateral (select
      r.id, r.account_id, r.sequence::text as sequence, r.movement_type,
      r.amount::text as amount, r.balance_before::text as balance_before, r.balance_after::text as balance_after, r.recorded_at,
      r.effective_date, r.reason, r.trade_id, r.trade_revision
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_templates' as section, row_number() over (order by r.id) as ordinal,
      row_to_json(fields) as item
    from public.trade_templates r
    cross join lateral (select
      r.id, r.account_id, r.strategy_id, r.strategy_version,
      r.name, r.description, r.instrument, r.direction,
      r.session_name, r.risk_pct::text as risk_pct, r.higher_timeframe, r.lower_timeframe,
      r.revision, r.updated_at
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_template_rules' as section, row_number() over (order by r.template_id, r.rule_id) as ordinal,
      row_to_json(fields) as item
    from public.trade_template_rules r
    cross join lateral (select
      r.template_id, r.strategy_id, r.strategy_version, r.rule_id
    ) fields
    where r.user_id = owner_id
    union all
    select 'trade_template_targets' as section, row_number() over (order by r.template_id, r.position) as ordinal,
      row_to_json(fields) as item
    from public.trade_template_targets r
    cross join lateral (select
      r.template_id, r.position, r.allocation_pct::text as allocation_pct, r.planned_rr::text as planned_rr
    ) fields
    where r.user_id = owner_id
    union all
    select 'backtesting_projects' as section, row_number() over (order by r.id) as ordinal,
      row_to_json(fields) as item
    from public.backtesting_projects r
    cross join lateral (select
      r.id, r.account_id, r.account_type, r.name,
      r.description, r.strategy_id, r.strategy_version, r.defaults,
      r.state, r.revision, r.created_at, r.updated_at
    ) fields
    where r.user_id = owner_id
  ), sizes as materialized (
    select coalesce(sum(octet_length(item::text) + 2), 0) as bytes from items
  ), grouped as (
    select section, json_agg(item order by ordinal) as records
    from items where (select bytes from sizes) <= byte_limit
    group by section
  )
  select case when (select bytes from sizes) <= byte_limit then
    json_object_agg(name, coalesce(records, '[]'::json) order by name) end
  into sections from jsonb_object_keys(counts) name left join grouped on section = name;

  if sections is null then
    raise exception using errcode = 'TL012', message = 'Backup size limit exceeded';
  end if;
  result := json_build_object('exportedAt', statement_timestamp(), 'manifest', counts, 'data', sections);
  if octet_length(result::text) > byte_limit then
    raise exception using errcode = 'TL012', message = 'Backup size limit exceeded';
  end if;
  return result;
end;
$$;
revoke all on function public.export_backup_v1(boolean) from public, anon, authenticated, service_role;
grant execute on function public.export_backup_v1(boolean) to authenticated;
