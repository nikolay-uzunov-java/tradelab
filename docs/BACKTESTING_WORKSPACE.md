# Backtesting Workspace

Backtesting is available at `/dashboard/backtesting`. It organizes manually observed historical journal positions in a virtual USD account. The same positions and their ledger postings are visible through the ordinary journal, account history and the analytics modules.

## Projects and existing accounts

Creating a managed project atomically creates a dedicated Backtesting account and its opening ledger movement. One creation UUID identifies the project and its account. The project keeps a private digest of normalized creation inputs so an exact retry can return the original result, even after later settings changes. A pre-existing account is never adopted. Existing Backtesting accounts appear as standalone workspaces and retain their original trade, settlement and balance history. They can record quick entries and participate in comparisons, with their ordinary percentage risk as a starting default. Project and standalone membership come from the authoritative account type.

Project settings include a name, research notes, exact strategy version, optional explicitly applied rule selections, instrument, timeframes, optional session and direction, risk configuration, allocation and planned RR for one or two targets, research dates and trade-count goal. The dates and goal are planning aids. Statistics include all positions on the account unless the selected view has a stated date filter. Settings changes use a revision check. The strategy selector preserves stable rules that still exist in a newly selected version. New rules stay unselected. The exact stored version remains available when archived or superseded.

Active projects accept settings changes and new positions in the workspace or ordinary Journal. Completed and archived projects support history, research, correction and restoration. Reopening or restoring moves the project to Active. Lifecycle changes use an explicit confirmation and a revision check. They make no financial posting. Journal corrections, transfers, deletions and restorations continue through their existing transactions. Historical results can therefore change after a project is closed.

## Risk and settlement

Percentage risk is the historical balance multiplied by the selected percentage and divided by 100. Preserve the full result through gross and net P&L preparation. Fixed risk is an explicit USD amount at cent precision between zero and the nonnegative balance before trade. A fixed amount of zero is a fixed-risk position. The nullable fixed-risk column identifies the mode.

The journal stores an exact monetary risk within `numeric(32,16)`. Fixed risk also retains its input in `numeric(18,2)`. Its descriptive percentage uses `100 × amount / historical balance` rounded half-up to 12 places, or zero when the balance and fixed risk are zero. Financial computation and net R use the fixed input directly. For example, $50 against $1,092.50 remains $50 regardless of the rounded percentage. Net result subtracts full fees and commissions from exact risk × weighted gross R before final half-up rounding to USD cents. Net R divides rounded net P&L by actual risk and percentage return divides by the positive historical balance. Zero denominators are undefined. PostgreSQL uses the existing exact quotient routine and verifies consistency in constraints. The TypeScript preview uses the same Decimal.js formulas.

The historical trade form and revisions retain these inputs. Old positions and old revisions keep percentage semantics, and migration preserves the existing monetary values. The Templates module continues to store percentage risk. The interface and server reject saving a fixed-risk position directly as a percentage template. A new named percentage template can be created explicitly. Project defaults cover the reusable fixed-risk workflow.

## Quick entry and expected balance

Quick Trade Entry uses the dedicated account's latest displayed balance and the exact default version. Choose historical testing dates independently of today, and explicitly choose each target outcome. Take Profit uses the displayed planned RR unless an actual R is entered. Fees, commissions, duration, optional UTC timestamps, prices and notes are available in the shared Journal editor. Project rule selections can be applied explicitly. Completing or restoring workflow settings never changes selected rules from an earlier trade.

A successful save redirects to the testing day with a success link, refreshed balance and day summary. A newly issued request ID, blank exits, blank trade-specific optional data, zero costs and zero duration prepare the next trade. The form returns focus to direction. An error keeps the submitted draft. For a stale balance, use **Load latest virtual balance**, review the preview and explicitly save again. A negative actual balance requires correction through normal account operations before quick entry. Zero balance can be used with explicit zero risk. A journal entry can still document a different valid historical balance while a project is active.

Quick entry locks the trade request bucket, the owned Backtesting account row, then the managed project row for shared access. The expected project revision and exact USD balance must match before a new position is recorded. Ordinary creation uses the same lock order. Journal edits lock their existing trade first and movements use the existing account locks. An exact creation replay reads the immutable request digest before another insert or settlement, including after lifecycle changes or later balance movements. A reused request carrying different inputs is rejected. Each position's children, revision and settlement share one transaction.

## Reports, dates and comparison

The workspace dashboard separates initial and latest virtual balances, historical journal P&L and posted trading P&L. Four chart views and full-series drawdowns reuse the Analytics Engine. Journal groups use historical trade dates. Realized ledger returns and drawdowns use the actual UTC posting instant. Daily summaries partition active journal positions by stored date. They retain the authoritative recorded session and never infer it from the date. Recorded zero duration retains the journal convention and may represent an unmeasured duration.

