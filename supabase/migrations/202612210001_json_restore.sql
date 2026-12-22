begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- The server can attest to a validated payload, but has no elevated data access.
create schema restore_private;
revoke all on schema restore_private from public, anon, authenticated, service_role;
create table restore_private.signing_key (
  singleton boolean primary key default true check (singleton),
  secret bytea not null check (octet_length(secret) = 32)
);
insert into restore_private.signing_key(secret) values (extensions.gen_random_bytes(32));
create table restore_private.receipts (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  request_id uuid not null,
  archive_digest text not null,
  writing_xid xid8,
  summary jsonb,
  created_at timestamptz not null default clock_timestamp(),
  check ((summary is null) = (writing_xid is not null))
);
alter table restore_private.receipts enable row level security;
alter table restore_private.signing_key enable row level security;
revoke all on all tables in schema restore_private from public, anon, authenticated, service_role;

-- Every business row depends on an account or a strategy. Ordinary writers
-- share the gate, including callers that create a project or duplicate a strategy.
create function restore_private.guard_root() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not pg_try_advisory_xact_lock_shared(hashtextextended('tradelab:restore:' || new.user_id::text,0)) then
    raise exception using errcode = 'TL015', message = 'Workspace is busy';
  end if;
  return new;
end;
$$;
create trigger accounts_restore_gate before insert on public.trading_accounts
  for each row execute function restore_private.guard_root();
create trigger strategies_restore_gate before insert on public.strategies
  for each row execute function restore_private.guard_root();

-- Only the definer transaction has a pending receipt for this owner and xid.
-- Neither request headers nor caller-settable GUCs can select this path.
create function restore_private.writing(owner_id uuid) returns boolean
language sql volatile security definer set search_path = '' as $$
  select exists (select from restore_private.receipts
    where user_id = owner_id and writing_xid = pg_current_xact_id_if_assigned())
$$;
create or replace trigger accounts_open_ledger after insert on public.trading_accounts
  for each row when (not restore_private.writing(new.user_id))
  execute function public.initialize_account_ledger();
create or replace trigger trades_post_settlement after insert or update of account_id, net_pnl, deleted_at on public.trades
  for each row when (not restore_private.writing(new.user_id))
  execute function public.post_trade_settlement();

create function public.restore_eligible_v1() returns boolean language sql stable security invoker
set search_path = '' as $$
  select auth.uid() is not null
    and not exists(select from public.trading_accounts where user_id = auth.uid())
    and not exists(select from public.strategies where user_id = auth.uid())
$$;
revoke all on function public.restore_eligible_v1() from public, anon, authenticated, service_role;
grant execute on function public.restore_eligible_v1() to authenticated;

