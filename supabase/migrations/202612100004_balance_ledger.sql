begin;

-- Serialize the baseline cutover with old account and journal writes.
lock table public.trades, public.trading_accounts in share row exclusive mode;

create table public.account_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  account_id uuid not null,
  sequence bigint not null check (sequence > 0),
  movement_type text not null check (movement_type in ('opening', 'migration_adjustment', 'deposit', 'withdrawal', 'adjustment',
    'trade_settlement', 'trade_correction', 'trade_delete', 'trade_restore', 'trade_move_out', 'trade_move_in', 'legacy_settlement')),
  amount numeric(25,2) not null check (amount <> 0 or movement_type = 'opening'),
  balance_before numeric(18,2) not null,
  balance_after numeric(18,2) not null,
  recorded_at timestamptz not null default clock_timestamp(),
  effective_date date check (effective_date between date '1000-01-01' and date '9999-12-31'),
  reason text check (char_length(reason) <= 500),
  trade_id uuid,
  trade_revision integer,
  request_id uuid not null,
  unique (user_id, account_id, sequence),
  foreign key (user_id, account_id) references public.trading_accounts(user_id, id) on delete cascade,
  foreign key (user_id, trade_id, trade_revision)
    references public.trade_revisions(user_id, trade_id, revision) deferrable initially deferred,
  check (balance_after = balance_before + amount),
  check (movement_type <> 'opening' or (sequence = 1 and balance_before = 0 and amount >= 0)),
  check (movement_type <> 'deposit' or amount > 0),
  check (movement_type <> 'withdrawal' or (amount < 0 and balance_after >= 0)),
  check (movement_type <> 'adjustment' or nullif(btrim(reason), '') is not null),
  check ((trade_id is not null) = (trade_revision is not null)),
  check ((trade_id is not null) = (movement_type like 'trade_%' or movement_type = 'legacy_settlement'))
);

create unique index ledger_manual_request on public.account_ledger (user_id, account_id, request_id)
  where movement_type in ('deposit', 'withdrawal', 'adjustment');
create unique index ledger_trade_revision_kind on public.account_ledger (user_id, trade_id, trade_revision, movement_type)
  where trade_id is not null;
create index ledger_account_type on public.account_ledger (user_id, account_id, movement_type, sequence desc);
create index ledger_account_effective_date on public.account_ledger
  (user_id, account_id, (coalesce(effective_date, (recorded_at at time zone 'UTC')::date)), sequence desc);

create table public.trade_settlements (
  user_id uuid not null,
  trade_id uuid not null,
  activated_revision integer not null,
  mode text not null check (mode in ('automatic', 'legacy')),
  request_id uuid not null,
  activated_at timestamptz not null default clock_timestamp(),
  primary key (user_id, trade_id),
  foreign key (user_id, trade_id) references public.trades(user_id, id) on delete cascade,
  foreign key (user_id, trade_id, activated_revision)
    references public.trade_revisions(user_id, trade_id, revision) deferrable initially deferred
);

alter table public.account_ledger enable row level security;
alter table public.trade_settlements enable row level security;
create policy account_ledger_read_own on public.account_ledger for select to authenticated
  using ((select auth.uid()) = user_id);
create policy trade_settlements_read_own on public.trade_settlements for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.account_ledger, public.trade_settlements from public, anon, authenticated, service_role;
grant select on public.account_ledger, public.trade_settlements to authenticated;

insert into public.account_ledger (user_id, account_id, sequence, movement_type, amount, balance_before,
  balance_after, recorded_at, reason, request_id)
select user_id, id, 1, 'opening', initial_balance, 0, initial_balance, transaction_timestamp(),
  'Opening balance imported from the existing account', id from public.trading_accounts;
insert into public.account_ledger (user_id, account_id, sequence, movement_type, amount, balance_before,
  balance_after, recorded_at, reason, request_id)
select user_id, id, 2, 'migration_adjustment', current_balance - initial_balance, initial_balance, current_balance,
  transaction_timestamp(), 'Existing current balance minus opening balance at migration', id
from public.trading_accounts where current_balance <> initial_balance;

revoke insert (name, account_type, initial_balance, current_balance, default_risk_pct),
  update (initial_balance, current_balance) on public.trading_accounts from authenticated;
drop policy accounts_insert_own on public.trading_accounts;

