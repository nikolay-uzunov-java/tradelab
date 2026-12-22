# Changelog

## Phase 4.3 CSV export

- Added a reproducible CSV benchmark, isolated Settings screenshots and cross-format financial and revoked-session checks. Normalized historical timestamps to UTC and restricted numeric cells to validated decimal data.

- Added five read-only CSV reports from Settings and scoped report pages, including separate historical and posted dates.
- Added `202612220002_csv_export.sql`, bounded consistent reads, formula guards and automated download and isolation checks. JSON remains the backup format.

## Phase 4.2 JSON restore

- Enforce chronological trade revision postings within each account, including transfers back to the original account. Added a private receipt check in `202612220001_restore_posting_order.sql` and an HTTP replay test.
- Added bounded v1 file validation, an account and record preview, explicit confirmation and a transactional restore into an empty workspace.
- Added private signing and receipt tables, root-write synchronization, historical reconstruction and independent database reconciliation in `202612210001_json_restore.sql`. Configure the server-only key as described in [JSON restore](JSON_RESTORE.md).
- Added two-destination round trips, tampering, rollback, concurrent writes, session checks, browser coverage and a disposable restore benchmark. Export limits remain higher than restore limits.

## Phase 4.1 JSON backup

- Added on-demand record counts and a complete, unencrypted JSON download in Settings.
- Added a consistent owner-only read RPC, exact string amounts, deterministic ordering, revision and settlement reconciliation, and SHA-256 integrity metadata.
- Added populated upgrade, API, session and actual browser download tests plus an isolated benchmark. Restore remains pending.

## Phase 3.7 Analytics integration and hardening

- Added compact journal, calendar and ledger reads with a shared options query and compatibility tests.
- Reduced repeated metric construction, calendar work and drawdown formatting while retaining exact ranking and full-series extrema.
- Improved research tables, keyboard navigation, loading and paging. Added cross-module financial reconciliation, repeated Calendar navigation and an isolated release benchmark.

## Phase 3.6 Trading Calendar

- Added UTC month navigation, daily position details, partial week totals and single-account ledger activity.
- Connected Overview, Journal and Backtesting to the filtered calendar and enabled historical quick entry for eligible workspaces.
- Added a read-only calendar snapshot wrapper, populated upgrade checks, independent financial fixtures and an isolated monthly benchmark.

## Phase 3.5 Backtesting Workspace

- Added dedicated Backtesting projects, standalone research accounts, fixed-USD risk and a repeated-entry workflow tied to the reviewed virtual balance.
- Reused journal settlement, revisions, analytics and account history for testing-day reports, project performance, trade history and independent comparisons.
- Added lifecycle and ownership checks, a populated upgrade regression, exact financial reference fixtures and an isolated performance benchmark.

## Phase 3.4 Advanced Analytics

- Added journal research views for timeframes, planned and realized reward, partial exits, duration, sessions, instruments, direction and combined observations.
- Added a paginated timeframe heatmap, exact-decimal rankings, historical rule matching, sample filters and reconciled group membership.
- Extended the read-only journal snapshot with exact position allocation, planned RR and realized R per target.
- Added populated migration, API and Chromium checks and an isolated performance benchmark.

## Phase 3.3 Strategy Lab

- Added research views for rules, exact combinations, selected rule counts and versions using the shared journal analytics.
- Added Explorer matching, historical definition differences, rankings, sample warnings and reconciled trade drill-downs.
- Added independent financial fixtures, real Supabase and Chromium checks, and realistic and stress benchmarks for observed combinations.

## Phase 3.2 Analytics Dashboard

- Replaced Overview with real journal KPIs, realized account performance, four keyboard-accessible chart modes, trade distribution, drawdowns, strategy performance and recent trades.
- Added validated UTC filters, explicit account-type scope and exact links to the filtered Trading Journal.
- Extended isolated browser, Supabase API and reference fixture checks, including a dashboard composition benchmark and responsive screenshots.

