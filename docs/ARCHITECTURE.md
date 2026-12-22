# Architecture

## CSV downloads

`POST /api/csv` validates the request origin, verified Auth user and report-specific allowlist. Settings and module actions share one download control. The server validates applied filters with the existing Journal and Overview readers. One `csv_report_v1` statement reads each report. Strategy, Calendar and Backtesting reuse the compact snapshots and Analytics Engine. A common serializer handles exact numbers, quoted text, spreadsheet safety and size limits. See [CSV reports](CSV_EXPORT.md).

## User data export

The Settings panel requests counts separately on demand. A same-origin POST verifies the Auth user, calls one read-only invoker RPC with that user's session and validates the returned snapshot in Node. PostgreSQL holds the consistent read snapshot while collecting all sections. Preview counts are never reused for file generation. The server verifies relationships, replays settlement checks against immutable movements and hashes a canonical UTF-8 envelope before responding. No financial record is written. Only the download request transfers business records to the browser. See the [backup contract](JSON_BACKUP.md).

## Restore boundary

Settings sends the selected file to a private same-origin POST twice. The first call validates v1 and returns eligibility, a bounded counts manifest, account summaries and a short-lived file-bound confirmation. The second requires consent, repeats validation, generates independent structured IDs, verifies the destination user again and signs the exact database payload. Both calls use the user's ordinary session. No service key, retained archive, source owner or client-submitted totals authorize writes.

A single definer RPC serializes against root creation, checks for a completed replay or an empty workspace, reconstructs history without reposting it and reconciles before commit. Durable receipts replace process-local locking for correctness. Worker admission limits memory pressure only. See [JSON restore](JSON_RESTORE.md).

## Analytics read paths

Server components verify identity, resolve account and strategy selections once, and read compact journal or ledger rows under caller RLS. The server decodes versioned tuples into existing named analytical types. No raw snapshot crosses the client component boundary. There is no shared report cache. Each journal snapshot, ledger snapshot and options query is independent. Workspace comparison retains two reads per selected account with at most four accounts. See the [analytics readiness review](ANALYTICS_READINESS.md).

## Trading Calendar

The authenticated `/dashboard/calendar` server route uses the shared Overview scope validator, owner-scoped project choices and a single monthly financial snapshot. Journal groups and selected-day pages share one database statement. Account activity reads only the selected account's ledger period and runs the existing reconciliation code on the period and posting days. The browser receives rendered summaries, bounded positions and filter options. Calendar has no mutation actions. [Design and measurements](TRADING_CALENDAR.md).

## Phase 1

Next.js App Router, React, strict TypeScript and Tailwind CSS implement the workspace. ESLint and Vitest run independently of the production build. Keep financial input and database decoding in decimal strings and use decimal.js for calculations. Phase 1 originally allowed direct balance edits. Phase 2.4 replaces that path with an append-only ledger.

Supabase SSR uses a publishable key in browser and server clients. Next.js validates public key format during configuration loading before building the bundle. Sessions use cookies with refresh in the proxy, and the workspace and account operations verify claims on the server. Account Server Actions validate input and use the user's session for database mutations. Row Level Security authorizes ownership. The confirmation page opens without consuming the email token. A same-origin Server Action verifies the token after form submission and redirects locally. Server sessions use HttpOnly and SameSite=Lax cookies, with Secure set for production builds. Browser-side Supabase access is unauthenticated in Phase 1; authenticated operations go through the server.

Recovery uses a Supabase recovery token submitted with the new password in a Server Action. Opening the link performs no Auth mutation. The action confirms a recovery session was issued for the verified user, updates the password with a request-scoped client and revokes refresh sessions. Authenticated password changes confirm the current server identity and reauthenticate with the current password in a separate request-scoped client. Recovery and reauthentication sessions never enter the application cookie store. One-time email links use fixed application paths. The Auth Site URL determines the email link origin.

## Phase 2.1

The Strategy Builder uses protected App Router pages and Server Actions. Read RPCs run with caller privileges and return paged summaries or one complete version with its ordered rules. Write RPCs use a fixed empty search path and resolve the owner from the caller's Auth context. They are the only application write path. Creating and duplicating allocate a stable target UUID before submission so a retry can reuse the same target. Editing locks the strategy row, compares normalized definitions, checks the expected version and commits changes as one transaction. Archive and restore change only the strategy status and modification time. The editor warns before leaving a dirty form through a link or full-page unload.

## Phase 2.2

Journal pages use the existing protected workspace, user-scoped Supabase client, RLS and Server Actions. Decimal.js previews values and normalizes user inputs. The recording RPC computes authoritative values from those inputs and atomically inserts a position, the fulfilled rule set and ordered exit portions. A stable form UUID and canonical rule-order request digest make retries idempotent and reject a different payload under the same trade ID. Read RPCs return financial numerics as decimal strings. The entry and entire position are treated as one record regardless of exit count. No balance mutation occurs.

The permanent test harness creates a temporary local Supabase stack and runs independent public API and browser sessions against it. Its scoped environment and diagnostic artifact boundaries are documented in [TESTING.md](TESTING.md).

## Phase 2.3

Create and edit call the same private PostgreSQL preparation function for validation and financial calculations. The edit RPC locks the owner-scoped trade, checks its expected revision, compares normalized typed rows and sorted rule IDs, and replaces the position and children transactionally. Status changes use the same lock and expected revision. Mutation request UUIDs are unique within each trade and detect retries. A successful mutation appends a complete after-state snapshot. The pre-edit state is already represented by the previous immutable revision.

Journal filters are parsed from URL parameters and passed as data to a fixed SQL query with an allowlisted sort. Filtering happens before offset pagination, with deterministic tie-breaking and null ratios last. Active lists exclude soft-deleted trades. A future balance ledger can use trade ID and revision as a stable operation reference. No balance mutation occurs in this phase.

