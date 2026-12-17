select id as owner from auth.users where email='dashboard-legacy@example.test' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner', false) as participant \gset
create temporary table samples (operation text, iteration int, elapsed numeric, bytes int);
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000370';
  op text;
  started timestamptz;
  result jsonb;
begin
  foreach op in array array['journal','selective','types','ledger','day'] loop
    for i in 0..5 loop
      started := clock_timestamp();
      result := case op
        when 'journal' then public.analytics_journal_v2(a)
        when 'selective' then public.analytics_journal_v2(a,null,'{"instrument":"SELECTIVE"}')
        when 'types' then public.analytics_journal_v2(null,array['backtesting','demo'],'{"direction":"long"}')
        when 'ledger' then public.analytics_account_v2(a)
        when 'day' then public.calendar_journal_v2(a,null,'{"date_from":"2024-01-01","date_to":"2024-01-31"}','2024-01-02')
      end;
      insert into samples values(op,i,1000*extract(epoch from clock_timestamp()-started),octet_length(result::text));
    end loop;
  end loop;
end;
$$;
select json_build_object('n',:count,'sql',operation,'bytes',max(bytes),
  'median',round((percentile_cont(.5) within group(order by elapsed))::numeric,2),
  'p95',round((percentile_cont(.95) within group(order by elapsed))::numeric,2))
from samples where iteration>0 group by operation order by operation;
explain (analyze,buffers,summary) select id from public.trades where user_id=auth.uid() and deleted_at is null
  and account_id='00000000-0000-4000-8000-000000000370' and trade_date between '2024-01-01' and '2024-01-31'
  order by trade_date desc,created_at desc,id desc limit 30;
explain (analyze,buffers,summary) select sequence from public.account_ledger where user_id=auth.uid()
  and account_id='00000000-0000-4000-8000-000000000370' order by sequence desc limit 30;
