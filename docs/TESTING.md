# Testing TradeLab

## Phase 4.3 CSV export

The CSV acceptance test requires Python 3 on PATH (`python` on Windows or `python3` on Linux). Run `npm.cmd run test:e2e` with Docker running. Chromium downloads each of the five reports with both delimiters. Python's standard CSV reader checks the actual bytes, including quoted separators, Unicode, formula guards and embedded line breaks. After every download the test compares all 15 portable business collections to the pre-export snapshot. The four-position reference checks $309.50 net, $1,309.50 ending balance, 75% wins, 7.19 profit factor, $77.38 expectancy, $3.00 costs and $50.00 maximum posted trading drawdown.

Run `npm.cmd run benchmark:csv` separately with Docker Desktop running. The Ubuntu push job on the CSV branch repeats these measurements. The browser test captures Settings at 1440, 768 and 375 pixels in `test-results/csv`. Only the three synthetic PNG files are uploaded for seven days on success. The session gate checks rejection of the CSV download after access expiration and revocation. The portability fixture also compares legacy journal entries, exact percentage risk and Backtesting results across CSV and JSON.

Run `npm.cmd run test:races` to repeat the two-session CSV consistency check alongside the existing financial races. The CSV branch push also runs this gate. A concurrent trade correction can appear in the export in full or be absent in full. Partial changes across the journal, posted P&L and current balance fail the test.

Run `npm.cmd run test:unit` for formatting and scope validation. With Docker Desktop running, `npm.cmd run test:all` exercises `csv_export.sql` on clean and upgraded fixtures, real Supabase ownership, ledger reconciliation, reports beyond a single journal page, and actual browser downloads at responsive widths. `npm.cmd run test:session` checks the existing session lifecycle. Use synthetic data only. Chromium deletes its downloaded files in a finally block. See [CSV reports](CSV_EXPORT.md) for sizing and spreadsheet import guidance.

## Phase 4.2 JSON restore

Start Docker Desktop with Linux containers. Run `npm.cmd run test:all`, `npm.cmd run test:session`, `npm.cmd run test:races`, `npm.cmd run benchmark:restore` and `npm.cmd audit` sequentially. Use npm on Linux. The guarded runner reads the disposable database's private signing key in memory. Never supply a hosted key or user archive. The feature branch push workflow also runs races and the benchmark on an isolated Ubuntu runner.

The SQL package runs after clean installation and populated upgrade. Test malformed files, re-signed financial alterations and receipt rollback. API tests restore the same source into separate owners and compare all 15 sections, including nested UUIDs, then exercise ordinary writes. Chromium tests preview and restore actual downloads, check confirmation and eligibility and visit financial screens before and after. Keep temporary downloads out of reports and delete them immediately after reading. The branch CI retains only synthetic Settings screenshots for seven days on success. See [JSON restore](JSON_RESTORE.md) for benchmark methodology and the disposable hosted checklist.

The populated-upgrade check in `supabase/tests/restore_upgrade.sql` sends the v1 export of a migrated pre-ledger trade through the real upload validator and ID mapping. It reconstructs a second owner within a rolled-back SQL test and compares all 15 re-exported collections with the remapped source, including the $250.75 migration adjustment and $1,550.75 closing balance.

The API fixture swaps the two equal $20 credits on the original account of a transferred trade. It checks rejection by the file validator and, independently, rollback of the server-signed invalid payload before receipt completion. Chromium repeats the original confirmed HTTP request after success and checks the receipt and full re-export for duplicates.

## Phase 4.1 JSON export

With Docker running, run `npm.cmd run test:all`, `npm.cmd run test:session`, `npm.cmd run test:races`, `npm.cmd audit` and `npm.cmd run benchmark:backup` sequentially. On Linux use npm. The benchmark is separate from CI. Only the guarded runner may seed synthetic data.

The upgrade suite verifies a pre-ledger trade through SQL and the Node archive validator. API tests use ordinary sessions for ownership, overlapping edits, legacy settlement, strategy publication and exact decimal checks. Chromium downloads and parses the actual file, deletes temporary downloads in a finally block and checks expired sessions in the separate session suite. Local Settings screenshots use disposable fixture counts only under `test-results/backup`. Never attach an archive, network capture, cookie or raw RPC response to CI artifacts. See [JSON backup](JSON_BACKUP.md).

## Phase 3.7 release checks

Run `npm.cmd run test:all`, `npm.cmd run test:session`, `npm.cmd run test:races`, `npm.cmd run test:navigation`, `npm.cmd run benchmark:release` and `npm.cmd audit` sequentially. On Linux use npm. Docker must be running. Never run the SQL fixtures directly against a linked or hosted database.

