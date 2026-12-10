import { formatRisk } from '@/lib/accounts';
import type { AccountSummary } from '@/lib/ledger';
import { Money, Usd } from '../journal/result';

export function AccountTotals({ account }: { account: AccountSummary }) {
  return (
    <>
      <dl className="journal-metrics">
        <div><dt>Initial balance</dt><dd><Usd value={account.initial_balance} /></dd></div>
        <div><dt>Current balance</dt><dd><Usd value={account.current_balance} /></dd></div>
        <div><dt>Total deposits</dt><dd><Usd value={account.deposits} /></dd></div>
        <div><dt>Total withdrawals</dt><dd><Usd value={account.withdrawals} /></dd></div>
        <div><dt>Net settled trading P&amp;L</dt><dd><Money value={account.trading} /></dd></div>
        <div><dt>Migration adjustments</dt><dd><Money value={account.migration} /></dd></div>
        <div><dt>Balance adjustments</dt><dd><Money value={account.adjustments} /></dd></div>
        <div><dt>Default risk</dt><dd>{formatRisk(account.default_risk_pct)}%</dd></div>
      </dl>
      {!account.reconciled && <p role="alert">Ledger reconciliation failed. Recorded movements total <Usd value={account.ledger_balance} />.</p>}
    </>
  );
}
