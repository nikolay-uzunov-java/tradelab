select id as owner from auth.users where email='dashboard-legacy@example.test' \gset
set role authenticated;
select set_config('request.jwt.claim.sub', :'owner', false) as participant \gset
select json_build_object('journal',public.calendar_journal_v2(a,null,'{"date_from":"2024-01-01","date_to":"2024-01-31"}','2024-01-02'),
  'ledger',public.analytics_account_v2(a)) from (values ('00000000-0000-4000-8000-000000000370'::uuid)) as args(a);