The upgrade suite applies the new compact functions after the populated calendar upgrade, checks permissions and tests binary JSONB at the 32 MiB boundary. A separate disposable legacy user permits explicit settlement without mutating the shared Dashboard fixture. The research tests compare both wire formats under ordinary authentication, reconcile journal and ledger values and check route transitions after edits. The navigation command runs the original Calendar activity regression ten times without retries. The release benchmark is separate from CI. It verifies both count ceilings and produces aggregate timings and query plans. See [analytics readiness](ANALYTICS_READINESS.md).

## Phase 3.6 calendar checks

`npm.cmd run test:all` includes the December 2026 reference in Vitest, rolled-back PostgreSQL, authenticated PostgREST and Chromium. It checks populated upgrades, fixed and percentage risk, posting dates, partial exits, filtered journal membership, account isolation, lifecycle controls and widths of 1440, 768 and 375 pixels. Local synthetic screenshots go to ignored `test-results/calendar/` outside CI. No hosted credentials are needed.

Run `npm.cmd run benchmark:calendar` separately with Docker running and no competing disposable stack. See the [calendar guide](TRADING_CALENDAR.md) for measurements and the owner-approved hosted smoke checklist.

The suites exercise three boundaries. Vitest tests validation, exact decimals and isolated action behavior, including existing Auth mocks. The database suite applies every migration to a fresh Supabase Docker project and runs strategy and ledger SQL checks plus two-connection races for strategy publishing and account withdrawals. A second disposable database exercises the original account, journal and trade-management checks on their Phase 2.3 schema, including the upgrade of a populated Phase 2.2 trade. It then applies the ledger migration to a $1,000 opening balance with $1,250.75 current balance, adds a historical template and settles a legacy trade before applying the retry and journal paging migrations. It verifies the immutable revision, template, exact rule membership, ledger and idempotent write after the upgrade. The integration and Playwright projects use real local Supabase Auth, PostgREST, PostgreSQL and Mailpit.

## Windows and Linux setup

Use Node.js 22.23.2, npm 10.9.8 and Python 3. Start Docker Desktop in Linux container mode on Windows. The test scripts start and stop Supabase services after the Docker engine is running. On Linux, use a local Docker Engine with access to its socket. Docker must have free ports 56420, 56421, 56422, 56424 and 56430. Supabase CLI is a pinned development dependency. From the repository root:

```powershell
npm.cmd ci
npx.cmd playwright install chromium
npm.cmd run test:all
```

On Linux the commands are `npm ci`, `npx playwright install --with-deps chromium` and `npm run test:all`. A cold start may take several minutes while Docker downloads Supabase images.

## Commands

| Command | Scope |
| --- | --- |
| `npm run test:unit` | Vitest only. Docker and browser are optional. |
| `npm run test:db` | All migrations, SQL regressions, sequential trade and ledger upgrades, and two-connection concurrency checks. |
| `npm run test:integration` | Ordinary authenticated Supabase API sessions, Mailpit and real RLS. |
| `npm run test:e2e` | Headless Chromium against the isolated production build and real services. |
| `npm run test:e2e:headed` | Same browser scenarios with a visible Chromium window. |
| `npm run test:all` | Lint, typecheck, unit tests, production build and the standard Docker-backed suites using one stack. |
| `npm run test:session` | Chromium with real short-lived Auth JWTs in a new disposable stack. Also runs in CI. |
| `npm run test:races` | Six high-risk API scenarios repeated three times with separate real sessions and fresh fixtures. |
| `npm run benchmark:core` | Synthetic 100, 1,000 and 10,000 trade SQL benchmark and plans. |
| `npm run benchmark:core -- --before-journal-page` | Same benchmark on the previous journal design in a disposable stack. |

## Isolation and fixtures

Each Docker-backed run validates that Docker uses a local Unix socket or Windows named pipe and that the test ports are free. It copies only migrations and email templates into a fresh OS temporary workspace marked with a unique project ID. The runner verifies the project and marker before startup, running SQL or cleanup. It checks all returned endpoints and confirms Docker binds PostgreSQL, the API and Mailpit exclusively to their assigned loopback ports on the disposable network. It stops only that project and removes only its disposable data. A conflicting port or invalid endpoint fails the run before seeding. No hosted project is linked, and no database reset is issued against an existing project.

The runner does not copy or modify the owner's `.env.local`. Browser tests build a separate copy of the app using the local project URL and publishable key. The runner checks that local Auth delivers the configured confirmation link to a disposable readiness recipient before starting API or browser scenarios. Normal test access uses per-scenario users registered and confirmed through real Auth and Mailpit, with separate client sessions and browser contexts. IDs and local credentials exist only at runtime. Database regression SQL uses the isolated container's local administrator, while integration and browser assertions use ordinary credentials. The app receives no service-role key, SMTP secret or database password.

## Failures and regressions

