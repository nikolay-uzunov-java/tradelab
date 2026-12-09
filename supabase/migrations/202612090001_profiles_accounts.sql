begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create function public.create_tradelab_profile()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end;
$$;

revoke all on function public.create_tradelab_profile() from public, anon, authenticated, service_role;
create trigger create_tradelab_profile after insert on auth.users
for each row execute function public.create_tradelab_profile();

insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;

create table public.trading_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  name text not null check (char_length(name) <= 80 and translate(regexp_replace(name, '[[:space:]]', '', 'g'), U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF', '') <> ''),
  account_type text not null check (account_type in ('personal', 'demo', 'backtesting', 'prop_firm')),
  currency text not null default 'USD' check (currency = 'USD'),
  initial_balance numeric(18,2) not null check (initial_balance between 0 and 9999999999999999.99),
  current_balance numeric(18,2) not null check (current_balance between -9999999999999999.99 and 9999999999999999.99),
  default_risk_pct numeric(15,12) not null check (default_risk_pct between 0 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, id)
);

alter table public.profiles enable row level security;
alter table public.trading_accounts enable row level security;

revoke all on public.profiles, public.trading_accounts from public, anon, authenticated, service_role;
grant select on public.profiles, public.trading_accounts to authenticated;
grant insert (name, account_type, initial_balance, current_balance, default_risk_pct)
  on public.trading_accounts to authenticated;
grant update (name, account_type, initial_balance, current_balance, default_risk_pct)
  on public.trading_accounts to authenticated;

create policy profiles_read_own on public.profiles for select to authenticated
  using ((select auth.uid()) = id);
create policy accounts_read_own on public.trading_accounts for select to authenticated
  using ((select auth.uid()) = user_id);
create policy accounts_insert_own on public.trading_accounts for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy accounts_update_own on public.trading_accounts for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Return numeric values as text to avoid JSON number precision loss in JavaScript.
create view public.trading_account_details with (security_invoker = true) as
select id, name, account_type, currency, initial_balance::text, current_balance::text,
  default_risk_pct::text, created_at
from public.trading_accounts;

revoke all on public.trading_account_details from public, anon, authenticated, service_role;
grant select on public.trading_account_details to authenticated;

commit;
