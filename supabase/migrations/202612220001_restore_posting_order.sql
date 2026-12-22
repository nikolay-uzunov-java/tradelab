begin;

-- Check only a restore about to finish. Ordinary postings have no extra trigger.
-- An account transfer has two sides at one revision in different accounts.
create function restore_private.check_posting_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if auth.uid() is distinct from new.user_id or old.writing_xid is distinct from pg_current_xact_id()
    or exists (
      select from (
        select trade_revision, lag(trade_revision) over (
          partition by account_id, trade_id order by sequence
        ) as prior_revision
        from public.account_ledger
        where user_id = new.user_id and trade_id is not null
      ) postings where trade_revision <= prior_revision
    )
  then raise check_violation; end if;
  return new;
end;
$$;
revoke all on function restore_private.check_posting_order() from public, anon, authenticated, service_role;

create trigger restore_posting_order before update of summary on restore_private.receipts
  for each row when (old.summary is null and new.summary is not null)
  execute function restore_private.check_posting_order();

commit;
