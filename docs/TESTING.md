# Testing TradeLab

The suites exercise three boundaries. Vitest tests validation, exact decimals and isolated action behavior, including existing Auth mocks. The database suite applies every migration to a fresh Supabase Docker project and runs strategy and ledger SQL checks plus two-connection races for strategy publishing and account withdrawals. A second disposable database exercises the original account, journal and trade-management checks on their Phase 2.3 schema, including the upgrade of a populated Phase 2.2 trade. It then applies the ledger migration to a $1,000 opening balance with $1,250.75 current balance and verifies the migrated movements, immutable revisions and explicit one-time settlement. The integration and Playwright projects use real local Supabase Auth, PostgREST, PostgreSQL and Mailpit.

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
| `npm run test:all` | Lint, typecheck, unit tests, production build and all Docker-backed suites using one stack. |

## Isolation and fixtures

Each Docker-backed run validates that Docker uses a local Unix socket or Windows named pipe and that the test ports are free. It copies only migrations and email templates into a fresh OS temporary workspace marked with a unique project ID. The runner verifies the project and marker before startup, running SQL or cleanup. It checks all returned endpoints and confirms Docker binds PostgreSQL, the API and Mailpit exclusively to their assigned loopback ports on the disposable network. It stops only that project and removes only its disposable data. A conflicting port or invalid endpoint fails the run before seeding. No hosted project is linked, and no database reset is issued against an existing project.

The runner does not copy or modify the owner's `.env.local`. Browser tests build a separate copy of the app using the local project URL and publishable key. Normal test access uses per-scenario users registered and confirmed through real Auth and Mailpit, with separate client sessions and browser contexts. IDs and local credentials exist only at runtime. Database regression SQL uses the isolated container's local administrator, while integration and browser assertions use ordinary credentials. The app receives no service-role key, SMTP secret or database password.

## Failures and regressions

Each suite prints elapsed times and Playwright prints test counts and failure source locations. Inspect `playwright-report/safe/` for the HTML summary, sanitized step trace and masked screenshots. Raw browser recording is disabled because it can include cookies, request bodies and email token URLs. The uploaded step trace records categories, timing and status without actions' argument values. Run headed mode to diagnose UI timing and inspect the assertion at the reported source. If an interrupted Docker cleanup fails, the runner prints the generated project ID so that only that test project's containers can be inspected.

Add fast Vitest coverage for pure calculations and validation. Put table constraints, rollback and transaction behavior in the disposable SQL or concurrency suite. Use ordinary clients for RLS and API regressions. Use browser tests for user workflows, with fixed expected amounts independent of production calculations. Give fixtures a stable scenario-specific label and wait for visible outcomes or Mailpit polling rather than arbitrary delays. Every new feature must include appropriate automated regression coverage.

## CI and hosted smoke checks

GitHub Actions runs lint, typecheck, Vitest, production build, database, integration and Chromium checks on pushes and pull requests. The Linux runner starts an ephemeral Supabase environment. Only safe diagnostic artifacts are uploaded on failure. CI uses no hosted Supabase credentials and deploys nothing.

Hosted smoke checks remain useful after an approved migration or provider configuration change. Verify real email deliverability, the production-like SMTP IP authorization policy and callback URLs, and one representative journal write with a dedicated test account. The project owner previously reported successful hosted Phase 2.2 migration and manual verification of single and two target trades, historical versions, fees, commissions, timeframes and duration. Brevo support ticket #5722478 remains outstanding for production.

The ledger API suite uses ordinary JWTs and separate authenticated clients for account-lock races. It verifies repeat deposits and trades, competing withdrawals, opposing transfers, rollback on destination overflow, negative balances and direct-write rejection. Browser checks cover fresh account defaults, settlement, correction, reversals, adjustments and date/type filters across viewport sizes. The SQL suite verifies every step of the reference chain, zero-P&L behavior and the sum of ledger amounts against the balance cache.

## Approved hosted Balance Ledger smoke test

1. After owner approval and before applying the migration, record the initial and current balances of a dedicated development account and the P&L of one old trade that is known to be unposted. Verify the migration history and take the normal development backup.
2. Apply only the reviewed Phase 2.4 migration to the approved development project. Check the original account amounts and historical trade revisions. Confirm the ledger shows a separate migration adjustment where balances differ and the old trade reads **Legacy unsettled**.
3. In a separate test account, open at $1,000, deposit $500, record $150 net P&L, edit to $196.75, delete, restore, record a $50 loss and withdraw $150. Compare the history's ending balance of $1,496.75 with the account summary. Verify one revision or movement per operation.
4. Only for the old trade known to be unposted, confirm and settle. Verify the revision and the single new ledger movement. Confirm another user cannot load that account's history. Use the supported correction workflow for any test records that need reversal.
