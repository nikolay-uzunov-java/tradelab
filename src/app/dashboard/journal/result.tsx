import { displayDecimal } from '@/lib/trades';

export function Money({ value }: { value: string }) {
  const sign = value.startsWith('-') ? '-' : /^0(?:\.0+)?$/.test(value) ? '' : '+';
  const color = sign === '-' ? 'journal-negative' : sign === '+' ? 'journal-positive' : '';
  return <strong className={color}>{sign}${value.replace(/^-/, '')}</strong>;
}

export function Result({ metrics }: { metrics: {
  risk_amount: string; planned_rr: string; gross_r: string; gross_pnl: string; net_pnl: string;
  net_r: string | null; return_pct: string | null; balance_after: string;
} }) {
  return (
    <>
      <dl className="journal-metrics">
        <div><dt>Monetary risk</dt><dd>${displayDecimal(metrics.risk_amount)}</dd></div>
        <div><dt>Weighted planned RR</dt><dd>{displayDecimal(metrics.planned_rr)} R</dd></div>
        <div><dt>Gross realized R</dt><dd>{displayDecimal(metrics.gross_r)} R</dd></div>
        <div><dt>Gross P&amp;L</dt><dd><Money value={metrics.gross_pnl} /></dd></div>
        <div><dt>Net P&amp;L</dt><dd><Money value={metrics.net_pnl} /></dd></div>
        <div><dt>Net realized R</dt><dd>{metrics.net_r === null ? 'Undefined' : displayDecimal(metrics.net_r) + ' R'}</dd></div>
        <div><dt>Percentage return</dt><dd>{metrics.return_pct === null ? 'Undefined' : displayDecimal(metrics.return_pct) + '%'}</dd></div>
        <div><dt>Calculated balance after trade</dt><dd>${metrics.balance_after}</dd></div>
      </dl>
      <p className="muted">Calculated balance only. Recording a trade does not settle it or change the account balance.</p>
    </>
  );
}
