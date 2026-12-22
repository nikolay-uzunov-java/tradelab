# Roadmap

1. **Phase 1: Local SaaS foundation** — App Router, Supabase Auth with confirmation and password management, profiles, USD accounts, responsive shell and tests.
2. **Phase 2: Core application**
   - **Phase 2.1: Strategy Builder** — strategy management, ordered rules, immutable versions and tenant isolation.
   - **Phase 2.2: Trading Journal** — manual completed-position entries, read-only details, exact strategy-version references, risk, timeframes and partial exits.
   - **Phase 2.3: Trade Management** — editing, reversible deletion, immutable revisions, concurrent edit protection and journal search, filters and sorting.
   - **Phase 2.4: Balance Ledger** — append-only USD movements, opening balances, deposits, withdrawals, confirmed corrections, trade settlement and account history. Hosted smoke testing completed as reported by the project owner.
   - **Phase 2.5: Templates** — reusable trade plans, exact strategy version and rule selection, and current balance refresh.
   - **Phase 2.6: Integration Testing** — core hardening, disposable integration and race checks, synthetic PostgreSQL benchmarking, and the [Phase 3 readiness assessment](CORE_READINESS.md). Hosted verification requires separate approval.
3. **Analytics and research** — Dashboard metrics, deterministic Strategy Lab, backtesting workspace and trading calendar.
   - **Phase 3.1 Analytics Engine** implements shared server-side metrics, journal and cash-flow-adjusted account series, drawdowns and strategy grouping. See the [analytics specification](ANALYTICS_SPECIFICATION.md).
   - **Phase 3.2 Dashboard** renders the engine's results with explicit account scope, four performance views, full-series drawdown details, strategy summaries and recent trades.
   - **Phase 3.3 Strategy Lab** uses the shared engine for deterministic rule, version and combination comparisons, with exact and contains research and trade drill-downs.
   - **Phase 3.4 Advanced Analytics** extends research into timeframes, risk/reward, targets, duration, trading conditions and combined pivots. See the [Advanced Analytics specification](ADVANCED_ANALYTICS.md).
   - **Phase 3.5 Backtesting Workspace** adds managed manual research projects, precise fixed and percentage risk, repeated historical quick entry, testing days and separate account comparisons. See the [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md).
   - **Phase 3.6 Trading Calendar** provides historical day, clipped week and month reports across explicit scopes, paginated positions and a separate single-account posting view. See the [calendar guide](TRADING_CALENDAR.md).
   - **Phase 3.7 Analytics integration and hardening** covers compact snapshot reads, exact ranking, responsive research tables and financial reconciliation. See [analytics readiness](ANALYTICS_READINESS.md) for release evidence and limits.

4. **Portability and localization**
   - **Phase 4.1** provides read-only [JSON backup](JSON_BACKUP.md), integrity validation and a counts preview.
   - **Phase 4.2** adds [transactional JSON restore](JSON_RESTORE.md) for empty destinations with a read-only preview, explicit confirmation and financial reconciliation.
   - **Phase 4.3** adds [CSV export](CSV_EXPORT.md) for Journal, Ledger, Strategy, Backtesting and Calendar reports.
   - **Pre-release hardening required**. Resolve the JSON Backup limit of 128 MiB / 350,000 records versus the JSON Restore limit of 48 MiB / 180,000 records. Verify full round trips at the supported boundary before promising recovery for every export. CSV cannot restore a workspace.
   - TradeLab v1.6 import and English/Bulgarian localization remain future work.
5. **Automation and commercialization** — Private screenshot capture and AI workflows, exchange and broker connectors, Stripe tiers and administration.

The owner has deferred public hosting until the core product is developed and tested locally. Brevo support ticket #5722478 remains an outstanding production email-security requirement.
