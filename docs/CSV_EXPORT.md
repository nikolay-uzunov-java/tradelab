# CSV reports

Use **Settings → Data and Backup → CSV export** for a new selection. Choose the report, account or explicit account types, scope and delimiter. Alternatively apply the filters on a report page and use **Download CSV**. Editing a filter without applying it leaves the page export on the last applied scope. Each request reads the latest committed data. Changes since the page loaded can therefore change the result.

CSV is an unencrypted analysis file. Keep it private. Use [JSON Backup](JSON_BACKUP.md) for a restorable archive. CSV omits earlier revisions, operational identifiers, owner identifiers and authentication data. There is no CSV import.

## Reporting contracts

| Report | Membership and order |
| --- | --- |
| Trading Journal | One row per current active position across all pages. The standard journal uses the applied search, trade filters, date bounds, result, RR and P&L bounds and selected sort with deterministic date, creation and ID ties. Without an account filter it lists all owned types as identifiable rows. Only the dedicated Deleted trades page exports deleted rows, separately. Settings and Overview-linked journal exports use the analytics filters and newest historical dates first. |
| Account ledger | One account, ascending sequence. Financial history uses effective date with UTC posting date fallback and the movement-type filter. Settings and Calendar Account Activity use UTC posting dates. Trade characteristics never filter ledger activity. |
| Strategy performance | One row per observed strategy ID and exact historical version, ordered by ID and version. Available from Overview and Strategy Lab for their applied journal scope, before subgroup selection, ranking, pagination and minimum samples. Archived definitions retain their historical names. |
| Backtesting results | One to four explicitly selected Backtesting accounts in selection order, with independent balances and metrics. The project ID equals the managed account ID. Standalone accounts leave project defaults blank. The version is the configured default. Results include all eligible positions in the workspace. Comparison dates apply separately to historical trades and UTC postings. |
| Calendar daily results | One row per inclusive historical date, oldest first. The module exports the selected full month. Settings allows a custom interval. A no_trades date has zero positions and zero total, with empty denominator metrics. A trading day may also net to zero. |

The analytics filters support an individual account or an explicit set of Personal, Demo, Backtesting and Prop Firm types, inclusive historical dates, strategy and optional version, instrument, direction, recorded session, HTF, LTF and settlement status. Timeframe case matters. Active legacy unsettled positions are included by default. A managed project selects its dedicated account. A type set deliberately combines only the selected types for journal statistics.

### Reading the columns

- Journal values come from the current immutable revision, with current account and project labels and the trade's settlement registration. Deleted rows retain their historical values. Settlement registration on a deleted trade does not imply its reversed P&L remains posted. Each target has separate allocation, price, planned RR, outcome and realized R fields. Unused TP2 fields are empty. Selected rules form one JSON array of historical names and stable IDs, in recorded rule order. Fixed risk has an exact USD amount and a blank percentage.
- Ledger amounts and category columns are signed. A withdrawal is negative. The category columns classify the same movement as the amount column. Do not add them together. Running balances are the historical balances before and after the movement, even in a filtered export. Current balance is the latest value. Unposted trades have no trading movement.
- Positions is the group sample size. Wins and losses use the sign of stored net P&L. Gross winning and absolute losing totals sum positive and absolute negative **net** results. Costs include fees and commissions once. USD expectancy uses the shared cent rounding. Net R expectancy and TP hit rates include their eligible counts. Profit factor state distinguishes finite values, undefined results and unbounded gains without losses. Low sample means fewer than 30 positions, a heuristic that offers no statistical guarantee.
- Backtesting reports show posted trading P&L, adjusted realized return and its availability, trading USD drawdown and matching recovery, plus retrospective journal drawdown and recovery. No portfolio return is computed. See [analytics definitions](ANALYTICS_SPECIFICATION.md).

## File format and safety

Position entry and exit timestamps are normalized to UTC, including historical offsets. The original fractional seconds are preserved. These timestamps do not determine the historical trading day.

Files use a fixed report name and UTC timestamp. The format is UTF-8 with a BOM, a header, comma or semicolon separators, and CRLF record endings. Text is quoted, embedded double quotes are doubled and internal newlines stay inside the field. Read with a CSV parser. Missing numeric values are empty. Numeric output uses a decimal point without currency symbols or thousands separators. Percent columns contain percentage points. Dates use YYYY-MM-DD. Ledger posting timestamps use UTC.