## Phase 3.1 Analytics Engine

- Added deterministic journal metrics, streaks, target hit rates, explicit undefined and no-loss states and configurable sample warnings.
- Added separate retrospective journal, actual balance and cash-flow-adjusted realized account series with documented drawdown and recovery calculations.
- Added strategy/version pivots and rule comparisons with historical eligibility, independently verified fixtures, authenticated API coverage and a disposable analytics benchmark.

## Phase 2.6 Core Integration Testing and Hardening

- Added complete lifecycle, tenant-boundary, catalog, expired-session, populated upgrade and mixed financial reconciliation scenarios.
- Added separate reproducible benchmarks and bounded concurrency repetitions. The newest journal page now enriches only its candidate rows.
- Preserved Auth cookie cleanup on protected-route redirects after refresh revocation.
- Isolated automatically generated Playwright snapshots in the disposable workspace and cleared inline template metadata after a successful save.
- Documented benchmark results and decisions required before Phase 3 analytics.

## Phase 2.5 Trade Templates

- Added template creation, viewing, editing, duplication, deletion and searchable, filtered lists.
- Added journal loading with fresh account balance, saved risk and explicit exit selection.
- Added reusable configuration capture from active trades and drafts, historical strategy warnings and rule matching on version changes.
- Added revision protection, retry receipts and SQL, real API and Chromium regressions.
- Fixed a journal replay race on the composite trade ownership key. A repeat with the same digest returns the existing trade and posts the settlement once.

## Phase 2.4 Balance Ledger

- Added opening balances, deposits, withdrawals, confirmed corrections and a filtered account ledger.
- Added atomic settlement, P&L delta corrections, account transfers, deletion reversals and restoration postings.
- Preserved existing balances with explicit migration adjustments and left older trades unsettled until owner confirmation.
- Added reconciliation, restricted balance writes and tested retries, concurrent posting and migration upgrades with disposable databases.

## Phase 2.3 Trade Management

- Added complete trade editing, reversible deletion, read-only revisions and stale-edit protection.
- Added server-side search, combined filters, sorting and pagination with shareable URLs.
- Reused authoritative calculations for both create and edit and added migration-upgrade, concurrency and browser regressions.

## Phase 2.2 automated verification

- Added disposable Supabase Docker integration, Playwright workflows and GitHub Actions checks.
- Added exact financial reference fixtures and improved formatting of USD and displayed ratios.
- Documented reproducible test commands and isolation requirements.

## Phase 2.2 Trading Journal

- Added manual completed-position entry and paginated read-only views.
- Added exact historical strategy and rule references, one or two realized exits, and USD and R results computed transactionally.
- Added database and unit regressions for allocation, decimal precision, idempotency, rollbacks and tenant isolation.

## Phase 2.1 Strategy Builder

- Added strategy creation, view, editing, duplication, archive, restore and version history.
- Added accessible rule editing and reordering, tenant-secured transactional publication and automated regression tests.
- Split Phase 2 into six milestones and documented deferred public hosting and the outstanding Brevo ticket.

## Phase 1 integration hardening

- Added accessible password visibility, confirmation and pending feedback.
- Added scanner-resistant email recovery and current-password verification in Settings.
- Trimmed display-only risk trailing zeros and improved account action feedback.
- Added regression coverage, hosted setup instructions and Brevo IP troubleshooting.

## Phase 1 review

- Require explicit email confirmation and harden session cookies.
- Validate account edit inputs and extend Auth and database regression coverage.
- Document isolated Supabase integration and add a CLI config with seeding disabled.

## 0.1.0 — Phase 1

- Added local Next.js foundation, strict TypeScript, Tailwind, ESLint and Vitest.
- Added Supabase registration, email confirmation, login, logout and protected workspace.
- Added profile provisioning, tenant-scoped accounts, explicit grants and a decimal-preserving read view.
- Added trading account creation and editing, responsive navigation and an empty dashboard.
- Added unit tests for USD rounding, account validation and public-key configuration.
