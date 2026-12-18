-- The final benchmark stage has 20,000 active positions and 50,000 movements.
begin;
select id as owner from auth.users where email='dashboard-legacy@example.test' \gset
set local role authenticated;
select set_config('request.jwt.claim.sub', :'owner', true) as participant \gset
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000370';
  s constant uuid := '00000000-0000-4000-8000-000000000371';

begin
  if jsonb_array_length(public.analytics_journal_v2(a)->'trades') <> 20000
    or jsonb_array_length(public.analytics_account_v2(a)->'movements') <> 50000
    then raise exception 'limit not inclusive'; end if;
  perform public.record_trade(gen_random_uuid(),jsonb_build_object('account_id',a,'strategy_id',s,'strategy_version',1,
    'instrument','Boundary','trade_date','2024-01-03','direction','long','session_name','London',
    'outcome_label','Observed','higher_timeframe','4h','lower_timeframe','5m','duration_days',0,'duration_hours',0,
    'duration_minutes',1,'balance_before','1000','risk_pct','5','fees','0','commissions','0','rule_ids','[]'::jsonb,
    'exits','[{"allocation_pct":"100","planned_rr":"1","outcome":"tp"}]'::jsonb));
  begin
    perform public.analytics_journal_v2(a);
    raise exception 'accepted 20001 positions';
  exception when sqlstate 'TL008' then null;
  end;
  begin
    perform public.analytics_account_v2(a);
    raise exception 'accepted 50001 movements';
  exception when sqlstate 'TL008' then null;
  end;
end;
$$;
rollback;
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub', :'owner', true) as participant \gset
do $$
declare
  a constant uuid := '00000000-0000-4000-8000-000000000370';
begin
  perform public.set_trade_deleted(md5('position 20000')::uuid,1,true,gen_random_uuid());
  if jsonb_array_length(public.analytics_journal_v2(a)->'trades') <> 19999 then raise exception 'missing positions'; end if;
end;
$$;
rollback;
select 'Verified 19999/20000/20001 journal and 50000/50001 ledger boundaries';
