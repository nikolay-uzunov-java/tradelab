-- Catalog regression against all application-owned core tables and privileged routines.
do $$
declare
  relation text;
  routine record;
  expected_private text[] := array['create_tradelab_profile','initialize_account_ledger','post_trade_settlement'];
  expected_rpc text[] := array['save_strategy','duplicate_strategy','set_strategy_archived','record_trade','edit_trade',
    'set_trade_deleted','create_ledger_account','record_account_movement','settle_legacy_trade','mutate_trade_template',
    'save_backtesting_project','set_backtesting_state','record_backtesting_trade','restore_backup_v1'];
begin
  foreach relation in array array['profiles','trading_accounts','strategies','strategy_versions','strategy_rules',
    'strategy_version_rules','trades','trade_selected_rules','trade_exits','trade_revisions',
    'account_ledger','trade_settlements','trade_templates','trade_template_rules','trade_template_targets','trade_template_requests',
    'backtesting_projects']
  loop
    if not exists (select 1 from pg_class where oid = to_regclass('public.' || relation) and relrowsecurity)
      or has_table_privilege('anon', 'public.' || relation, 'SELECT,INSERT,UPDATE,DELETE')
      or has_table_privilege('authenticated', 'public.' || relation, 'INSERT,UPDATE,DELETE') then
      raise exception 'Core table privileges or RLS failed for %', relation;
    end if;
  end loop;

  foreach relation in array array['trading_account_details','trade_template_details'] loop
    if not exists (select 1 from pg_class where oid = to_regclass('public.' || relation)
        and reloptions @> array['security_invoker=true']) or has_table_privilege('anon','public.' || relation,'SELECT') then
      raise exception 'View grants or security invoker option failed for %', relation;
    end if;
  end loop;

  for routine in select p.oid, p.proname, p.proconfig, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
  loop
    if has_function_privilege('anon', routine.oid, 'EXECUTE')
      or not coalesce(routine.proconfig @> array['search_path=""'], false)
      or (routine.proname = any(expected_private) and has_function_privilege('authenticated', routine.oid, 'EXECUTE'))
      or (routine.proname = any(expected_rpc) and
        (not has_function_privilege('authenticated', routine.oid, 'EXECUTE') or strpos(routine.prosrc, 'auth.uid()') = 0))
      or not (routine.proname = any(expected_rpc || expected_private)) then
      raise exception 'Unexpected or unsafe SECURITY DEFINER routine %', routine.proname;
    end if;
  end loop;

  if has_column_privilege('authenticated','public.trading_accounts','current_balance','UPDATE')
    or has_column_privilege('authenticated','public.trading_accounts','initial_balance','UPDATE')
    or has_table_privilege('authenticated','public.trade_template_requests','SELECT')
    or has_column_privilege('authenticated','public.backtesting_projects','creation_digest','SELECT')
    or has_function_privilege('authenticated',
      'public.append_account_movement(uuid,uuid,text,numeric,uuid,date,text,uuid,integer)', 'EXECUTE')
    then raise exception 'A financial write or internal receipt is directly accessible'; end if;
end;
$$;