Each suite prints elapsed times and Playwright prints test counts and failure source locations. Inspect `playwright-report/safe/` for the HTML summary, sanitized step trace and masked screenshots. Raw browser recording is disabled because it can include cookies, request bodies and email token URLs. Playwright's automatic failure context and temporary screenshots stay in the verified temporary test workspace, which is cleaned with the stack. Only the safe reporter's output stays in the worktree. The uploaded step trace records categories, timing and status without actions' argument values. Run headed mode to diagnose UI timing and inspect the assertion at the reported source. If an interrupted Docker cleanup fails, the runner prints the generated project ID so that only that test project's containers can be inspected.

Add fast Vitest coverage for pure calculations and validation. Put table constraints, rollback and transaction behavior in the disposable SQL or concurrency suite. Use ordinary clients for RLS and API regressions. Use browser tests for user workflows, with fixed expected amounts independent of production calculations. Give fixtures a stable scenario-specific label and wait for visible outcomes or Mailpit polling rather than arbitrary delays. Every new feature must include appropriate automated regression coverage.

## CI and hosted smoke checks

GitHub Actions runs lint, typecheck, Vitest, production build, database, integration and Chromium checks on pushes and pull requests. The Ubuntu 24.04 runner starts an ephemeral Supabase environment. The workflow pins the runner image family so Chromium's system packages stay consistent across pushes and pull requests. Only safe diagnostic artifacts are uploaded on failure. CI uses no hosted Supabase credentials and deploys nothing.

Hosted smoke checks remain useful after an approved migration or provider configuration change. Verify real email deliverability, the production-like SMTP IP authorization policy and callback URLs, and one representative journal write with a dedicated test account. The project owner previously reported successful hosted Phase 2.2 migration and manual verification of single and two target trades, historical versions, fees, commissions, timeframes and duration. Brevo support ticket #5722478 remains outstanding for production.

The ledger API suite uses ordinary JWTs and separate authenticated clients for account-lock races. It verifies repeat deposits and trades, competing withdrawals, opposing transfers, rollback on destination overflow, negative balances and direct-write rejection. Browser checks cover fresh account defaults, settlement, correction, reversals, adjustments and date/type filters across viewport sizes. The SQL suite verifies every step of the reference chain, zero-P&L behavior and the sum of ledger amounts against the balance cache.

## Approved hosted Balance Ledger smoke test

1. After owner approval and before applying the migration, record the initial and current balances of a dedicated development account and the P&L of one old trade that is known to be unposted. Verify the migration history and take the normal development backup.
2. Apply only the reviewed Phase 2.4 migration to the approved development project. Check the original account amounts and historical trade revisions. Confirm the ledger shows a separate migration adjustment where balances differ and the old trade reads **Legacy unsettled**.
3. In a separate test account, open at $1,000, deposit $500, record $150 net P&L, edit to $196.75, delete, restore, record a $50 loss and withdraw $150. Compare the history's ending balance of $1,496.75 with the account summary. Verify one revision or movement per operation.
4. Only for the old trade known to be unposted, confirm and settle. Verify the revision and the single new ledger movement. Confirm another user cannot load that account's history. Use the supported correction workflow for any test records that need reversal.

## Phase 2.6 checks

Run the extended commands separately so their fixed loopback ports do not overlap. The session command sets a 45-second JWT lifetime only in its disposable configuration. It waits for the expiry embedded in two real issued access tokens, then verifies renewal for an active session and login redirection for a revoked one. Normal application and hosted expiry settings stay in place.

The benchmark uses two ordinary database role contexts for tenant-shaped synthetic fixtures. A privileged local container connection installs only the disposable fixtures and enables nested plan diagnostics. The measured SQL runs under the authenticated role with owner claims. For methodology and observed values see the [core readiness report](CORE_READINESS.md).

## Trade template coverage

The SQL suite checks exact decimal precision, immutable strategy references, duplicate request replay, write rollback, owner isolation and the absence of trade and ledger writes during template management. API tests add concurrent edits with independent authenticated clients, filtering and stable pagination. The ledger replay regression races 32 pairs of identical journal requests alongside distinct trades, checking successful replies, exact movement counts and the reconciled balance. Browser tests cover creation, duplication, deletion, rule remapping across versions, protection for unsaved drafts, inline capture and capture from an active trade. The independent financial regression starts from a refreshed $1,500 balance with saved 5% risk and verifies $75 risk, $225 net P&L at 3R and a final $1,725 balance.

## Approved hosted trade template smoke test

