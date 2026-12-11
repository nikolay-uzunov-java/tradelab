-- Disposable local Supabase only. All fixtures roll back.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000221'), ('00000000-0000-4000-8000-000000000222');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000221', true);

do $$
declare
  account uuid := gen_random_uuid();
  strategy uuid := gen_random_uuid();
  template uuid := gen_random_uuid();
  reserved uuid := gen_random_uuid();
  rule uuid;
  request uuid := gen_random_uuid();
  remove_request uuid := gen_random_uuid();
  payload jsonb;
  saved jsonb;
begin
  perform public.create_ledger_account(account, 'Template account', 'demo', '1000', '2');
  perform public.save_strategy(strategy, 0, 'Template strategy', null, '[{"name":"Original rule"}]');
  rule := (public.journal_strategy(strategy, 1) #>> '{rules,0,id}')::uuid;
  payload := jsonb_build_object('account_id', account, 'strategy_id', strategy, 'rule_ids', jsonb_build_array(rule))
    || '{"name":"Long setup","description":"Personal preset","strategy_version":1,"instrument":"BTC/USDT",
    "direction":"long","session_name":"London","risk_pct":"5.123456789012","higher_timeframe":"4h","lower_timeframe":"3m",
    "targets":[{"allocation_pct":"33.333333333333","planned_rr":"2.25"},{"allocation_pct":"66.666666666667","planned_rr":"3.1"}],
    "fees":"12.00","notes":"Exclude this private trade note"}'::jsonb;
  if public.mutate_trade_template(template, 0, request, payload) <> 1
    then raise exception 'Initial request failed'; end if;
  if public.mutate_trade_template(template, 0, request, payload || '{"risk_pct":"5.1234567890120"}') <> 1
    then raise exception 'Repeated request failed'; end if;
  saved := public.load_trade_template(template);
  if saved #>> '{template,risk_pct}' is distinct from '5.123456789012'
    or saved #>> '{template,targets,1,allocation_pct}' is distinct from '66.666666666667'
    or saved #>> '{template,strategy_version}' is distinct from '1'
    or (saved->'template') ?| array['fees','notes','balance_before','outcome_label','entry_price','trade_date','duration_minutes']
    or (saved #> '{template,targets,0}') ?| array['outcome','actual_r','take_profit_price']
    then raise exception 'Template precision or field boundaries changed'; end if;

  begin
    perform public.mutate_trade_template(reserved, 0, gen_random_uuid(), payload || '{"name":"  \t"}');
    raise exception 'Blank template name was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.mutate_trade_template(reserved, 0, gen_random_uuid(), payload || '{"risk_pct":"101"}');
    raise exception 'Excessive risk was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.mutate_trade_template(reserved, 0, gen_random_uuid(),
      payload || '{"targets":[{"allocation_pct":"99.999999999999","planned_rr":"3"}]}');
    raise exception 'Non-exact allocation was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.mutate_trade_template(reserved, 0, gen_random_uuid(),
      payload || '{"targets":[{"allocation_pct":"100","planned_rr":"0"}]}');
    raise exception 'Zero planned RR was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.mutate_trade_template(template, 1, gen_random_uuid(),
      payload || jsonb_build_object('rule_ids', jsonb_build_array(gen_random_uuid()), 'instrument', 'INVALID'));
    raise exception 'An unavailable rule was accepted';
  exception when foreign_key_violation then null;
  end;
  if public.load_trade_template(template) is distinct from saved or exists (select 1 from public.trade_templates where id = reserved)
    then raise exception 'Failed write did not roll back'; end if;

  perform public.save_strategy(strategy, 1, 'Second version', null, '[{"name":"New rule"}]');
  perform public.set_strategy_archived(strategy, true);
  if public.load_trade_template(template) #>> '{strategy,rules,0,name}' is distinct from 'Original rule'
    or public.load_trade_template(template) #>> '{template,current_version}' is distinct from '2'
    or public.load_trade_template(template) #>> '{template,archived}' is distinct from 'true'
    then raise exception 'Archived historical version was replaced'; end if;

  if public.mutate_trade_template(template, 1, gen_random_uuid(), payload ||
      '{"strategy_version":2,"rule_ids":[],"targets":[{"allocation_pct":"100","planned_rr":"3"}]}') <> 2
    then raise exception 'Version update failed'; end if;
  begin
    perform public.mutate_trade_template(template, 1, gen_random_uuid(), payload);
    raise exception 'Stale write was accepted';
  exception when sqlstate 'TL004' then null;
  end;
  begin
    insert into public.trade_templates (id) values (gen_random_uuid());
    raise exception 'Direct insert was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.trade_template_targets set planned_rr = 5 where template_id = template;
    raise exception 'Direct target update was accepted';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000222', true);
  if public.load_trade_template(template) is not null or exists (select 1 from public.trade_template_details)
    or exists (select 1 from public.search_trade_templates()) then raise exception 'Cross-user template read'; end if;
  begin
    perform public.mutate_trade_template(reserved, 0, gen_random_uuid(), payload);
    raise exception 'Cross-user association was accepted';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.mutate_trade_template(template, 2, gen_random_uuid(), null);
    raise exception 'Cross-user deletion was accepted';
  exception when insufficient_privilege then null;
  end;

  perform set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000221', true);
  if public.mutate_trade_template(template, 2, remove_request, null) <> 3
    then raise exception 'Delete did not publish its receipt'; end if;
  if public.mutate_trade_template(template, 2, remove_request, null) <> 3
    then raise exception 'Delete retry did not return its receipt'; end if;
  if public.mutate_trade_template(template, 0, request, payload) <> 1
    then raise exception 'Create retry did not return its receipt'; end if;
  if public.load_trade_template(template) is not null
    or exists (select 1 from public.trade_template_rules) or exists (select 1 from public.trade_template_targets)
    then raise exception 'Deletion or retry resurrected configuration'; end if;
  if (select count(*) from public.account_ledger where account_id = account) <> 1
    or (select current_balance from public.trading_accounts where id = account) <> 1000
    or exists (select 1 from public.trades) then raise exception 'Template management changed trading records or cash'; end if;
end;
$$;
rollback;