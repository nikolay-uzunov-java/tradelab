begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', benchmark.id('benchmark owner 1')::text, false);
select set_config('benchmark.count', :'count', false);

create temporary table samples (operation text, iteration integer, milliseconds numeric, bytes integer, records integer);
do $$
declare
  started timestamptz;
  result jsonb;
  account uuid := benchmark.id('account 1 1');
  key text;
  i integer;
begin
  foreach key in array array['journal_all', 'journal_filtered', 'journal_account', 'account_ledger', 'scope_options'] loop
    for i in 0..25 loop
      started := clock_timestamp();
      case key
        when 'journal_all' then
          result := public.analytics_journal_snapshot(null, array['demo']);
        when 'journal_filtered' then
          result := public.analytics_journal_snapshot(account, null,
            '{"instrument":"btc/usd","settlement":"settled","date_from":"2024-02-01","date_to":"2025-06-01"}');
        when 'journal_account' then
          result := public.analytics_journal_snapshot(account);
        when 'scope_options' then
          result := jsonb_build_object('accounts', (
            select jsonb_agg(to_jsonb(a) order by a.id) from
              (select id, name, account_type, current_balance from public.trading_account_details order by id limit 500) a
          ), 'choices', public.journal_options());
        when 'account_ledger' then
          result := public.analytics_account_snapshot(account);
      end case;
      insert into samples values (key, i, 1000 * extract(epoch from clock_timestamp() - started),
        octet_length(result::text), jsonb_array_length(coalesce(result->'trades', result->'movements', result->'accounts')));
    end loop;
  end loop;
end;
$$;
select jsonb_build_object('dataset', current_setting('benchmark.count')::integer,
  'operation', operation, 'records', max(records), 'first_ms', (max(milliseconds) filter (where iteration = 0))::numeric(10,3),
  'median_ms', (percentile_cont(0.5) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'p95_ms', (percentile_cont(0.95) within group (order by milliseconds) filter (where iteration > 0))::numeric(10,3),
  'max_bytes', max(bytes))
from samples group by operation order by operation;
rollback;