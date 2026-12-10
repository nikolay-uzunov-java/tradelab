import { formatRatio, formatUsd } from '@/lib/financial-display';
import { displayDecimal } from '@/lib/trades';

export function Money({ value }: { value: string }) {
  const sign = value.startsWith('-') ? '-' : /^0(?:\.0+)?$/.test(value) ? '' : '+';
  const color = sign === '-' ? 'journal-negative' : sign === '+' ? 'journal-positive' : '';
  return <strong className={color}>{formatUsd(value, true)}</strong>;
}

export function Result({ metrics }: { metrics: {
  risk_amount: string; planned_rr: string; gross_r: string; gross_pnl: string; net_pnl: string;
  net_r: string | null; return_pct: string | null; balance_after: string;
} }) {
  return (
    <>
      <dl className="journal-metrics">
        <div><dt>Monetary risk</dt><dd><Usd value={metrics.risk_amount} /></dd></div>
        <div><dt>Weighted planned RR</dt><dd>{displayDecimal(metrics.planned_rr)} R</dd></div>
        <div><dt>Gross realized R</dt><dd>{displayDecimal(metrics.gross_r)} R</dd></div>
        <div><dt>Gross P&amp;L</dt><dd><Money value={metrics.gross_pnl} /></dd></div>
        <div><dt>Net P&amp;L</dt><dd><Money value={metrics.net_pnl} /></dd></div>
        <div><dt>Net realized R</dt><dd><Ratio value={metrics.net_r} unit=" R" /></dd></div>
        <div><dt>Percentage return</dt><dd><Ratio value={metrics.return_pct} unit="%" /></dd></div>
        <div><dt>Calculated balance after trade</dt><dd><Usd value={metrics.balance_after} /></dd></div>
      </dl>
      <p className="muted">Calculated from the historical balance and risk. Only net P&amp;L affects the account ledger when a trade is settled.</p>
    </>
  );
}

export function Usd({ value }: { value: string }) {
  return <span title={'Exact USD value: ' + displayDecimal(value)}>{formatUsd(value)}</span>;
}

function Ratio({ value, unit }: { value: string | null; unit: string }) {
  if (value === null) return 'Undefined';
  return <span title={'Exact value: ' + displayDecimal(value) + unit}>{formatRatio(value)}{unit}</span>;
}