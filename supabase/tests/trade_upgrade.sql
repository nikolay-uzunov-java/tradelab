-- The runner connects to an additional database in its verified test container.
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated;

-- APPLY BASE MIGRATIONS --

insert into auth.users values ('00000000-0000-4000-8000-000000000101');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', false);
insert into public.trading_accounts (id, name, account_type, initial_balance, current_balance, default_risk_pct)
values ('00000000-0000-4000-8000-000000000102', 'Legacy account', 'personal', 1000, 1000, 5);
select public.save_strategy('00000000-0000-4000-8000-000000000103', 0, 'Legacy strategy', null, '[{"name":"Original rule"}]');
select public.record_trade('00000000-0000-4000-8000-000000000104', '{
  "account_id":"00000000-0000-4000-8000-000000000102","strategy_id":"00000000-0000-4000-8000-000000000103",
  "strategy_version":1,"instrument":"ETH/USD","trade_date":"2026-12-10","direction":"long","session_name":"London",
  "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m","duration_days":0,"duration_hours":0,"duration_minutes":0,
  "balance_before":"1000","risk_pct":"5","fees":"0","commissions":"0", "rule_ids":[],
  "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]
}'::jsonb || jsonb_build_object('rule_ids', jsonb_build_array(
  public.strategy_detail('00000000-0000-4000-8000-000000000103', 1, 0) #>> '{rules,0,id}')));
update public.trades set created_at = '2026-12-10T09:00:00Z' where id = '00000000-0000-4000-8000-000000000104';

-- APPLY TRADE MANAGEMENT MIGRATION --

set role authenticated;
do $$
begin
  if not exists (
    select 1 from public.trade_revisions
    where trade_id = '00000000-0000-4000-8000-000000000104' and revision = 1 and operation = 'created'
      and recorded_at = '2026-12-10T09:00:00Z'::timestamptz and snapshot->>'net_pnl' = '150.00'
      and snapshot #>> '{rules,0,name}' = 'Original rule'
      and snapshot #>> '{exits,0,outcome}' = 'tp'
  ) or (select count(*) from public.trades) <> 1
    or (select count(*) from public.trade_revisions) <> 1
    or not exists (select 1 from public.trades where revision = 1 and updated_at = created_at and deleted_at is null)
  then raise exception 'Legacy trade or its initial snapshot was lost or changed'; end if;
end;
$$;