User text beginning with a spreadsheet operator (including full-width variants), tab or line break, even after whitespace or invisible control characters, receives a leading apostrophe. This intentionally changes risky text in analysis files. Validated numeric negatives remain numeric. Spreadsheet applications may interpret text or reduce numeric precision on open or re-save. In Excel, Sheets or LibreOffice use the import dialog, select UTF-8, the chosen separator and a double-quote text qualifier. Disable automatic formula conversion where available and import identifiers, text and high-precision decimal columns as text. Use a decimal-aware reader for exact arithmetic.

## Isolation and limits

The same-origin POST to `/api/csv` requires a custom download header, bounded form body and verified Supabase user. It accepts no owner parameter. Selected analytics options are validated before the report. One read-only STABLE invoker RPC reads all rows, metadata, versions and movements under one statement snapshot with RLS and authenticated ownership checks. Backtesting uses both compact readers under that snapshot. The application creates the file in memory and returns a private, no-store attachment. No public object, report cache or stored file is created.

- At most 8,192 request bytes, 20,000 matching positions, 50,000 matching movements per account and 3,660 calendar days. Compact analytics limits, including the 32 MiB journal guard, also apply to analytics scopes.
- Detailed and comparison snapshots have a 64 MiB accumulation guard. The complete CSV has a 64 MiB cap. The server uses a 60-second abort signal for reads and checks the deadline before returning. Infrastructure timeouts and memory limits may be lower.
- Each process permits one in-flight export per owner and two total. The browser prevents repeated clicks during a request. This is local admission control. Larger deployments need independent capacity testing.
- On a limit or failure the endpoint refuses the report. Narrow the date range or scope and retry. A successful response means the browser received the file. The operating system controls the final save.

## Reproducing the benchmark

Start Docker Desktop with Linux containers. Run `npm.cmd run benchmark:csv` on Windows or `npm run benchmark:csv` on Linux. The guarded runner creates its own Supabase stack, applies the migrations and grows the same synthetic account from 100 to 20,000 positions. No service URL, customer archive or database credentials are required. The CSV branch push runs this in a separate Ubuntu job.

Each `CSV-BENCH` line reports position count, report kind, verified data row count, SQL and rendering milliseconds (median / nearest-rank p95), serialized snapshot and UTF-8 CSV bytes, and peak Node RSS in KiB. Each kind has a fresh Node process. Peak RSS includes the benchmark input, parsed snapshot, CSV generation and row checks. It excludes PostgreSQL and the parent runner. The timing excludes HTTP, disk writes and JSON parsing. The seed contains no embedded line breaks, so the benchmark can check its row count directly. The CSV tests exercise multiline fields separately.

## Local measurements

Windows, PostgreSQL 16.4 on loopback, Node 22.23.2. An isolated cluster with test auth roles used all migrations and the synthetic `supabase/benchmarks/backup_seed.sql` fixture in cumulative batches. It has two historical versions, single and double targets, notes edits and external movements. Each SQL call used one Backtesting account, no filters, one warm-up and five timed calls with PostgreSQL clock timestamps. Times are median / nearest-rank p95 in milliseconds. With five samples p95 is the maximum.

| Positions / movements | Native journal | Analytics-filter journal | Ledger | Backtesting |
| --- | ---: | ---: | ---: | ---: |
| 100 / 250 | 5.3 / 5.7 | 8.7 / 9.6 | 3.4 / 3.6 | 7.0 / 7.8 |
| 1,000 / 2,500 | 29.2 / 30.0 | 50.5 / 50.9 | 28.4 / 28.5 | 43.7 / 44.3 |
| 10,000 / 25,000 | 463.2 / 479.1 | 1,595.2 / 1,825.1 | 700.7 / 750.9 | 1,070.2 / 1,178.5 |
| 20,000 / 50,000 | 723.6 / 1,552.7 | 2,610.2 / 2,887.5 | 1,277.5 / 1,398.4 | 2,206.0 / 2,440.3 |

At the largest size the following separate measurements timed `renderReport` on parsed SQL results with the same warm-up and repetitions. Calendar covered January 2024. The table excludes SQL, wire transfer, parsing, HTTP and disk writes.

| CSV | Rows | File bytes | Median / p95 ms |
| --- | ---: | ---: | ---: |
| Journal | 20,000 | 11,648,726 | 120.5 / 129.4 |
| Ledger | 50,000 | 12,964,725 | 233.3 / 286.9 |
| Strategy | 2 | 891 | 115.2 / 133.6 |
| Calendar | 31 | 9,828 | 125.0 / 133.0 |
| Backtesting | 1 | 1,116 | 917.5 / 1,407.5 |

A rolled-back extra trade and movement caused both journal paths and ledger to reject over-limit requests with TL008. These local results do not establish hosted capacity. Long notes, many selected rules and multi-workspace scopes can hit byte or time limits earlier.
