import Link from 'next/link';

const metrics = ['Net P&L', 'Percentage return', 'Win rate', 'Profit factor', 'Expectancy', 'Max drawdown', 'Average RR'];

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams;
  return (
    <>
      <header className="page-heading"><h1>Overview</h1><p className="muted">Trading performance</p></header>
      {status === 'logout-failed' && <p role="alert">Sign-out failed. Try again.</p>}
      <dl className="metrics">
        {metrics.map((metric) => <div key={metric} className="panel metric"><dt>{metric}</dt><dd aria-label="No data">—</dd></div>)}
      </dl>
      <section className="panel empty">
        <h2>No trades recorded</h2>
        <p>Set up a trading account to prepare your workspace.</p>
        <Link className="button" href="/dashboard/accounts">Manage accounts</Link>
      </section>
      <div className="overview-grid">
        {['Equity curve', 'Recent trades', 'Strategy performance'].map((title) =>
          <section className="panel" key={title}><h2>{title}</h2><p className="muted">No trade data</p></section>,
        )}
      </div>
    </>
  );
}
