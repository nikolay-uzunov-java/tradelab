-- Runner-only fixture. The disposable Auth signup creates the owner before this transaction.
begin;
update auth.users set email_confirmed_at = clock_timestamp()
where email = 'dashboard-legacy@example.test' returning id as owner_id \gset
select set_config('request.jwt.claim.sub', :'owner_id', true);

alter table public.trades disable trigger trades_post_settlement;
set local role authenticated;
select public.create_ledger_account('00000000-0000-4000-8000-000000000250', 'Historical USD', 'demo', '1000', '5');
select public.save_strategy('00000000-0000-4000-8000-000000000251', 0, 'Legacy strategy', null, '[]');
select public.record_trade('00000000-0000-4000-8000-000000000252',
  '{"account_id":"00000000-0000-4000-8000-000000000250","strategy_id":"00000000-0000-4000-8000-000000000251",
    "strategy_version":1,"instrument":"Legacy position","trade_date":"2025-01-03","direction":"long","session_name":"London",
    "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m","duration_days":0,"duration_hours":0,
    "duration_minutes":0,"balance_before":"1000","risk_pct":"5","fees":"0","commissions":"0","rule_ids":[],
    "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]}');
reset role;
set constraints all immediate;
alter table public.trades enable trigger trades_post_settlement;
set constraints all deferred;
set local role authenticated;
select public.record_trade('00000000-0000-4000-8000-000000000253',
  '{"account_id":"00000000-0000-4000-8000-000000000250","strategy_id":"00000000-0000-4000-8000-000000000251",
    "strategy_version":1,"instrument":"Posted position","trade_date":"2025-01-04","direction":"long","session_name":"London",
    "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m","duration_days":0,"duration_hours":0,
    "duration_minutes":0,"balance_before":"1000","risk_pct":"5","fees":"0","commissions":"0","rule_ids":[],
    "exits":[{"allocation_pct":"100","planned_rr":"1","outcome":"tp"}]}');
commit;