1. After owner approval and review of migration history, apply `202612100005_trade_templates.sql` followed by `202612100006_trade_record_retry.sql` to the approved development project. Use a dedicated test user and USD account. Save a single-target preset with 5% risk at 3R while the account has $1,000.
2. Record a $500 deposit and change the account default risk to 2%. Load the preset. Verify $1,500 historical balance, $75 monetary risk and a blank exit outcome. Verify 2% is applied only through the explicit default-risk action. Return to the saved 5% before recording.
3. Choose Take Profit and record the completed trade at zero costs. Verify $225 net P&L and $1,725 current balance. Capture a template from this trade and verify a reloaded draft has blank outcomes, prices and notes. Confirm one settlement movement for the trade.
4. Publish a new strategy version with a renamed, removed and new rule. Verify the preset remains on its saved version, retained selections match stable IDs, and new rules stay unselected when switching. Archive the strategy and verify access to the saved version. Use a second dedicated user to confirm the template is private.

## Phase 3.1 analytics checks

`npm.cmd run test:all` runs independent expected-value analytics fixtures in Vitest, fresh and populated-upgrade PostgreSQL checks and real authenticated PostgREST regressions. The existing Chromium suite remains the browser regression gate. Run `npm.cmd run test:session`, `npm.cmd run test:races` and `npm.cmd run benchmark:analytics` separately. The benchmark requires the same local Docker Desktop setup. It uses a fresh verified disposable project and 100, 1,000 and 10,000 synthetic trades across two owners. The runner reports PostgreSQL result size and execution percentiles, actual nested query plans on the largest dataset, and Node.js engine calculation times with response sizes. Use the [analytics specification](ANALYTICS_SPECIFICATION.md) for fixture definitions and methodology. Hosted smoke checks for the analytics migration require separate owner approval.

## Phase 3.2 Dashboard checks

`npm.cmd run test:all` verifies filter validation, desktop/tablet/mobile layouts, keyboard chart controls, both independent financial fixtures, scoped detail navigation and owner isolation. The legacy fixture signs up a disposable user and uses a guarded PostgreSQL transaction to insert one representative pre-ledger trade and one normally settled trade. Browser access uses that user's ordinary credentials. The fixture exists only in the throwaway test stack. A successful local Chromium run writes three synthetic screenshots under `test-results/dashboard/`. CI keeps the existing sanitized failure reporter and omits the successful screenshots.

`npm.cmd run benchmark:analytics` now measures Overview composition for one account and for an account-type scope separately. Run it outside the normal regression suite. The benchmark records SQL snapshot and metadata sizes, computation median and p95, and computed view-model bytes for 100, 1,000 and 10,000 seeded trades. The measured timings exclude network and browser rendering. See the [analytics specification](ANALYTICS_SPECIFICATION.md#phase-32-dashboard).

## Phase 3.3 Strategy Lab checks

The reference strategy uses independent expected values for six positions over two versions. Vitest verifies matching, rankings and bounded drill-downs. The isolated API and Chromium suites verify the authenticated data path, version selection, historical exclusions and owner isolation. Chromium creates local responsive screenshots under the ignored `test-results/strategy-lab/` directory. Run `npm.cmd run benchmark:strategy-lab` separately to seed and measure realistic and stress distributions in a disposable Supabase stack.

## Phase 3.4 Advanced Analytics checks

`npm.cmd run test:all` covers the independent six-position fixture, exit decimal strings on fresh and populated installations, rule and interval eligibility, full-population ranking, scoped membership, and real Auth, PostgreSQL and Chromium scenarios. Local Chromium screenshots at 1440, 768 and 375 pixels are written under the ignored `test-results/advanced-analytics/` directory. Run `npm.cmd run benchmark:advanced-analytics` separately with Docker Desktop running. The benchmark uses only the guarded disposable Supabase project. See the [methodology and results](ADVANCED_ANALYTICS.md#benchmark-methodology).

After separate owner approval to apply the read-only migration to a development project, verify an owned account and archived strategy with existing one- and two-target trades. Compare the target detail with the existing journal exit record. Verify a timeframe pair and combined drill-down with identical filters and a second user's denied scope. Keep hosted configuration and production email security under the existing approval process.

## Phase 3.5 Backtesting checks

`npm.cmd run test:all` covers the fresh and populated migrations, fixed-risk constraints, daily groups, PostgreSQL and ordinary authenticated account isolation, stale revisions and balances, exact replay, ledger reconciliation and Chromium project workflows. `npm.cmd run test:races` repeats the competing project creation and quick-entry fixture across separate sessions. `npm.cmd run benchmark:backtesting` uses disposable SQL fixtures and reports SQL, composition and payload measurements separately. Local browser screenshots are written to the ignored `test-results/backtesting/` directory.

After separate owner approval for hosted development, confirm that existing Backtesting accounts remain standalone. Create an isolated research project, record a fixed-risk position and a percentage-risk partial exit, compare their stored risk and journal P&L with the account ledger, then verify archive and restore with a second user. Use the existing app configuration and preserve the hosted email settings. See the [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md).
