-- Runner supplies count and offsets and connects only to its disposable Docker container.
create schema benchmark;
create table benchmark.fixtures (owner_index integer, owner_id uuid, account_index integer, account_id uuid, strategy_id uuid,
  primary key (owner_index, account_index));
create function benchmark.id(label text) returns uuid language sql immutable as $$ select md5(label)::uuid $$;
create function benchmark.input(trade_number integer) returns jsonb language sql stable as $$
  select jsonb_build_object('account_id', f.account_id, 'strategy_id', f.strategy_id,
    'strategy_version', case when trade_number % 5 < 3 then 1 else 2 end,
    'instrument', case when trade_number % 9 = 0 then 'BTC/USD' else 'ETH/USD' end,
    'trade_date', date '2024-01-01' + trade_number % 731, 'direction', case when trade_number % 2 = 0 then 'long' else 'short' end,
    'session_name', 'Synthetic', 'outcome_label', 'Synthetic', 'higher_timeframe', '4h', 'lower_timeframe', '5m',
    'duration_days', 0, 'duration_hours', 0, 'duration_minutes', trade_number % 60,
    'balance_before', '1000', 'risk_pct', '2', 'fees', '0.50', 'commissions', '0.20',
    'notes', 'Synthetic trade fixture', 'rule_ids', jsonb_build_array(
      (select r.rule_id from public.strategy_version_rules r where r.strategy_id = f.strategy_id
        and r.version = case when trade_number % 5 < 3 then 1 else 2 end order by r.position limit 1)),
    'exits', case when trade_number % 3 = 0 then
      '[{"allocation_pct":"60","planned_rr":"2.5","outcome":"tp"},{"allocation_pct":"40","planned_rr":"4","outcome":"sl"}]'::jsonb
      else '[{"allocation_pct":"100","planned_rr":"3","outcome":"tp"}]'::jsonb end)
  from benchmark.fixtures f
  where f.owner_index = case when trade_number % 5 = 0 then 2 else 1 end and f.account_index = trade_number % 4;
$$;
grant usage on schema benchmark to authenticated;
grant select on benchmark.fixtures to authenticated;
do $$
declare
  owner_id uuid;
  account_id uuid;
  strategy_id uuid;
begin
  for owner_index in 1..2 loop
    owner_id := benchmark.id('benchmark owner ' || owner_index);
    insert into auth.users(id) values (owner_id);
    perform set_config('request.jwt.claim.sub', owner_id::text, false);
    for account_index in 0..3 loop
      account_id := benchmark.id('account ' || owner_index || ' ' || account_index);
      strategy_id := benchmark.id('strategy ' || owner_index || ' ' || account_index);
      insert into benchmark.fixtures values (owner_index, owner_id, account_index, account_id, strategy_id);
      perform public.create_ledger_account(account_id, 'Synthetic account ' || account_index, 'demo', '1000', '2');
      perform public.save_strategy(strategy_id, 0, 'Synthetic strategy', null, '[{"name":"Trend"},{"name":"Volume"}]');
      perform public.save_strategy(strategy_id, 1, 'Synthetic strategy version two', null, '[
        {"name":"Retest"},{"name":"Spread"}]');
    end loop;
  end loop;
end;
$$;