-- The new owner has no planner statistics until after commit. Prefer set joins
-- for whole-workspace checks, keeping ordinary application plans unaffected.
create function restore_private.reconcile(owner_id uuid) returns void
language plpgsql set search_path = '' set enable_nestloop = off set jit = off as $$
begin
  if exists (
    with ordered as (
      select m.*, row_number() over w as rn, lag(balance_after,1,0::numeric) over w as prior,
        lead(sequence) over w as following
      from public.account_ledger m where m.user_id = owner_id
      window w as (partition by account_id order by sequence)
    )
    select from public.trading_accounts a left join ordered o on o.account_id = a.id
    where a.user_id = owner_id and (o.id is null or o.rn <> o.sequence or o.prior <> o.balance_before
      or (o.rn = 1 and (o.movement_type <> 'opening' or o.amount <> a.initial_balance))
      or (o.movement_type = 'migration_adjustment' and o.rn <> 2)
      or (o.following is null and o.balance_after <> a.current_balance))
  ) then raise check_violation; end if;

  -- Validate every revision, including the historical ones that no longer have live child rows.
  if exists (
    with history as (
      select r.*, lag(r.operation) over w as prior, row_number() over w as rn,
        lead(r.revision) over w as following
      from public.trade_revisions r where r.user_id = owner_id
      window w as (partition by trade_id order by revision)
    )
    select from public.trades t left join history r on r.trade_id = t.id
    cross join lateral jsonb_populate_record(null::public.trades,r.snapshot) h
    cross join lateral (
      select count(*) n, sum(e.allocation_pct) allocation,
        sum(e.allocation_pct * e.planned_rr * 0.01) planned,
        sum(e.allocation_pct * e.realized_r * 0.01) realized,
        bool_and(e.position = e.i and e.allocation_pct > 0 and e.planned_rr > 0 and
          case e.outcome when 'sl' then e.realized_r = -1 when 'be' then e.realized_r = 0
            when 'tp' then e.realized_r >= 0 else e.outcome = 'custom' end) ok
      from rows from (jsonb_to_recordset(r.snapshot->'exits') as
        (position integer, allocation_pct numeric, planned_rr numeric, realized_r numeric, outcome text))
        with ordinality as e(position,allocation_pct,planned_rr,realized_r,outcome,i)
    ) portions
    left join public.trading_accounts a on a.user_id = owner_id and a.id = h.account_id
    left join public.strategy_versions v on v.user_id = owner_id and v.strategy_id = h.strategy_id and v.version = h.strategy_version
    where t.user_id = owner_id and (
      r.rn is distinct from r.revision or h.id is distinct from t.id or h.revision is distinct from r.revision
      or a.id is null or v.name is distinct from r.snapshot->>'strategy' or v.strategy_id is null
      or (r.operation = 'deleted') is distinct from (h.deleted_at is not null)
      or r.operation <> case when r.rn=1 then 'created' when r.prior='deleted' then 'restored'
        when h.deleted_at is not null then 'deleted' else 'edited' end
      or (r.following is null and (to_jsonb(h) - 'request_digest' - 'user_id'
        is distinct from to_jsonb(t) - 'request_digest' - 'user_id'))
      or portions.n not between 1 and 2 or portions.allocation is distinct from 100::numeric or portions.ok is not true
      or portions.planned is distinct from h.planned_rr or portions.realized is distinct from h.gross_r
      or h.balance_before < 0 or h.risk_pct not between 0 and 100 or h.fees < 0 or h.commissions < 0
      or h.risk_amount is distinct from coalesce(h.fixed_risk_amount,h.balance_before*h.risk_pct*0.01)
      or (h.fixed_risk_amount is not null and (h.fixed_risk_amount not between 0 and h.balance_before
        or h.risk_pct <> coalesce(public.trade_ratio(h.fixed_risk_amount*100,h.balance_before),0)))
      or h.gross_pnl is distinct from round(h.risk_amount*h.gross_r,2)
      or h.net_pnl is distinct from round(h.risk_amount*h.gross_r-h.fees-h.commissions,2)
      or h.balance_after is distinct from h.balance_before + h.net_pnl
      or h.net_r is distinct from public.trade_ratio(h.net_pnl,h.risk_amount)
      or h.return_pct is distinct from public.trade_ratio(h.net_pnl*100,h.balance_before)
      or exists (select from jsonb_array_elements(r.snapshot->'rules') x
        left join public.strategy_version_rules vr on vr.user_id=owner_id and vr.strategy_id=h.strategy_id
          and vr.version=h.strategy_version and vr.rule_id=(x->>'id')::uuid
        where vr.rule_id is null or vr.name is distinct from x->>'name' or vr.description is distinct from x->>'description')
    )
  ) then raise check_violation; end if;

  -- Compare the current children in two grouped reads.
  if exists (
    with selected as (
      select sr.trade_id,jsonb_agg(jsonb_build_object('id',r.rule_id,'name',r.name,'description',r.description)
        order by r.position) as items
      from public.trade_selected_rules sr join public.strategy_version_rules r
        on (r.user_id,r.strategy_id,r.version,r.rule_id)=(sr.user_id,sr.strategy_id,sr.strategy_version,sr.rule_id)
      where sr.user_id=owner_id group by sr.trade_id
    ), exits as (
      select trade_id,jsonb_agg(jsonb_build_object('position',position,'planned_rr',planned_rr::text,
        'allocation_pct',allocation_pct::text,'outcome',outcome,'realized_r',realized_r::text,
        'take_profit_price',take_profit_price::text) order by position) as items
      from public.trade_exits where user_id=owner_id group by trade_id
    )
    select from public.trades t left join public.trade_revisions r
      on (r.user_id,r.trade_id,r.revision)=(t.user_id,t.id,t.revision)
    left join selected s on s.trade_id=t.id left join exits e on e.trade_id=t.id
    where t.user_id=owner_id and (r.trade_id is null or
      (r.snapshot->'rules',r.snapshot->'exits') is distinct from (coalesce(s.items,'[]'::jsonb),e.items))
  ) then raise check_violation; end if;

  if exists (
    select from public.trade_settlements s left join public.trade_revisions r
      on (r.user_id,r.trade_id,r.revision)=(s.user_id,s.trade_id,s.activated_revision)
    where s.user_id=owner_id and (r.trade_id is null or r.operation='deleted'
      or (s.mode='automatic' and s.activated_revision<>1))
  ) then raise check_violation; end if;
  -- Match the complete signed posting multiset, including both sides of transfers.
  if exists (
    with states as (
      select r.trade_id, r.revision, (r.snapshot->>'account_id')::uuid as account,
        (r.snapshot->>'net_pnl')::numeric as pnl, r.operation, s.mode, s.activated_revision
      from public.trade_revisions r join public.trade_settlements s using(user_id,trade_id)
      where r.user_id=owner_id and r.revision>=s.activated_revision
    ), transitions as (
      select *,lag(account) over w as previous_account,lag(pnl) over w as previous_pnl from states
      window w as (partition by trade_id order by revision)
    ), expected as (
      select trade_id,revision,account,
        case when revision=activated_revision then case mode when 'legacy' then 'legacy_settlement' else 'trade_settlement' end
          when operation='deleted' then 'trade_delete' when operation='restored' then 'trade_restore'
          when previous_account<>account then 'trade_move_in' else 'trade_correction' end as kind,
        case when revision=activated_revision or operation='restored' then pnl
          when operation='deleted' then -previous_pnl when previous_account<>account then pnl else pnl-previous_pnl end as delta
      from transitions
      union all
      select trade_id,revision,previous_account,'trade_move_out',-previous_pnl from transitions
        where previous_account<>account
    ), actual as (
      select trade_id,trade_revision,account_id,movement_type,amount from public.account_ledger
        where user_id=owner_id and trade_id is not null
    )
    select from (select * from expected where delta<>0) e full join actual m
      on (e.trade_id,e.revision,e.account,e.kind,e.delta)=(m.trade_id,m.trade_revision,m.account_id,m.movement_type,m.amount)
      where m.trade_id is null or e.trade_id is null
  ) then raise check_violation; end if;

  if exists (
    select from public.trade_templates t left join public.trade_template_targets x
      on x.user_id=t.user_id and x.template_id=t.id where t.user_id=owner_id
    group by t.id having sum(x.allocation_pct) is distinct from 100::numeric or min(position)<>1
  ) or exists (
    select from public.backtesting_projects p where p.user_id=owner_id and (
      (select sum((x->>'allocation_pct')::numeric) from jsonb_array_elements(p.defaults->'targets') x) is distinct from 100::numeric
      or exists (select from jsonb_array_elements_text(p.defaults->'rule_ids') x
        where not exists (select from public.strategy_version_rules r where r.user_id=owner_id
          and r.strategy_id=p.strategy_id and r.version=p.strategy_version and r.rule_id=x::uuid)))
  ) then raise check_violation; end if;
