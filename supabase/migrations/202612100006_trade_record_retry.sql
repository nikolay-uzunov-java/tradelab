begin;

create or replace function public.record_trade(p_id uuid, p_input jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  prepared public.prepared_trade;
  new_trade public.trades;
begin
  if owner_id is null then raise insufficient_privilege; end if;
  prepared := public.prepare_trade(p_id, p_input, owner_id);
  new_trade := prepared.trade;

  insert into public.trades (id, user_id, account_id, strategy_id, strategy_version, request_digest, instrument, trade_date, direction,
    session_name, entry_price, stop_price, notes, outcome_label, higher_timeframe, lower_timeframe,
    duration_days, duration_hours, duration_minutes, entry_at, exit_at, balance_before, risk_pct, planned_rr,
    gross_r, fees, commissions, gross_pnl, net_pnl, net_r, return_pct, balance_after)
  select new_trade.id, new_trade.user_id, new_trade.account_id, new_trade.strategy_id, new_trade.strategy_version,
    new_trade.request_digest, new_trade.instrument, new_trade.trade_date, new_trade.direction,
    new_trade.session_name, new_trade.entry_price, new_trade.stop_price, new_trade.notes,
    new_trade.outcome_label, new_trade.higher_timeframe, new_trade.lower_timeframe, new_trade.duration_days,
    new_trade.duration_hours, new_trade.duration_minutes, new_trade.entry_at, new_trade.exit_at,
    new_trade.balance_before, new_trade.risk_pct, new_trade.planned_rr, new_trade.gross_r, new_trade.fees,
    new_trade.commissions, new_trade.gross_pnl, new_trade.net_pnl, new_trade.net_r, new_trade.return_pct,
    new_trade.balance_after
  -- Concurrent requests for the same trade can collide on any owner-aware unique key.
  on conflict do nothing returning * into new_trade;
  if not found then
    if exists (select 1 from public.trades where id = p_id and user_id = owner_id
       and request_digest = (prepared.trade).request_digest) then
      return p_id;
    end if;
    raise exception using errcode = 'TL003', message = 'Trade request identity already used';
  end if;
  perform public.write_trade_children(new_trade, prepared.exits, prepared.rules);
  perform public.append_trade_revision(new_trade, 'created', null, null);
  return p_id;
end;
$$;

commit;
