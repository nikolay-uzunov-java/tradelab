-- Disposable database only. All fixtures roll back.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000071'), ('00000000-0000-4000-8000-000000000072');
insert into public.trading_accounts (id, user_id, name, account_type, initial_balance, current_balance, default_risk_pct) values
  ('00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000071', 'Original account', 'personal', 1000, 1000, 5),
  ('00000000-0000-4000-8000-000000000082', '00000000-0000-4000-8000-000000000071', 'New account', 'backtesting', 5000, 5000, 2),
  ('00000000-0000-4000-8000-000000000083', '00000000-0000-4000-8000-000000000072', 'Other account', 'personal', 1000, 1000, 5);

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000071', true);

do $$
declare
  trade constant uuid := '00000000-0000-4000-8000-000000000091';
  strategy constant uuid := '00000000-0000-4000-8000-000000000092';
  next_strategy constant uuid := '00000000-0000-4000-8000-000000000093';
  edit_request uuid := gen_random_uuid();
  delete_request uuid := gen_random_uuid();
  restore_request uuid := gen_random_uuid();
  original jsonb;
  changed jsonb;
  current_snapshot jsonb;
  rule_id uuid;
  number integer;
begin
  perform public.save_strategy(strategy, 0, 'First strategy', null, '[{"name":"Old rule"}]');
  perform public.save_strategy(next_strategy, 0, 'Second strategy', null, '[{"name":"New rule"}]');
  perform public.save_strategy(next_strategy, 1, 'Revised strategy', null, '[{"name":"Revised rule"}]');
  rule_id := (public.strategy_detail(next_strategy, 2, 0) #>> '{rules,0,id}')::uuid;
  original := '{
    "account_id":"00000000-0000-4000-8000-000000000081","instrument":"ETH/USD","trade_date":"2026-12-10",
    "direction":"long","session_name":"London","outcome_label":"Win","higher_timeframe":"4h","lower_timeframe":"3m",
    "duration_days":0,"duration_hours":0,"duration_minutes":0,"balance_before":"1000","risk_pct":"5",
    "fees":"0","commissions":"0","rule_ids":[],"strategy_version":1,
    "exits":[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]
  }'::jsonb || jsonb_build_object('strategy_id', strategy);
  perform public.record_trade(trade, original);
  perform public.record_trade(trade, original);
  if (select count(*) from public.trade_revisions) <> 1
    or (select snapshot->>'net_pnl' from public.trade_revisions where trade_id = trade and revision = 1) <> '150.00' then
    raise exception 'Initial revision incorrect';
  end if;
  number := public.edit_trade(trade, 1, original || '{"instrument":" ETH/USD ","balance_before":"1000.000"}', gen_random_uuid());
  if number <> 1 or (select count(*) from public.trade_revisions) <> 1 then raise exception 'No-op created a revision'; end if;

  changed := original || '{
    "account_id":"00000000-0000-4000-8000-000000000082","instrument":"BTC-PERP","trade_date":"2026-12-31",
    "direction":"short","session_name":"Asia","outcome_label":"Loss","higher_timeframe":"1D","lower_timeframe":"7m",
    "duration_days":1,"duration_hours":1,"duration_minutes":20,
    "entry_at":"2026-12-30T06:00:00Z","exit_at":"2026-12-31T07:20:00Z",
    "entry_price":"0.000000000001","stop_price":"0.000000000002","notes":"Unique search note",
    "fees":"2","commissions":"1.25","strategy_version":2,
    "exits":[{"allocation_pct":"50","planned_rr":"2.5","outcome":"tp","take_profit_price":"0.000000000003"},
      {"allocation_pct":"50","planned_rr":"5","outcome":"tp","actual_r":"5.5","take_profit_price":"0.000000000004"}]
  }'::jsonb || jsonb_build_object('strategy_id', next_strategy, 'rule_ids', jsonb_build_array(rule_id));

  begin
    perform public.edit_trade(trade, 1, changed || '{"rule_ids":["00000000-0000-4000-8000-000000000095"]}', gen_random_uuid());
    raise exception 'Foreign rule accepted';
  exception when foreign_key_violation then null; end;
  begin
    perform public.edit_trade(trade, 1, changed || '{"account_id":"00000000-0000-4000-8000-000000000083"}', gen_random_uuid());
    raise exception 'Foreign account accepted';
  exception when insufficient_privilege then null; end;
  if public.trade_detail(trade)->>'revision' <> '1' or (select count(*) from public.trade_revisions) <> 1 then
    raise exception 'Partial edit persisted';
  end if;

  if public.edit_trade(trade, 1, changed, edit_request) <> 2
    or public.edit_trade(trade, 1, changed, edit_request) <> 2 then raise exception 'Edit retry failed'; end if;
  current_snapshot := public.trade_detail(trade);
  if current_snapshot->>'net_pnl' is distinct from '196.75'
    or current_snapshot->>'balance_before' is distinct from '1000.00' or current_snapshot->>'risk_pct' is distinct from '5.000000000000'
    or current_snapshot->>'account' is distinct from 'New account' or current_snapshot->>'strategy' is distinct from 'Revised strategy'
    or current_snapshot #>> '{rules,0,name}' is distinct from 'Revised rule'
    or current_snapshot #>> '{exits,1,realized_r}' is distinct from '5.500000000000'
    or current_snapshot #>> '{exits,1,take_profit_price}' is distinct from '0.000000000004'
    or current_snapshot->>'entry_price' is distinct from '0.000000000001'
    or current_snapshot->>'duration_minutes' is distinct from '20' then
    raise exception 'Edited inputs or derived values are wrong';
  end if;

  begin
    perform public.edit_trade(trade, 1, changed || '{"instrument":"Conflict"}', gen_random_uuid());
    raise exception 'Stale edit accepted';
  exception when sqlstate 'TL004' then null; end;
  begin
    perform public.set_trade_deleted(trade, 1, true, gen_random_uuid());
    raise exception 'Stale delete accepted';
  exception when sqlstate 'TL004' then null; end;

  if (select count(*) from public.search_trades('{
    "q":"unique search","account":"00000000-0000-4000-8000-000000000082","strategy":"00000000-0000-4000-8000-000000000093",
    "version":"2","instrument":"btc","direction":"short","result":"win","session":"asia","htf":"1d","ltf":"7M",
    "rrMin":"3.75","rrMax":"3.75","pnlMin":"196.75","pnlMax":"196.75","from":"2026-12-31","to":"2026-12-31"
  }', 'duration', false, 0)) <> 1 then raise exception 'Combined filters failed'; end if;
  if exists (select 1 from public.search_trades('{"to":"2026-12-30"}', 'date', true, 0))
    or exists (select 1 from public.search_trades('{"result":"loss"}', 'pnl', true, 0)) then
    raise exception 'Date boundary or computed result failed';
  end if;

  if public.set_trade_deleted(trade, 2, true, delete_request) <> 3 or
    public.set_trade_deleted(trade, 2, true, delete_request) <> 3 then raise exception 'Delete retry failed'; end if;
  if exists (select 1 from public.list_trades(0))
    or (select count(*) from public.search_trades('{"state":"deleted"}', 'date', true, 0)) <> 1 then
    raise exception 'Soft-deleted visibility is wrong';
  end if;
  begin
    perform public.edit_trade(trade, 3, changed, gen_random_uuid());
    raise exception 'Deleted trade edited';
  exception when sqlstate 'TL004' then null; end;

  if public.set_trade_deleted(trade, 3, false, restore_request) <> 4 or
    public.set_trade_deleted(trade, 3, false, restore_request) <> 4 then raise exception 'Restore retry failed'; end if;
  if (select array_agg(snapshot->>'net_pnl' order by revision) from public.trade_revisions)
    is distinct from array['150.00','196.75','196.75','196.75']
    or (select array_agg(operation order by revision) from public.trade_revisions)
      is distinct from array['created','edited','deleted','restored']
    or (select count(*) from public.list_trades(0)) <> 1
    or exists (select 1 from public.trading_accounts where initial_balance <> current_balance) then
    raise exception 'History, restoration or balance preservation failed';
  end if;

  begin
    update public.trade_revisions set snapshot = '{}';
    raise exception 'History rewritten through direct DML';
  exception when insufficient_privilege then null; end;
  begin
    delete from public.trades;
    raise exception 'Trade permanently deleted through direct DML';
  exception when insufficient_privilege then null; end;
end;
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000072', true);
do $$
begin
  if exists (select 1 from public.trade_revisions) or exists (select 1 from public.search_trades('{}', 'date', true, 0)) then
    raise exception 'Cross-user history or search read';
  end if;
  begin
    perform public.set_trade_deleted('00000000-0000-4000-8000-000000000091', 4, true, gen_random_uuid());
    raise exception 'Cross-user status update accepted';
  exception when insufficient_privilege then null; end;
end;
$$;
rollback;