## Phase 2.4

PostgreSQL owns both the authoritative net P&L and its financial posting. An account insert trigger appends the opening entry. An after-row trade trigger participates in the existing trade RPC transaction, so a failed movement rolls back the trade, children and revision. A separate settlement marker preserves the distinction between unposted legacy trades and zero-P&L settled trades. Legacy enrollment locks the trade and verifies its revision and the owner's confirmation.

Manual movement RPCs lock one account. Trade operations lock the trade before acquiring account locks. Transfers acquire both account locks in UUID order using `FOR NO KEY UPDATE`, compatible with foreign-key key-share locks. The ledger appends a sequence under the account lock, updates the balance cache in the same transaction and checks the previous chain tail before posting. Ledger history and reconciliation use caller privileges and RLS. The application uses ordinary authenticated Supabase credentials.

## Phase 2.5

Templates reuse the journal's risk and target validation, strategy selector, exact decimal parsing and existing recording RPC. The template schema contains only reusable configuration. Creating a template from an active trade extracts an explicit allowlist. Inline save reads the same configuration fields from the new-trade form and leaves the draft in place.

Loading uses one owner-scoped read RPC to retrieve the configuration, referenced strategy version and actual account balance together. Latest account settings are used only for the explicit default-risk action. The loaded input remains independent of the stored template. Version switches retain selections by stable identity and report changed, removed and new rules. The draft must have an explicit outcome on each active target before journal recording. Template requests leave the ledger untouched. The journal write RPC arbitrates concurrent inserts across every trade uniqueness constraint before validating the existing request digest.

## Phase 2.6

Default newest-first journal paging uses the owner and trade-date ordering to identify a bounded page before reading account and strategy labels. The filtered path retains parameterized predicates and deterministic sorting. Both paths use caller privileges and the same result shape.

The local harness separates rapid regressions, short-lived Auth sessions, bounded race repetitions and synthetic SQL benchmarks. Raw Playwright diagnostics live in the verified disposable directory, and the reporter exports only approved fields and masked screenshots. Auth expiry scenarios use the same SSR cookie handling with a short JWT lifetime on an isolated project. The proxy preserves Auth cookie mutations when it redirects an unauthorized protected page request. Server layouts and actions still verify identity.

The [core readiness report](CORE_READINESS.md) describes the accounting and eligibility boundaries that Phase 3 must retain.

## Phase 3.1

Authenticated callers use the analytics server data access layer, which reads a single bounded snapshot through an owner-scoped security-invoker RPC. The journal snapshot includes ordered current trades, rule membership, immutable version definitions and target outcomes. The account snapshot uses one account's posting sequence and a preceding balance for date-scoped calculations. The pure Decimal.js engine reduces these inputs to journal metrics, deterministic groups and account series. It samples series points after calculating extrema. Future screens should use the existing engine to keep formulas and eligibility consistent. See the [analytics contract](ANALYTICS_SPECIFICATION.md).

## Phase 3.2

The Overview page authenticates in a server-only data access layer, loads owner-scoped filter metadata and validates URL parameters before requesting analytics. It composes KPIs, full-series drawdown details, the bounded strategy overview and eight recent positions from one journal snapshot. Only an individual account selection requests a ledger snapshot. Both reads retain independent statement snapshots. The dashboard route is dynamic and inherits private no-store rendering from the authenticated layout.

The filtered Journal route reuses the Overview scope parser and snapshot ordering for bounded 30-row projection pages. The ordinary Journal routes and search remain available. Native Canvas draws the sampled series from a small client view model. Native controls provide chart selection and keyboard access with text, exact point values and endpoints. The page uses existing typography and layout tokens, wraps controls at narrow widths and stacks labelled data cells into rows on tablet and mobile.

## Phase 3.3

Strategy Lab composes a single authorized journal snapshot into a selected research view. It groups observed canonical selections, indexes rule eligibility by historical version, and ranks complete eligible groups before returning a bounded page. The Explorer and version comparator can read immutable owner-scoped metadata through existing RLS. Drill-down uses the same canonical snapshot order and the matching predicate of its parent group. See the [Strategy Lab specification](STRATEGY_LAB.md).

## Phase 3.4

Advanced Analytics verifies identity and reuses the authenticated Dashboard scope reader. Each view composes one journal snapshot. The build reuses exact-decimal metrics, rank ordering, canonical drill-down and historical rule matching. The incremental RPC extends targets inside the same statement snapshot. Advanced Analytics uses zero ledger queries. Only bounded chart props go to the cumulative chart client. The heatmap, comparisons and observed group rows render on the server. See the [Advanced Analytics specification](ADVANCED_ANALYTICS.md).

## Phase 3.5

Backtesting Workspace uses the regular Journal editor and one account per research project. Project metadata and opening ledger creation share a transaction. The quick-entry RPC verifies account type, lifecycle, project revision and expected balance within the transaction, then calls canonical trade preparation and settlement. Fixed USD and percentage risk share the same journal risk and result contracts. Overview uses separate journal and ledger snapshots, testing days use the journal only, and comparisons read separate single-account reports. See the [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md).

## Planned boundaries

Supabase PostgreSQL stores tenant data and auditable versions. Private Supabase Storage buckets with owner-scoped policies will hold future screenshots. Vercel is the planned deployment target. Snapshot versioned rules in trades and keep portions subordinate to a single trade. Make balance and journal mutations transactional. Strategy Lab uses deterministic aggregations from eligible closed trades and returns denominators alongside statistics. Keep image processing, import adapters and billing outside the journal's core financial logic.
