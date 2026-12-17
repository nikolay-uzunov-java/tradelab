-- Independent monthly acceptance fixture, run only on the disposable stack.
begin;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000360');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000360', true);
do $$
declare
  account uuid := gen_random_uuid();
  strategy uuid := gen_random_uuid();
  input jsonb;
  rec record;
  report jsonb;
  totals record;
begin
  perform public.create_ledger_account(account,'Calendar','personal','1000','5');
  perform public.save_strategy(strategy, 0, 'Calendar', null, '[]');
  for rec in select * from (values
    ('01','tp','3'), ('01','sl','3'), ('01','tp','3'), ('01','partial','2.5'),
    ('02','sl','3'), ('02','sl','3'), ('03','be','3'), ('05','tp','4'),
    ('07','sl','3'), ('07','tp','2')
  ) as fixture(day, result, rr) loop
    input := jsonb_build_object('account_id',account,'strategy_id',strategy,'strategy_version',1,
      'instrument','TEST/USD','direction','long','trade_date','2026-12-' || rec.day,'session_name','London',
      'outcome_label','Recorded','higher_timeframe','4h','lower_timeframe','5m','duration_days',0,
      'duration_hours',0,'duration_minutes',5,'balance_before','1000','fixed_risk_amount','50',
      'fees','0','commissions','0','rule_ids','[]'::jsonb,
      'exits',jsonb_build_array(jsonb_build_object('allocation_pct','100','planned_rr',rec.rr,'outcome',rec.result)));
    if rec.result = 'partial' then
      input := input || '{"fees":"2","commissions":"1","exits":[
        {"allocation_pct":"50","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"50","planned_rr":"4","outcome":"be"}]}';
    end if;
    perform public.record_trade(gen_random_uuid(),input);
  end loop;
  report := public.calendar_journal_snapshot(account,null,'{"date_from":"2026-12-01","date_to":"2026-12-31"}','2026-12-01');
  with positions as (
    select * from jsonb_to_recordset(report->'trades') as t(trade_date date, net_pnl numeric, fees numeric, commissions numeric)
  ), days as (
    select trade_date, sum(net_pnl) as pnl from positions group by trade_date
  )
  select (select array_agg(pnl order by trade_date) from days) as daily,
    sum(net_pnl) filter (where trade_date <= '2026-12-06') as first_week,
    count(*) as n, count(*) filter (where net_pnl > 0) as wins, count(*) filter (where net_pnl < 0) as losses,
    sum(net_pnl) as net, sum(fees+commissions) as costs, sum(net_pnl) filter (where net_pnl > 0) as gains,
    sum(net_pnl) filter (where net_pnl < 0) as negative
  into totals from positions;
  if totals.daily is distinct from array[309.50,-100,0,200,50] or totals.first_week is distinct from 409.50
    or row(totals.n,totals.wins,totals.losses,totals.net,totals.costs,totals.gains,totals.negative)
      is distinct from row(10::bigint,5::bigint,4::bigint,459.50,3::numeric,659.50,-200::numeric)
    or public.analytics_account_snapshot(account)->>'current_balance' is distinct from '1459.50'
  then raise exception 'Unexpected calendar, target costs or ledger balance'; end if;
end;
$$;
rollback;