create function public.initialize_account_ledger()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.current_balance is distinct from new.initial_balance then
    raise exception using errcode = '22023', message = 'New accounts require matching initial and current balances';
  end if;
  insert into public.account_ledger (user_id, account_id, sequence, movement_type, amount,
    balance_before, balance_after, request_id)
  values (new.user_id, new.id, 1, 'opening', new.initial_balance, 0, new.initial_balance, new.id);
  return new;
end;
$$;
create trigger accounts_open_ledger after insert on public.trading_accounts
  for each row execute function public.initialize_account_ledger();

create function public.create_ledger_account(p_id uuid, p_name text, p_type text, p_opening text, p_risk text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  opening numeric := public.trade_decimal(p_opening, 16, 2);
  risk numeric := public.trade_decimal(p_risk, 3, 12);
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_id is null then raise invalid_parameter_value; end if;
  insert into public.trading_accounts (id, user_id, name, account_type, initial_balance, current_balance, default_risk_pct)
  values (p_id, owner_id, btrim(p_name), p_type, opening, opening, risk) on conflict (id) do nothing;
  if found then return p_id; end if;
  if exists (select 1 from public.trading_accounts where id = p_id and user_id = owner_id
      and name = btrim(p_name) and account_type = p_type and initial_balance = opening and default_risk_pct = risk) then
    return p_id;
  end if;
  raise exception using errcode = 'TL005', message = 'Account request already used';
end;
$$;

-- Caller holds the trade lock for trade operations. Account locks never acquire a trade lock.
create function public.append_account_movement(p_owner uuid, p_account uuid, p_type text, p_amount numeric,
  p_request uuid, p_date date, p_reason text, p_trade uuid, p_revision integer)
returns uuid language plpgsql set search_path = ''
as $$
declare
  balance numeric;
  previous public.account_ledger;
  movement_id uuid;
begin
  select current_balance into balance from public.trading_accounts
    where user_id = p_owner and id = p_account for no key update;
  if not found then raise insufficient_privilege; end if;
  select * into previous from public.account_ledger
    where user_id = p_owner and account_id = p_account order by sequence desc limit 1;
  if not found or previous.balance_after <> balance then
    raise exception using errcode = 'TL006', message = 'Account ledger requires reconciliation';
  end if;
  if p_amount = 0 then return null; end if;
  if p_type = 'withdrawal' and balance + p_amount < 0 then
    raise exception using errcode = 'TL007', message = 'Insufficient funds for withdrawal';
  end if;
  insert into public.account_ledger (user_id, account_id, sequence, movement_type, amount, balance_before,
    balance_after, effective_date, reason, trade_id, trade_revision, request_id)
  values (p_owner, p_account, previous.sequence + 1, p_type, p_amount, balance, balance + p_amount,
    p_date, p_reason, p_trade, p_revision, p_request) returning id into movement_id;
  update public.trading_accounts set current_balance = balance + p_amount
    where user_id = p_owner and id = p_account;
  return movement_id;
end;
$$;

create function public.record_account_movement(p_account uuid, p_request uuid, p_type text, p_amount text,
  p_date date default null, p_reason text default null, p_confirmed boolean default false)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  money numeric := public.trade_decimal(p_amount, 16, 2);
  previous public.account_ledger;
  whitespace constant text := U&'\0009\000A\000B\000C\000D\0020\0085\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
  reason text := nullif(btrim(p_reason, whitespace), '');
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_request is null or p_type is null or p_type not in ('deposit', 'withdrawal', 'adjustment')
    or money is null or money = 0 or (p_type <> 'adjustment' and money < 0)
    or (p_type = 'adjustment' and (reason is null or p_confirmed is distinct from true))
    or char_length(reason) > 500 then
    raise invalid_parameter_value;
  end if;
  if p_type = 'withdrawal' then money := -money; end if;
  perform 1 from public.trading_accounts where user_id = owner_id and id = p_account for no key update;
  if not found then raise insufficient_privilege; end if;
  select * into previous from public.account_ledger
    where user_id = owner_id and account_id = p_account and request_id = p_request
      and movement_type in ('deposit', 'withdrawal', 'adjustment');
  if found then
    if previous.amount = money and previous.movement_type = p_type
      and previous.effective_date is not distinct from p_date and previous.reason is not distinct from reason then
      return previous.id;
    end if;
    raise exception using errcode = 'TL005', message = 'Movement request already used';
  end if;
  return public.append_account_movement(owner_id, p_account, p_type, money, p_request, p_date, reason, null, null);
end;
$$;

create function public.post_trade_settlement()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.trade_settlements (user_id, trade_id, activated_revision, mode, request_id)
      values (new.user_id, new.id, new.revision, 'automatic', new.id);
    perform public.append_account_movement(new.user_id, new.account_id, 'trade_settlement', new.net_pnl,
      new.id, new.trade_date, null, new.id, new.revision);
    return new;
  end if;
  if not exists (select 1 from public.trade_settlements where user_id = new.user_id and trade_id = new.id) then
    return new;
  end if;

  if old.deleted_at is null and new.deleted_at is not null then
    perform public.append_account_movement(old.user_id, old.account_id, 'trade_delete', -old.net_pnl,
      new.id, null, null, new.id, new.revision);
  elsif old.deleted_at is not null and new.deleted_at is null then
    perform public.append_account_movement(new.user_id, new.account_id, 'trade_restore', new.net_pnl,
      new.id, null, null, new.id, new.revision);
  elsif new.deleted_at is null and old.account_id <> new.account_id then
    -- Lock in UUID order and use NO KEY UPDATE to remain compatible with FK key-share locks.
    perform id from public.trading_accounts where user_id = new.user_id and id in (old.account_id, new.account_id)
      order by id for no key update;
    perform public.append_account_movement(old.user_id, old.account_id, 'trade_move_out', -old.net_pnl,
      new.id, null, null, new.id, new.revision);
    perform public.append_account_movement(new.user_id, new.account_id, 'trade_move_in', new.net_pnl,
      new.id, null, null, new.id, new.revision);
  elsif new.deleted_at is null and new.net_pnl <> old.net_pnl then
    perform public.append_account_movement(new.user_id, new.account_id, 'trade_correction', new.net_pnl - old.net_pnl,
      new.id, null, null, new.id, new.revision);
  end if;
  return new;
end;
$$;
create trigger trades_post_settlement after insert or update of account_id, net_pnl, deleted_at on public.trades
  for each row execute function public.post_trade_settlement();

create function public.settle_legacy_trade(p_id uuid, p_expected integer, p_request uuid, p_confirmed boolean)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  current_trade public.trades;
  activation public.trade_settlements;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  if p_confirmed is distinct from true or p_request is null or p_expected is null then raise invalid_parameter_value; end if;
  select * into current_trade from public.trades where user_id = owner_id and id = p_id for update;
  if not found then raise insufficient_privilege; end if;
  select * into activation from public.trade_settlements where user_id = owner_id and trade_id = p_id;
  if found then
    if activation.mode = 'legacy' and activation.request_id = p_request and activation.activated_revision = p_expected then
      return p_id;
    end if;
    raise exception using errcode = 'TL005', message = 'Trade is already enrolled for settlement';
  end if;
  if current_trade.revision <> p_expected or current_trade.deleted_at is not null then
    raise exception using errcode = 'TL004', message = 'Trade is no longer active at this revision';
  end if;

  insert into public.trade_settlements (user_id, trade_id, activated_revision, mode, request_id)
    values (owner_id, p_id, p_expected, 'legacy', p_request);
  perform public.append_account_movement(owner_id, current_trade.account_id, 'legacy_settlement',
    current_trade.net_pnl, p_request, current_trade.trade_date, 'Confirmed as not previously included in the balance', p_id, p_expected);
  return p_id;
end;
$$;

create or replace function public.trade_detail(p_id uuid)
returns jsonb language sql stable set search_path = ''
as $$
  select (to_jsonb(t) - 'request_digest' - 'user_id') || jsonb_build_object(
    'account', a.name, 'strategy', v.name, 'account_current_balance', a.current_balance::text,
    'settlement_enabled', exists (select 1 from public.trade_settlements st where (st.user_id, st.trade_id) = (t.user_id, t.id)), 'entry_price', t.entry_price::text, 'stop_price', t.stop_price::text,
    'balance_before', t.balance_before::text, 'risk_pct', t.risk_pct::text, 'risk_amount', t.risk_amount::text,
    'planned_rr', t.planned_rr::text, 'gross_r', t.gross_r::text, 'gross_pnl', t.gross_pnl::text,
    'fees', t.fees::text, 'commissions', t.commissions::text, 'net_pnl', t.net_pnl::text, 'net_r', t.net_r::text,
    'return_pct', t.return_pct::text, 'balance_after', t.balance_after::text,
    'rules', coalesce((select jsonb_agg(jsonb_build_object('id', r.rule_id, 'name', r.name,
      'description', r.description) order by r.position)
      from public.trade_selected_rules sr join public.strategy_version_rules r on
        (r.user_id, r.strategy_id, r.version, r.rule_id) = (sr.user_id, sr.strategy_id, sr.strategy_version, sr.rule_id)
      where (sr.user_id, sr.trade_id) = (t.user_id, t.id)), '[]'::jsonb),
    'exits', (select jsonb_agg(jsonb_build_object('position', e.position, 'allocation_pct', e.allocation_pct::text,
      'planned_rr', e.planned_rr::text, 'outcome', e.outcome, 'realized_r', e.realized_r::text,
      'take_profit_price', e.take_profit_price::text) order by e.position)
      from public.trade_exits e where (e.user_id, e.trade_id) = (t.user_id, t.id))
  )
  from public.trades t join public.trading_accounts a on (a.user_id, a.id) = (t.user_id, t.account_id)
  join public.strategy_versions v
    on (v.user_id, v.strategy_id, v.version) = (t.user_id, t.strategy_id, t.strategy_version)
  where t.id = p_id;
$$;


create function public.account_ledger_summary(p_account uuid default null)
returns setof jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', a.id, 'name', a.name, 'account_type', a.account_type, 'currency', a.currency,
    'initial_balance', a.initial_balance::text, 'current_balance', a.current_balance::text,
    'default_risk_pct', a.default_risk_pct::text,
    'deposits', coalesce(m.deposits, 0)::text, 'withdrawals', coalesce(-m.withdrawals, 0)::text,
    'trading', coalesce(m.trading, 0)::text, 'migration', coalesce(m.migration, 0)::text,
    'adjustments', coalesce(m.adjustments, 0)::text, 'ledger_balance', coalesce(m.amount, 0)::text,
    'reconciled', m.count_rows > 0 and m.amount = a.current_balance and m.continuous)
  from public.trading_accounts a
  cross join lateral (
    select count(*) as count_rows, sum(amount) as amount,
      sum(amount) filter (where movement_type = 'deposit') as deposits,
      sum(amount) filter (where movement_type = 'withdrawal') as withdrawals,
      sum(amount) filter (where trade_id is not null) as trading,
      sum(amount) filter (where movement_type = 'migration_adjustment') as migration,
      sum(amount) filter (where movement_type = 'adjustment') as adjustments,
      bool_and(sequence = row_position and balance_before = prior_balance and
        (sequence <> 1 or (movement_type = 'opening' and amount = a.initial_balance))) as continuous
    from (
      select l.*, row_number() over (order by sequence) as row_position,
        lag(balance_after, 1, 0::numeric) over (order by sequence) as prior_balance
      from public.account_ledger l where (l.user_id, l.account_id) = (a.user_id, a.id)
    ) chain
  ) m
  where p_account is null or a.id = p_account
  order by a.created_at desc, a.id;
