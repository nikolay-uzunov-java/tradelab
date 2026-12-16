begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false) as participant \gset
select set_config('benchmark.count', :'count', false) as dataset \gset
create temporary table samples (operation text, iteration integer, milliseconds numeric, bytes integer);
do $$
declare
  account constant uuid := benchmark.id('backtesting project');
  dataset integer := current_setting('benchmark.count')::integer;
  started timestamptz;
  elapsed numeric;
  result jsonb;
  request uuid;
  started_balance numeric;
  i integer;
begin
  select current_balance into started_balance from public.trading_accounts where id = account;
  for i in 0..15 loop
    started := clock_timestamp();
    select value into result from public.backtesting_workspaces(array[account]) as value;
    insert into samples values ('workspace', i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));

    started := clock_timestamp();
    result := public.analytics_journal_snapshot(account);
    insert into samples values ('journal_snapshot', i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));

    started := clock_timestamp();
    result := public.analytics_account_snapshot(account);
    insert into samples values ('ledger_snapshot', i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));

    started := clock_timestamp();
    select jsonb_agg(value) into result from public.search_trades(jsonb_build_object('account', account), 'date', true,
      case when dataset = 100 then 30 else 300 end) as value;
    insert into samples values ('history_page', i, 1000 * extract(epoch from clock_timestamp() - started), octet_length(result::text));

    -- Include transaction work through settlement and revision creation, then restore fixture size.
    request := benchmark.id('measure quick entry ' || dataset || '/' || i);
    begin
      started := clock_timestamp();
      if public.record_backtesting_trade(account, 1, request, benchmark.backtesting_input(i, started_balance)) <> request
      then raise exception 'Quick-entry benchmark failed'; end if;
      elapsed := 1000 * extract(epoch from clock_timestamp() - started);
      raise exception using errcode = 'PZ001', message = 'Rollback benchmark position';
    exception when sqlstate 'PZ001' then
      insert into samples values ('quick_settlement', i, elapsed, octet_length(to_jsonb(request)::text));
    end;
  end loop;
end;
$$;
select jsonb_build_object('dataset', current_setting('benchmark.count')::integer, 'operation', operation,
  'bytes', max(bytes), 'first_ms', (max(milliseconds) filter (where iteration = 0))::numeric(10,3),
  'median_ms', (percentile_cont(0.5) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'p95_ms', (percentile_cont(0.95) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3))
from samples group by operation order by operation;
rollback;