end;
$$;

-- Only a server-attested v1 data payload can enter this transaction. Derive the
-- owner from the incoming session, never from the archive or an RPC parameter.
create function public.restore_backup_v1(p_request uuid, p_digest text, p_expires bigint, p_payload text, p_proof text)
returns jsonb language plpgsql security definer
set search_path = '' set timezone = 'UTC' set lock_timeout = '4s'
as $$
declare
  owner_id constant uuid := auth.uid();
  expires_now bigint := floor(extract(epoch from clock_timestamp()));
  expected bytea;
  receipt restore_private.receipts;
  payload jsonb;
  counts jsonb;
  total bigint;
  result jsonb;
begin
  if owner_id is null or p_request is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$'
    or p_expires is null or p_expires not between expires_now and expires_now+180
    or p_payload is null or octet_length(p_payload)>50331648
    or p_proof is null or p_proof !~ '^[a-f0-9]{64}$'
    or current_setting('transaction_isolation') <> 'read committed'
  then raise insufficient_privilege; end if;
  select extensions.hmac(convert_to(concat_ws(':','restore-v1',owner_id,p_request,p_digest,p_expires,
    encode(sha256(convert_to(p_payload,'UTF8')),'hex')),'UTF8'), secret, 'sha256')
    into strict expected from restore_private.signing_key;
  if sha256(expected) is distinct from sha256(decode(p_proof,'hex')) then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended('tradelab:restore:' || owner_id::text,0));
  select * into receipt from restore_private.receipts where user_id=owner_id;
  if found and receipt.request_id=p_request and receipt.archive_digest=p_digest then
    return receipt.summary;
  end if;
  if found or not public.restore_eligible_v1() then
    raise exception using errcode='TL016',message='Restore requires an empty workspace';
  end if;

  payload := p_payload::jsonb;
  select jsonb_object_agg(key,jsonb_array_length(value)),sum(jsonb_array_length(value))
    into counts,total from jsonb_each(payload);
  if (select count(*) from jsonb_object_keys(counts))<>15 or not counts ?& array[
    'trading_accounts','strategies','strategy_versions','strategy_rules',
    'strategy_version_rules','trades','trade_selected_rules','trade_exits',
    'trade_revisions','trade_settlements','account_ledger','trade_templates',
    'trade_template_rules','trade_template_targets','backtesting_projects'
  ] or total>180000 then raise check_violation; end if;
  result := jsonb_build_object('manifest',counts,'records',total,'reconciled',true);
  if total=0 then return result; end if;
  insert into restore_private.receipts(user_id,request_id,archive_digest,writing_xid)
    values(owner_id,p_request,p_digest,pg_current_xact_id());
  insert into public.trading_accounts(user_id, id, name, account_type, currency, initial_balance, current_balance,
      default_risk_pct, created_at)
    select owner_id, r.id, r.name, r.account_type, r.currency, r.initial_balance, r.current_balance,
      r.default_risk_pct, r.created_at
    from jsonb_populate_recordset(null::public.trading_accounts, payload->'trading_accounts') r;

  insert into public.strategies(user_id, id, archived, current_version, created_at, updated_at)
    select owner_id, r.id, r.archived, r.current_version, r.created_at, r.updated_at
    from jsonb_populate_recordset(null::public.strategies, payload->'strategies') r;

  insert into public.strategy_versions(user_id, strategy_id, version, name, description, created_at)
    select owner_id, r.strategy_id, r.version, r.name, r.description, r.created_at
    from jsonb_populate_recordset(null::public.strategy_versions, payload->'strategy_versions') r;

  insert into public.strategy_rules(user_id, strategy_id, id)
    select owner_id, r.strategy_id, r.id
    from jsonb_populate_recordset(null::public.strategy_rules, payload->'strategy_rules') r;

  insert into public.strategy_version_rules(user_id, strategy_id, version, rule_id, name, description, position)
    select owner_id, r.strategy_id, r.version, r.rule_id, r.name, r.description, r.position
    from jsonb_populate_recordset(null::public.strategy_version_rules, payload->'strategy_version_rules') r;

  insert into public.trades(user_id, id, account_id, strategy_id, strategy_version, instrument, trade_date,
      direction, session_name, entry_price, stop_price, notes, outcome_label,
      higher_timeframe, lower_timeframe, duration_days, duration_hours, duration_minutes, entry_at,
      exit_at, balance_before, risk_pct, risk_amount, fixed_risk_amount, planned_rr,
      gross_r, fees, commissions, gross_pnl, net_pnl, net_r,
      return_pct, balance_after, created_at, updated_at, deleted_at, revision, request_digest)
    select owner_id, r.id, r.account_id, r.strategy_id, r.strategy_version, r.instrument, r.trade_date,
      r.direction, r.session_name, r.entry_price, r.stop_price, r.notes, r.outcome_label,
      r.higher_timeframe, r.lower_timeframe, r.duration_days, r.duration_hours, r.duration_minutes, r.entry_at,
      r.exit_at, r.balance_before, r.risk_pct, r.risk_amount, r.fixed_risk_amount, r.planned_rr,
      r.gross_r, r.fees, r.commissions, r.gross_pnl, r.net_pnl, r.net_r,
      r.return_pct, r.balance_after, r.created_at, r.updated_at, r.deleted_at, r.revision, extensions.gen_random_bytes(32)
    from jsonb_populate_recordset(null::public.trades, payload->'trades') r;

  insert into public.trade_selected_rules(user_id, trade_id, strategy_id, strategy_version, rule_id)
    select owner_id, r.trade_id, r.strategy_id, r.strategy_version, r.rule_id
    from jsonb_populate_recordset(null::public.trade_selected_rules, payload->'trade_selected_rules') r;

  insert into public.trade_exits(user_id, trade_id, position, allocation_pct, planned_rr, take_profit_price, outcome,
      realized_r)
    select owner_id, r.trade_id, r.position, r.allocation_pct, r.planned_rr, r.take_profit_price, r.outcome,
      r.realized_r
    from jsonb_populate_recordset(null::public.trade_exits, payload->'trade_exits') r;

  insert into public.trade_revisions(user_id, trade_id, revision, operation, recorded_at, snapshot)
    select owner_id, r.trade_id, r.revision, r.operation, r.recorded_at, r.snapshot
    from jsonb_populate_recordset(null::public.trade_revisions, payload->'trade_revisions') r;

  insert into public.trade_settlements(user_id, trade_id, activated_revision, mode, activated_at, request_id)
    select owner_id, r.trade_id, r.activated_revision, r.mode, r.activated_at, gen_random_uuid()
    from jsonb_populate_recordset(null::public.trade_settlements, payload->'trade_settlements') r;

  insert into public.account_ledger(user_id, id, account_id, sequence, movement_type, amount, balance_before,
      balance_after, recorded_at, effective_date, reason, trade_id, trade_revision, request_id)
    select owner_id, r.id, r.account_id, r.sequence, r.movement_type, r.amount, r.balance_before,
      r.balance_after, r.recorded_at, r.effective_date, r.reason, r.trade_id, r.trade_revision, gen_random_uuid()
    from jsonb_populate_recordset(null::public.account_ledger, payload->'account_ledger') r;

  insert into public.trade_templates(user_id, id, account_id, strategy_id, strategy_version, name, description,
      instrument, direction, session_name, risk_pct, higher_timeframe, lower_timeframe,
      revision, updated_at)
    select owner_id, r.id, r.account_id, r.strategy_id, r.strategy_version, r.name, r.description,
      r.instrument, r.direction, r.session_name, r.risk_pct, r.higher_timeframe, r.lower_timeframe,
      r.revision, r.updated_at
    from jsonb_populate_recordset(null::public.trade_templates, payload->'trade_templates') r;

  insert into public.trade_template_rules(user_id, template_id, strategy_id, strategy_version, rule_id)
    select owner_id, r.template_id, r.strategy_id, r.strategy_version, r.rule_id
    from jsonb_populate_recordset(null::public.trade_template_rules, payload->'trade_template_rules') r;

  insert into public.trade_template_targets(user_id, template_id, position, allocation_pct, planned_rr)
    select owner_id, r.template_id, r.position, r.allocation_pct, r.planned_rr
    from jsonb_populate_recordset(null::public.trade_template_targets, payload->'trade_template_targets') r;

  insert into public.backtesting_projects(user_id, id, account_id, account_type, name, description, strategy_id,
      strategy_version, defaults, state, revision, created_at, updated_at, creation_digest)
    select owner_id, r.id, r.account_id, r.account_type, r.name, r.description, r.strategy_id,
      r.strategy_version, r.defaults, r.state, r.revision, r.created_at, r.updated_at, extensions.gen_random_bytes(32)
    from jsonb_populate_recordset(null::public.backtesting_projects, payload->'backtesting_projects') r;

  perform restore_private.reconcile(owner_id);
  update restore_private.receipts set summary=result, writing_xid=null where user_id=owner_id;
  return result;
exception
  when sqlstate 'TL016' or insufficient_privilege then raise;
  when lock_not_available then raise exception using errcode='TL015',message='Workspace is busy';
  when others then raise exception using errcode='TL017',message='Restore rejected';
end;
$$;
revoke all on all functions in schema restore_private from public, anon, authenticated, service_role;
revoke all on function public.restore_backup_v1(uuid,text,bigint,text,text) from public, anon, authenticated, service_role;
grant execute on function public.restore_backup_v1(uuid,text,bigint,text,text) to authenticated;
commit;
