-- Analytics migration on the populated upgrade fixture from template_upgrade.sql.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', true);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  journal jsonb := public.analytics_journal_snapshot(account);
  ledger jsonb := public.analytics_account_snapshot(account);
begin
  if jsonb_array_length(journal->'trades') <> 2
    or journal #>> '{versions,0,rules,0,name}' is distinct from 'Original rule'
    or journal #>> '{versions,0,version}' is distinct from '1'
    or journal #>> '{trades,1,net_pnl}' is distinct from '150.00'
    or ledger->>'current_balance' is distinct from '1550.75'
    or jsonb_array_length(ledger->'movements') <> 4
    or ledger #>> '{movements,1,movement_type}' is distinct from 'migration_adjustment'
    or ledger #>> '{movements,1,amount}' is distinct from '250.75'
    or ledger #>> '{movements,2,movement_type}' is distinct from 'legacy_settlement'
  then raise exception 'Analytics migration did not preserve the populated upgrade fixture'; end if;
end;
$$;
rollback;