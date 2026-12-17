# Trading Calendar

Open **Calendar** at `/dashboard/calendar`. The two views answer different questions.

- **Journal** shows what happened on historical trade dates according to the current active revisions. Recording an older position changes that historical day. Moving its date moves its contribution. Soft deletion removes it and restoration returns it.
- **Account activity** shows what actually posted to one ledger during the selected UTC month. A December position recorded in March can affect December journal results and March postings. Optional effective dates never reorder financial history. Strategy, settlement and trade filters are retained when switching back to Journal and do not narrow the ledger.

## Scope and navigation

An individual account is selected automatically only when there is one. Otherwise choose a specific account or explicitly choose one or more types. The heading identifies the selected types and the types contributing positions. Personal, Demo, Backtesting and Prop Firm are distinct. Managed projects appear by project name with the dedicated account ID. Standalone Backtesting accounts remain standalone. There is no combined portfolio balance or return.

Use previous, next, current month or the month picker. The URL accepts `month=YYYY-MM`, optional `day=YYYY-MM-DD` within that month, `view=journal` (default) or `view=activity`, and a positive `page` for a selected journal day. A filter change keeps the selected day within its month. A month change clears the day. Dates use UTC calendar arithmetic, independent of browser timezone. The displayed week runs Monday through Sunday. Desktop shows adjacent dates as inactive placeholders. Narrow screens use a chronological list with weekday names and week totals.

The remaining URL contract follows Overview. Supply `account=<uuid>` or `account=types` with repeated `types`. Journal filters include strategy, exact version, instrument, direction, session, HTF, LTF and settlement (`all`, `settled`, `legacy_unsettled`). The month defines an inclusive historical period. Instrument and session matching follow the shared analytics normalization. Timeframe case and custom identities are preserved. Archived strategies retain their historical definitions. Default scope includes active legacy positions without posting them.

Select a date with touch, pointer or keyboard. Details use the same filters and reverse canonical journal order, in pages of 30. Each position links to its current trade and shows the immutable strategy version, account or project, exact monetary risk in the title, risk mode, net result and posting status. The filtered Journal link uses the analytics eligibility contract. Backtesting links retain the account and historical day. Only eligible dates on standalone or active workspaces offer Quick Trade Entry. Entry remains subject to existing server and database checks.

## Reconciliation

- A position counts once across partial exits. The sign of stored net P&L determines wins, losses and zeros. Costs are disclosed separately and already included in net P&L.
- Trade win rate divides wins by all positions. Profitable-day rate divides positive days by dates with positions. Offset wins and losses make a flat trading day. Empty dates have no position statistics and do not enter day averages or extrema.
- The average per trading day is month net P&L divided by trading days. Partial weeks exclude adjacent-month positions. Daily results and clipped week totals each reconcile to the month.
- The [shared definitions](ANALYTICS_SPECIFICATION.md) govern expectancy, profit factor, hit rates, duration and sample warnings. Net R uses only defined values. Each target has its own eligible denominator. Empty ratios are undefined. Gains without losses have a separate no-loss state. Below 30 positions the monthly sample warning is a heuristic.
- Ledger activity starts from preceding postings, follows account sequence and reuses the realized account calculation to reconcile daily and period balances. Trade corrections, transfers, reversals and restorations contribute signed trading P&L. Funding, deposits, withdrawals, migration and manual adjustments remain distinct. The day links to the account history for movement-level details.

## Data access

Migration `202612160002_trading_calendar.sql` adds a stable, read-only, security-invoker wrapper with an empty search path and authenticated-only execution. The original journal snapshot lacks per-position risk mode, exact monetary risk and account/project attribution. The wrapper attaches those fields for only the requested page using the same statement snapshot and owner-keyed joins. It checks identity, scope, month, day and offset. RLS continues to apply. No balances or journal records change.

Each view makes one financial RPC, either `calendar_journal_snapshot` or `analytics_account_snapshot`. Account choices and strategy options take two more calls, plus a project lookup when Backtesting accounts exist. Typical total is three or four data calls excluding authentication. Account and project metadata page in batches of 500. There are no per-cell queries. Private pages use authenticated server rendering and private no-store headers. The browser never receives the raw month snapshot. Journal limits remain 20,000 positions and 32 MiB, ledger limit 50,000 movements. Narrow excessive scopes. Query errors are distinct from empty periods.

## Local performance baseline

Run `npm.cmd run benchmark:calendar` with Docker running. The isolated January 2024 fixture grows to each size. Each SQL operation and Node composition discards one warm-up and records 15 samples. Values are median / interpolated p95 milliseconds. Day includes recomposition of the month with January 2 selected. Sizes are uncompressed JSON bytes. Model sizes exclude HTML, framework overhead and filter choices. These measurements on Windows, Node 22.23.2 and local disposable PostgreSQL exclude page rendering, network and authentication.

| Positions | SQL month | SQL with day | Node month | Node with day | SQL bytes month / with day | Month model / extra day bytes |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 6.408 / 7.297 | 5.941 / 7.336 | 4.281 / 6.548 | 3.536 / 4.086 | 83,453 / 84,059 | 8,506 / 3,141 |
| 1,000 | 40.758 / 44.971 | 40.399 / 43.066 | 19.730 / 28.116 | 17.989 / 19.247 | 828,375 / 832,933 | 8,355 / 13,693 |
| 10,000 | 467.506 / 562.714 | 494.389 / 573.303 | 160.526 / 184.496 | 238.011 / 273.015 | 8,277,589 / 8,282,147 | 9,344 / 13,754 |

The bounded display still requires a full eligible month on the server. Separate navigations may observe subsequent edits. Snapshot optimization remains in Phase 3.7. Hosted throughput and device-specific response times are unmeasured.

## Acceptance and hosted smoke checks

The isolated December 2026 fixture has ten trades on five days. Day totals are +$309.50, −$100, $0, +$200 and +$50. The first two clipped weeks total +$409.50 and +$50. The remaining weeks have no positions. Net is +$459.50 after $3 costs. The posted account ends at $1,459.50 from $1,000.

Only after separate owner approval and hosted migration, use existing authorized development data to check the following.

1. Match a known month and partial week against the filtered journal. Check a flat day and an empty day.
2. Open one day, follow a trade and check exact version, risk, account, settlement and filtered journal membership.
3. Switch account types explicitly and refresh a filtered link. Verify another owner cannot open the private scope.
4. Compare a historical trade date with its UTC posting in Account activity. Check deposits and adjustments separately.
5. Check project links on an active and archived project and review keyboard and narrow-screen navigation. No hosted synthetic fixture is required.
