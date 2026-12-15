-- Disposable local Supabase only; historical fixture emulates importing a pre-ledger trade.
begin;
insert into auth.users (id) values
 ('00000000-0000-4000-8000-000000000240'), ('00000000-0000-4000-8000-000000000241');
alter table public.trades disable trigger trades_post_settlement;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000240', true);
select public.create_ledger_account('00000000-0000-4000-8000-000000000242', 'Analytics', 'demo', '1000', '5');
select public.save_strategy('00000000-0000-4000-8000-000000000243', 0, 'Historical', null, '[]');
select public.record_trade('00000000-0000-4000-8000-000000000244',
  '{"account_id":"00000000-0000-4000-8000-000000000242","strategy_id":"00000000-0000-4000-8000-000000000243",
    "strategy_version":1,"instrument":"ETH/USD","trade_date":"2025-01-03","direction":"long","session_name":"London",
    "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m","duration_days":0,"duration_hours":0,
    "duration_minutes":0,"balance_before":"1000","risk_pct":"5","fees":"0","commissions":"0","rule_ids":[],
    "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]}');
reset role;
set constraints all immediate;
alter table public.trades enable trigger trades_post_settlement;
set local role authenticated;
select public.record_account_movement('00000000-0000-4000-8000-000000000242', gen_random_uuid(), 'deposit', '250', '2020-01-01');
select public.record_account_movement('00000000-0000-4000-8000-000000000242', gen_random_uuid(), 'withdrawal', '50');
reset role;
update public.account_ledger set recorded_at = case sequence
  when 1 then '2025-01-01T23:59:59Z'::timestamptz
  when 2 then '2025-01-02T00:00:00Z'::timestamptz
  else '2025-01-03T00:00:00Z'::timestamptz end
where account_id = '00000000-0000-4000-8000-000000000242';

set local role authenticated;
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000242';
  trade constant uuid := '00000000-0000-4000-8000-000000000244';
  result jsonb;
begin
  result := public.analytics_journal_snapshot(account, null, '{"date_from":"2025-01-03","date_to":"2025-01-03",
    "settlement":"legacy_unsettled","instrument":" eth/usd ","session":"LONDON","direction":"long","htf":"4h","ltf":"3m"}');
  if result #>> '{trades,0,net_pnl}' is distinct from '150.00'
    or result #> '{trades,0,targets,0}' is distinct from
      '{"position":1,"outcome":"tp","allocation_pct":"100.000000000000","planned_rr":"3.000000000000","realized_r":"3.000000000000"}'::jsonb
    or result #>> '{trades,0,settled}' is distinct from 'false'
    or result #>> '{account_types,0}' is distinct from 'demo'
    or jsonb_array_length(public.analytics_journal_snapshot(account, null, '{"settlement":"settled"}')->'trades') <> 0
    or jsonb_array_length(public.analytics_journal_snapshot(account, null, '{}')->'trades') <> 1
    or jsonb_array_length(public.analytics_journal_snapshot(null, array['personal'])->'trades') <> 0
  then raise exception 'Journal settlement, dates, types or normalized filters are incorrect'; end if;

  result := public.analytics_account_snapshot(account, '2025-01-02', '2025-01-02');
  if result #>> '{opening,balance_after}' is distinct from '1000.00'
    or jsonb_array_length(result->'movements') <> 1
    or result #>> '{movements,0,sequence}' is distinct from '2'
    or result #>> '{movements,0,balance_after}' is distinct from '1250.00'
    or result #>> '{movements,0,effective_date}' is distinct from '2020-01-01'
    or result->>'current_balance' is not null
  then raise exception 'Ledger window used incorrect opening data, ordering or period boundaries'; end if;

  result := public.analytics_account_snapshot(account, '2025-01-04', '2025-01-04');
  if result #>> '{opening,balance_after}' is distinct from '1200.00'
    or jsonb_array_length(result->'movements') <> 0
  then raise exception 'Empty period lost its actual starting balance'; end if;

  perform public.settle_legacy_trade(trade, 1, gen_random_uuid(), true);
  if jsonb_array_length(public.analytics_journal_snapshot(account, null, '{"settlement":"settled"}')->'trades') <> 1
    or public.analytics_account_snapshot(account)->>'current_balance' is distinct from '1350.00'
  then raise exception 'Approved legacy settlement did not reach both analytics scopes'; end if;

  begin
    perform public.analytics_journal_snapshot();
    raise exception 'Unscoped aggregation was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.analytics_journal_snapshot(account, null, '{"strategy_version":1}');
    raise exception 'Version filter was accepted without a strategy';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000241', true);
  if public.analytics_account_snapshot(account) is not null
    or public.analytics_journal_snapshot(account)->'trades' <> '[]'
    or public.analytics_journal_snapshot(account)->'versions' <> '[]'
    or public.analytics_journal_snapshot(account)->'account_types' <> '[]'
  then raise exception 'Snapshot exposed another owner through aggregates'; end if;
end;
$$;
rollback;
