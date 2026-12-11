-- Populated upgrade fixture from the same disposable database as ledger_upgrade.sql.
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', false);
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  strategy constant uuid := '00000000-0000-4000-8000-000000000103';
  legacy constant uuid := '00000000-0000-4000-8000-000000000104';
  preset constant uuid := '00000000-0000-4000-8000-000000000105';
  rule uuid := (public.journal_strategy(strategy, 1) #>> '{rules,0,id}')::uuid;
begin
  perform public.settle_legacy_trade(legacy, 1, gen_random_uuid(), true);
  perform public.mutate_trade_template(preset, 0, gen_random_uuid(), jsonb_build_object(
    'account_id', account, 'strategy_id', strategy, 'strategy_version', 1, 'rule_ids', jsonb_build_array(rule),
    'name', 'Historical preset', 'description', 'Kept through the retry migration', 'instrument', 'ETH/USD',
    'direction', 'long', 'session_name', 'London', 'higher_timeframe', '4h', 'lower_timeframe', '3m',
    'risk_pct', '5', 'targets', '[{"allocation_pct":"100","planned_rr":"3"}]'::jsonb));
  perform public.save_strategy(strategy, 1, 'New strategy version', null, '[{"name":"Replacement rule"}]');
  perform public.set_strategy_archived(strategy, true);
end;
$$;
reset role;

-- APPLY RECORD RETRY AND JOURNAL PAGE MIGRATIONS --

set role authenticated;
do $$
declare
  account constant uuid := '00000000-0000-4000-8000-000000000102';
  strategy constant uuid := '00000000-0000-4000-8000-000000000103';
  legacy constant uuid := '00000000-0000-4000-8000-000000000104';
  preset constant uuid := '00000000-0000-4000-8000-000000000105';
  new_trade constant uuid := '00000000-0000-4000-8000-000000000106';
  loaded jsonb := public.load_trade_template(preset);
  trade_input jsonb;
begin
  if loaded #>> '{account,current_balance}' is distinct from '1400.75'
    or loaded #>> '{template,archived}' is distinct from 'true'
    or loaded #>> '{template,current_version}' is distinct from '2'
    or loaded #>> '{template,strategy_version}' is distinct from '1'
    or loaded #>> '{strategy,rules,0,name}' is distinct from 'Original rule'
    or loaded #>> '{template,rule_ids,0}' is distinct from loaded #>> '{strategy,rules,0,id}'
    or loaded #>> '{template,targets,0,planned_rr}' is distinct from '3.000000000000'
    or public.trade_detail(legacy)->>'settlement_enabled' is distinct from 'true'
    or (select snapshot #>> '{rules,0,name}' from public.trade_revisions where trade_id = legacy and revision = 1)
      is distinct from 'Original rule'
    or (select sum(amount) from public.account_ledger where account_id = account) <> 1400.75
    or (select count(*) from public.account_ledger where account_id = account) <> 3 then
    raise exception 'Upgrade lost legacy posting, historical definitions or preset';
  end if;
  trade_input := jsonb_build_object('account_id', account, 'strategy_id', strategy,
    'strategy_version', 1, 'rule_ids', loaded #> '{template,rule_ids}')
    || '{"instrument":"ETH/USD","trade_date":"2026-12-11","direction":"long","session_name":"London",
         "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m",
         "duration_days":0,"duration_hours":0,"duration_minutes":0,"balance_before":"1000",
         "risk_pct":"5","fees":"0","commissions":"0",
         "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]}'::jsonb;
  if public.record_trade(new_trade, trade_input) <> new_trade then raise exception 'New RPC record failed'; end if;
  if public.record_trade(new_trade, trade_input) <> new_trade then raise exception 'New RPC retry failed'; end if;
  begin
    perform public.record_trade(new_trade, trade_input || '{"instrument":"Different"}');
    raise exception 'Different replay input was accepted';
  exception when sqlstate 'TL003' then null;
  end;
  if (select count(*) from public.trade_revisions where trade_id = new_trade) <> 1
    or (select count(*) from public.trade_exits where trade_id = new_trade) <> 1
    or (select count(*) from public.trade_selected_rules where trade_id = new_trade) <> 1
    or (select count(*) from public.account_ledger where trade_id = new_trade) <> 1
    or (select current_balance from public.trading_accounts where id = account) <> 1550.75
    or (select count(*) from public.search_trades('{}', 'date', true, 0)) <> 2
    then raise exception 'Upgrade recording, replay, ledger or journal page lost integrity'; end if;
end;
$$;
reset role;