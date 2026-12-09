-- Run against an isolated development database after applying the migration.
begin;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);

insert into public.trading_accounts
  (name, account_type, initial_balance, current_balance, default_risk_pct)
values ('Isolation test', 'personal', 100199.94995, 9999999999999999.99, 0.123456789012);

do $$
begin
  if has_function_privilege(current_user, 'public.create_tradelab_profile()', 'EXECUTE') then
    raise exception 'Profile trigger function is executable by the client';
  end if;
  if (select count(*) from public.profiles) <> 1 then
    raise exception 'Profile provisioning or isolation failed';
  end if;
  if not exists (
    select 1 from public.trading_account_details
    where initial_balance = '100199.95' and current_balance = '9999999999999999.99'
      and default_risk_pct = '0.123456789012'
  ) then
    raise exception 'Numeric rounding or exact decoding failed';
  end if;
  begin
    update public.trading_accounts set name = U&'\00A0\2003' where name = 'Isolation test';
    raise exception 'Whitespace-only name was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.trading_accounts (user_id, name, account_type, initial_balance, current_balance, default_risk_pct)
    values ('00000000-0000-4000-8000-000000000002', 'Unauthorized', 'personal', 0, 0, 0);
    raise exception 'Cross-user insert was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.trading_accounts where name = 'Isolation test';
    raise exception 'Client deletion was allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.trading_accounts set user_id = '00000000-0000-4000-8000-000000000002';
    raise exception 'Owner modification was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);

do $$
begin
  if exists (select 1 from public.trading_account_details) then
    raise exception 'Cross-user read was allowed';
  end if;
  update public.trading_accounts set name = 'Unauthorized';
  if found then
    raise exception 'Cross-user update was allowed';
  end if;
end;
$$;

reset role;
set local role anon;

do $$
begin
  begin
    perform 1 from public.trading_account_details;
    raise exception 'Anonymous read was allowed';
  exception when insufficient_privilege then null;
  end;
end;
$$;

rollback;
