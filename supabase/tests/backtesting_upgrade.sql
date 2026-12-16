-- Check preserved trades, revisions, template and ledger after upgrading populated history.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  legacy constant uuid := '00000000-0000-4000-8000-000000000104';
  preset constant uuid := '00000000-0000-4000-8000-000000000105';
  snapshot jsonb := public.trade_detail(legacy);
begin
  if snapshot->>'risk_amount' is distinct from '50.0000000000000000'
    or snapshot->>'fixed_risk_amount' is not null
    or snapshot->>'net_pnl' is distinct from '150.00'
    or snapshot->>'net_r' is distinct from '3.000000000000'
    or (select r.snapshot->>'risk_amount' from public.trade_revisions r where trade_id = legacy and revision = 1)
      is distinct from '50.0000000000000000'
    or public.load_trade_template(preset) #>> '{template,risk_pct}' is distinct from '5.000000000000'
    or public.analytics_account_snapshot(account)->>'current_balance' is distinct from '1550.75'
    or exists (select 1 from public.backtesting_projects)
    or exists (select 1 from public.backtesting_workspaces(array[account]))
  then raise exception 'Backtesting upgrade changed populated history or adopted a personal account'; end if;
end;
$$;
rollback;
