begin;
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000910'), ('00000000-0000-4000-8000-000000000911');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000910',true);
do $$
declare
  a uuid := gen_random_uuid();
  s uuid := gen_random_uuid();
  t uuid := gen_random_uuid();
  report jsonb;
  proc regprocedure := 'public.csv_report_v1(text,uuid[],text[],jsonb)';
begin
  if has_function_privilege('anon',proc,'EXECUTE') or has_function_privilege('service_role',proc,'EXECUTE')
    or not exists(select from pg_proc where oid=proc and not prosecdef and provolatile='s'
      and 'search_path=""'=any(proconfig)) then raise exception 'CSV privilege violation'; end if;
  perform public.create_ledger_account(a,'Report','backtesting','1092.50','5');
  perform public.save_strategy(s,0,'Historical',null,'[{"name":"A"}]');
  perform public.record_trade(t,jsonb_build_object('account_id',a,'strategy_id',s) || '{
    "strategy_version":1,"instrument":"ETH/USD","trade_date":"2025-01-03","direction":"long","session_name":"London",
    "outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m","duration_days":0,"duration_hours":0,"duration_minutes":0,
    "balance_before":"1092.50","risk_pct":"5","fees":"2","commissions":"1","rule_ids":[],
    "exits":[{"allocation_pct":"50","planned_rr":"2","outcome":"tp"},{"allocation_pct":"50","planned_rr":"4","outcome":"be"}]
  }'::jsonb);
  report := public.csv_report_v1('history',array[a],null,'{"q":"ETH","sort":"pnl"}');
  if jsonb_array_length(report)<>1 or report#>>'{0,position,id}' is distinct from t::text
    or report#>>'{0,position,risk_amount}' is distinct from '54.6250000000000000'
    or report#>>'{0,position,net_pnl}' is distinct from '51.63' then raise exception 'Inexact journal'; end if;
  if public.csv_report_v1('journal',null,array['backtesting'],'{"settlement":"settled"}')<>report
    or public.csv_report_v1('history',array[a],null,'{"state":"deleted"}')<>'[]'
    or public.csv_report_v1('journal',array[a],null,'{"ltf":"3M"}')<>'[]' then raise exception 'CSV membership'; end if;
  report := public.csv_report_v1('ledger',array[a],null,'{}');
  if jsonb_array_length(report)<>2 or report#>>'{1,balance_after}' is distinct from '1144.13'
    or report#>>'{1,sequence}' is distinct from '2' then raise exception 'CSV ledger'; end if;
  if public.csv_report_v1('strategy',array[a],null,'{}')#>>'{journal,versions,0,name}' is distinct from 'Historical'
    or public.csv_report_v1('calendar',array[a],null,'{"date_from":"2025-01-01","date_to":"2025-01-31"}')#>>'{journal,trades,0,0}' is distinct from t::text
    or public.csv_report_v1('backtesting',array[a],null,'{}')#>>'{0,current_balance}' is distinct from '1144.13'
    then raise exception 'CSV summaries'; end if;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
  if public.csv_report_v1('history',null,array['backtesting'],'{}')<>'[]' then raise exception 'CSV isolation'; end if;
  begin
    perform public.csv_report_v1('ledger',array[a],null,'{}');
    raise exception 'Cross-owner account accepted';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
