import Link from 'next/link';
import { type BacktestingWorkspace, workspaceHref } from '@/lib/backtesting';
import { displayDecimal, journalPath, tradePageSize, type TradeHistoryRow, type TradeOptions } from '@/lib/trades';
import { metricValue } from '@/lib/analytics/dashboard-display';
import type { readJournalQuery } from '@/lib/journal-query';
import { JournalFilters } from '../journal/filters';
import { Money } from '../journal/result';
import { Pagination } from '../strategies/pagination';
import styles from './workspace.module.css';

export function WorkspaceHistory({ workspace, options, query, rows }: {
  workspace: BacktestingWorkspace; options: TradeOptions | null;
  query: ReturnType<typeof readJournalQuery>; rows: TradeHistoryRow[] | null;
}) {
  const view = workspaceHref(workspace.id, 'history');
  const pagination = new URLSearchParams(query.pagination);
  pagination.delete('account');
  return <section className={'panel ' + styles.panel} aria-labelledby="history-title">
    <h2 id="history-title">Project trade history</h2>
    <p className="muted">Journal changes, deletions and restorations update the project reports. The journal keeps each revision and ledger posting.</p>
    <JournalFilters action={workspaceHref(workspace.id)} reset={view} fixedAccount={workspace.id}
      hidden={ [['view', 'history']] } options={options} query={query} />
    {!rows ? <p role="alert">Trade history could not be loaded.</p> : rows.length ? <div className={styles.scroll}
      role="region" aria-label="Project trades table" tabIndex={0}>
      <table className={styles.table}>
        <thead><tr>{['Trade date', 'Instrument', 'Direction', 'Strategy and version', 'Monetary risk', 'Planned RR',
          'Net realized R', 'Net P&L', 'Return'].map((head) => <th scope="col" key={head}>{head}</th>)}</tr></thead>
        <tbody>{rows.slice(0, tradePageSize).map((trade) => <tr key={trade.id}>
          <td><time dateTime={trade.trade_date}>{trade.trade_date}</time></td>
          <th scope="row"><Link href={journalPath + '/' + trade.id}>{trade.instrument}</Link></th>
          <td>{trade.direction === 'long' ? 'Long' : 'Short'}</td>
          <td>{trade.strategy} · V{trade.strategy_version}</td>
          <td title={'Exact risk ' + displayDecimal(trade.risk_amount)}>{metricValue(trade.risk_amount, 'usd')}
            {' · '}{trade.fixed_risk_amount == null ? 'Percentage' : 'Fixed USD'}</td>
          <td>{metricValue(trade.planned_rr, 'rr')}</td>
          <td>{trade.net_r === null ? 'Undefined' : metricValue(trade.net_r, 'r', true)}</td>
          <td><Money value={trade.net_pnl} /></td>
          <td>{trade.return_pct === null ? 'Undefined' : metricValue(trade.return_pct, 'percent', true)}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p>No trades match the selected filters.</p>}
    {rows && <Pagination page={query.page} hasNext={rows.length > tradePageSize} hrefPrefix={view + '&' + pagination.toString() + '&page='} />}
  </section>;
}