Trade history supports the ordinary search, filters, sorting, deleted state and bounded paging. Trade details link to normal corrections and revisions. The workspace links to Dashboard, Journal, Strategy Lab, Advanced Analytics and Balance Ledger with compatible scope. Managed defaults apply to quick entry. Historical trades from other strategies on the same account remain eligible for project totals.

Comparison accepts two to four explicitly selected owned Backtesting workspaces and optional inclusive UTC dates. Each column has its own journal and ledger snapshot. Display scope, available historical versions and configured risk. Current balance is the latest value even when an analysis period is selected. Different balances and per-position exposure affect absolute dollar results. Sample sizes describe the observed data. Reports do not combine accounts into a portfolio.

## Migration and limits

`202612160001_backtesting_workspace.sql` updates the existing monetary-risk contract, adds RLS-protected project metadata and adds transactional project, state and quick-entry RPCs. The owner/account/type foreign key enforces the dedicated account type through ordinary account writes. The owner/strategy/version foreign key preserves exact history. Request fingerprints stay private. The migration adds an owner/account/date index for active history and lets the existing date-first query page account-scoped rows before adding display fields. Earlier migrations are untouched. A clean installation and populated upgrade can be tested using `npm.cmd run test:all` in the disposable stack.

Journal analytics retain the 20,000-position and 32 MiB bounds. Ledger analytics retain their existing movement limit. Project listing shows 20 workspaces per page, history 30 trades per page and the day list ten observed dates per page. Latest account metadata and the two analytic snapshots are independent reads. Quick entry with a stale view requires explicit review rather than silently changing the risk calculation.

## Benchmark methodology

Run `npm.cmd run benchmark:backtesting` with Docker Desktop running. The isolated stack records 100, 1,000 and 10,000 synthetic positions for one managed account across 366 possible historical dates and two strategy versions. A quarter of positions have two exits. SQL measures workspace metadata, journal and ledger snapshots, a bounded history page and quick-entry writes through settlement. Each measured quick write rolls back in a subtransaction after timing to preserve the fixture. The command records one first observation and 15 warm trials. The p95 is interpolated. The Node calculation timings start with parsed SQL results and report uncompressed view-model and chart-prop sizes. Neither benchmark measures browser response or hosted throughput.

## Local baseline

Measured on 15 December 2026 on Windows with Node.js 22.23.2 and a disposable Docker Supabase stack. Each timing cell gives warm median / p95 in milliseconds. Byte counts are the largest uncompressed JSON result for each size. The SQL results stay on the server. The overview column includes bounded chart construction and serialization of chart props. History reads 30 rows plus a look-ahead at offset 30 for the smallest dataset and 300 for the others.

| Operation | 100 positions | 1,000 positions | 10,000 positions | Bytes at 100 / 1,000 / 10,000 |
| --- | ---: | ---: | ---: | ---: |
| SQL workspace metadata | 0.111 / 0.453 | 0.104 / 0.381 | 0.138 / 0.381 | 764 / 765 / 766 |
| SQL journal snapshot | 4.239 / 4.732 | 26.780 / 31.743 | 297.796 / 321.641 | 83,438 / 828,360 / 8,277,574 |
| SQL ledger snapshot | 0.824 / 1.325 | 7.479 / 8.632 | 89.640 / 95.201 | 33,990 / 338,720 / 3,412,847 |
| SQL history page | 0.756 / 1.020 | 0.977 / 1.215 | 1.118 / 1.323 | 12,784 / 12,796 / 12,684 |
| SQL Quick Entry through settlement | 2.318 / 2.909 | 2.256 / 2.883 | 2.425 / 3.397 | 38 / 38 / 38 |
| Node overview and series | 2.612 / 5.004 | 16.773 / 21.619 | 163.959 / 175.811 | 44,560 / 99,931 / 100,914 |
| Node testing days | 0.357 / 0.718 | 0.496 / 0.803 | 2.069 / 3.007 | 17,210 / 16,889 / 18,385 |

Chart props measured 22,602 / 53,504 / 54,431 bytes. The two large snapshots dominate the server-side payload at 10,000 positions. The history page and chart props remain bounded. See [Phase 3.7 measurements](ANALYTICS_READINESS.md) for current journal, ledger and testing-day costs. These figures exclude HTTP transport and page rendering. The quick-entry measurement includes the journal revision and ledger posting, excludes commit latency and returns a UUID.

The application calls below count data RPCs by code path, excluding session validation and route prefetching.

- Overview uses three calls, for workspace metadata and one journal and one ledger snapshot. The two snapshot reads run in parallel.
- Testing days uses two calls, for metadata and one journal snapshot. History uses three, for metadata, one filtered page and journal options.
- Quick entry uses four reads for a managed account and three for a standalone account. It reads only the selected journal day. A save uses one write RPC before the next page load.
- Comparison uses two catalog and selection calls plus two snapshots per chosen workspace, up to ten total for four accounts.