$$;

create function public.account_ledger_history(p_account uuid, p_type text, p_from date, p_to date, p_offset integer)
returns setof jsonb language sql stable set search_path = ''
as $$
  select jsonb_build_object('id', l.id, 'sequence', l.sequence::text, 'movement_type', l.movement_type,
    'amount', l.amount::text, 'balance_before', l.balance_before::text, 'balance_after', l.balance_after::text,
    'recorded_at', l.recorded_at, 'effective_date', l.effective_date, 'reason', l.reason,
    'trade_id', l.trade_id, 'trade_revision', l.trade_revision)
  from public.account_ledger l where l.account_id = p_account and l.user_id = (select auth.uid())
    and (p_type is null or l.movement_type = p_type)
    and (p_from is null or coalesce(l.effective_date, (l.recorded_at at time zone 'UTC')::date) >= p_from)
    and (p_to is null or coalesce(l.effective_date, (l.recorded_at at time zone 'UTC')::date) <= p_to)
  order by l.sequence desc limit 31 offset greatest(0, p_offset);
$$;

revoke all on function public.initialize_account_ledger(), public.post_trade_settlement(),
  public.append_account_movement(uuid, uuid, text, numeric, uuid, date, text, uuid, integer),
  public.create_ledger_account(uuid, text, text, text, text),
  public.record_account_movement(uuid, uuid, text, text, date, text, boolean),
  public.settle_legacy_trade(uuid, integer, uuid, boolean), public.account_ledger_summary(uuid),
  public.account_ledger_history(uuid, text, date, date, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.create_ledger_account(uuid, text, text, text, text),
  public.record_account_movement(uuid, uuid, text, text, date, text, boolean),
  public.settle_legacy_trade(uuid, integer, uuid, boolean), public.account_ledger_summary(uuid),
  public.account_ledger_history(uuid, text, date, date, integer) to authenticated;

commit;
