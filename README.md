# TradeLab

Phase 4.3 adds [CSV reports](docs/CSV_EXPORT.md) under **Settings → Data and Backup** and on the corresponding report pages. Apply `202612220002_csv_export.sql` locally after the restore migrations. Use CSV for analysis and JSON for backup and restore.

Phase 4.1 adds **Settings → Data and Backup**. Apply the local migration `202612180001_json_backup.sql` after compact analytics. Preview counts or download the complete, unencrypted JSON v1 file. Store it privately. See [JSON backup](docs/JSON_BACKUP.md) for the schema, limits, verification and isolated benchmark.

Phase 4.2 adds **Restore from Backup** for an empty signed-in workspace only. Local setup requires `202612210001_json_restore.sql`, then `202612220001_restore_posting_order.sql` and the matching server-only `TRADELAB_RESTORE_SECRET`. Follow [JSON restore](docs/JSON_RESTORE.md) before use. Validate the original v1 file, review all counts and balances, then explicitly confirm. Restore supports up to 48 MiB and 180,000 records. Larger exports cannot currently be restored here. No merge or destructive replacement is available.

Phase 3.7 uses compact, owner-scoped analytics reads across Overview, research, Backtesting and Calendar. The application requires `202612170001_compact_analytics.sql` after the Calendar migration. The previous RPCs remain available. See [analytics readiness](docs/ANALYTICS_READINESS.md) for the financial checks, local benchmarks and outstanding verification.

Trading Journal & Strategy Optimization Platform.

Phase 1 provides an authenticated workspace for creating and editing USD trading accounts, plus an empty overview.

Phase 2.1 adds Strategy Builder. Create and duplicate strategies, maintain ordered rules, inspect historical versions, and archive or restore strategies. New users begin with an empty list. Public hosting is deferred until the core product is developed and tested locally.

Phase 2.2 adds manual recording and read-only viewing of completed positions. The journal includes historical strategy versions, fulfilled rules, one or two realized exits, precise financial results and UTC timing. Recording a trade stores a calculated closing balance for reference.

Phase 2.3 adds trade editing, soft deletion and restoration, immutable revision history, and URL-based journal search, filters, sorting and pagination. Editing preserves historical balance and risk unless the user explicitly loads account defaults.

Open **Calendar** to reconcile historical positions by month, clipped week and day. Select one account to inspect its separate UTC ledger activity. The [Trading Calendar guide](docs/TRADING_CALENDAR.md) covers filters, the read-only migration, benchmarks and smoke checks.

## Windows development

Use Node.js 22.23.2 and npm 10.9.8. In IntelliJ IDEA, select the Node 22 installation as the project runtime. From PowerShell:

```powershell
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run lint
npm.cmd run type-check
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

Open http://localhost:3000. The checks run without Supabase credentials. Authentication requires the configuration below.

## Automated verification

Run `npm.cmd run test:unit` for fast tests or start Docker Desktop and run `npm.cmd run test:all` for migrations, real Supabase API integration and Chromium workflows. The [testing guide](docs/TESTING.md) covers Windows and Linux setup, isolation, CI and failure reports.

## Core integration review

See the [core readiness report](docs/CORE_READINESS.md) for the coverage matrix, financial reconciliation, security review, measured SQL latency and Phase 3 data decisions. Use `npm.cmd run test:races`, `npm.cmd run test:session` and `npm.cmd run benchmark:core` for the separate local checks.

## Supabase integration testing

Use a dedicated development Supabase environment. The two application variables in `.env.local` are:

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
```

Copy `.env.example` and replace its placeholders with values from the development project's Connect or API Keys screen. Use the modern `sb_publishable_` key. For a CLI stack, use its local API URL and publishable key. Keep all privileged credentials outside application configuration.

1. For a fresh local CLI stack, start Docker, set `$env:SUPABASE_AUTH_SITE_URL = "http://localhost:3000"` in PowerShell, and run `supabase start` from the repository root to apply `supabase/migrations`. For an approved hosted development target, review migration history and provision the schema there as a separate task. PostgreSQL 15 or newer and Supabase Auth are required.
2. In Authentication, enable the Email provider, email signup and **Confirm email**. Disable anonymous sign-ins. Set the Auth minimum password length to 12.
3. In Authentication → URL Configuration, set **Site URL** to `http://localhost:3000` for local browser testing, or to the exact HTTPS URL of the integration application. The confirmation link uses that setting. No wildcard redirect is required.
4. In Authentication → Email Templates → **Confirm signup**, set the link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&amp;type=email` in HTML. The local CLI configuration already supplies this template and enables confirmations. Open the local email inbox URL printed by `supabase status`. For hosted development, use an inbox allowed by the project's mail provider.
5. Register and check that unconfirmed sign-in fails. Open the link, then click **Confirm email**. Verify that repeating the link fails after submission. Sign out and sign back in. With two separate users, create and edit accounts and verify tenant isolation.
6. Run `supabase/tests/accounts.sql` as a database administrator only on the isolated test database. It rolls back fixture data.

## Password recovery and password changes

In the hosted development Supabase project, keep the Email provider, email signup and **Confirm email** enabled, with anonymous sign-ins disabled. Set the minimum password length to 12 in the Email provider. Set **Authentication → URL Configuration → Site URL** to the exact TradeLab origin for that project. In **Authentication → Email Templates → Reset password**, paste the HTML from `supabase/templates/recovery.html`, or use this link in the template:

```html
<a href="{{ .SiteURL }}/reset-password?token_hash={{ .TokenHash }}&amp;type=recovery">Open password reset page</a>
```

Keep **Confirm signup** configured with the confirmation link above. Both templates use the Site URL. No wildcard redirect or extra application environment variable is needed. Disable transactional click tracking for these links so the provider does not rewrite, store or pre-follow credential URLs. Supabase supports recent-login checks for password changes. TradeLab reauthenticates with the current password and passes it to Supabase during the authenticated change. Verify the hosted project's password policy with both flows before changing any provider settings.

The reset page only consumes a recovery token when the new password is submitted. The limited-lifetime Auth session used by the app stays in server memory for that request. Successful changes trigger global refresh-session revocation and direct the user back to sign in. Previously issued access tokens can remain valid until expiry.

### Manual integration checklist

- Register with mismatched and matching passwords. Verify that signup confirmation still works after opening the link without submitting, then reject consumed and expired links.
- Request recovery for both an existing and a fresh email. Confirm equivalent UI messages. Use the actual mailbox to verify delivery and the exact callback host. Open and reload the link before submitting. Test mismatched passwords, a successful reset, and expired, reused and malformed links. Confirm the old password fails and the new password works. Test an unsolicited `next` query parameter and verify the app remains on its own origin.
- In Settings, verify that a wrong current password and mismatched new passwords fail. Test a valid change, re-login, sign-out and refresh-session invalidation from a second browser. Verify that unauthenticated requests to Settings and Accounts redirect to login.
- Verify account creation, validation and editing at desktop, tablet and mobile widths. Check that `2.500000000000` displays as `2.5` and that all meaningful risk digits and USD cents round-trip.
- Verify tenant isolation using two dedicated test users. Run automated SQL checks only in a disposable database.

### Brevo SMTP error 525

The project owner reported registration initially failed with `525 5.7.1 Unauthorized IP address`. In Brevo, open **Settings → Security → Authorized IPs** and review **Unauthorized IP addresses**. Correlate the source IP and timestamp with the Supabase Auth SMTP error and confirm that the egress address is trusted. The owner authorized the detected SMTP source while keeping IP protection enabled, then confirmed delivery. Retest signup and password recovery after any egress change.

An observed Supabase SMTP egress address may change. Confirm the provider's egress guarantees for production, monitor delivery and IP blocks, and keep the authorization list limited to verified sources. Brevo shares its authorized IP list across API and SMTP keys. Keep SMTP credentials in the Supabase dashboard, use separate test and production credentials, and use authenticated sender domains.

- [Brevo SMTP troubleshooting](https://help.brevo.com/hc/en-us/articles/115000188150-Troubleshooting-Issues-with-Brevo-SMTP)
- [Brevo IP authorization](https://help.brevo.com/hc/en-us/articles/5740111683858-Authorize-and-block-IP-addresses-for-API-and-SMTP-security)
- [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

### Owner-reported hosted verification

The project owner verified the local Next.js app against hosted Supabase, including the migration, registration, authenticated dashboard, Brevo SMTP after authorization, account creation and editing, automatic current balance initialization, decimal persistence, multiple accounts and persistence across sign-out and sign-in. The owner also confirmed RLS on both tables, all four policies, and two-way cross-user SELECT and UPDATE isolation including reads through the security-invoker view.

## Strategy Builder integration

Apply `supabase/migrations/202612100001_strategy_builder.sql` after the Phase 1 migration in an isolated Supabase database. The local Supabase CLI applies pending migrations on a fresh stack. For an existing isolated local stack, run `supabase migration up --local` from the repository root. Applying this migration to the hosted development project requires owner approval. The existing public Supabase environment variables are sufficient.

Run `supabase/tests/accounts.sql` and `supabase/tests/strategies.sql` as a database administrator on a disposable database. Run `python supabase/tests/strategy_concurrency.py --port <local-port> --user <local-admin> --database <local-db>` with local PostgreSQL connection credentials and `psql` on PATH. The concurrency test uses separate sessions on loopback.

For manual integration, create a strategy with two rules. Reorder and change one, remove the other, add a new rule, and save. Inspect both versions and save an unchanged edit. Check concurrent edits from two tabs, then duplicate, archive and restore the strategy. Repeat with a second user and confirm neither user can see or change the other's strategies. Brevo ticket #5722478 remains open as a production email-security requirement.

## Trading Journal integration before the ledger

In an isolated local stack apply `supabase/migrations/202612100002_trading_journal.sql` after the Phase 1 and Strategy Builder migrations. Run `supabase/tests/trades.sql` as a database administrator only on the disposable database. The test rolls back its fixtures. Use the existing application environment variables. Applying migrations to a hosted project requires owner approval.

Manual checklist:

1. Create a USD account with a $1,000 current balance and 5% default risk. Create a strategy with two rules and publish a revised version. Check that the Journal is empty before recording a trade.
2. Select the account and confirm the prefilled values. Select the strategy and verify that the current version loads first. Switch to an older version and check the matching rule definitions. Record entries with none, some and all rules selected.
3. Record one exit at 3R and verify $150 net P&L without costs. Record 50% at 2.5R and 50% at 5.5R with $3.25 total fees and commissions. Verify $200 gross and $196.75 net. Confirm that each entry appears once and the account balance stays $1,000.
4. Test historical balance overrides, custom instruments and timeframes, custom R and outcome labels, invalid allocations, and matching UTC timestamps and duration. Check that a submitted draft survives a validation failure and an immediate second submit creates no extra row.
5. Check list and read-only details on desktop and mobile. Edit or archive the strategy and verify the saved trade still shows its original snapshot. Repeat with a second user and confirm neither account can read or attach the other's data.

## Trade Management smoke test before the ledger

After owner approval, apply `supabase/migrations/202612100003_trade_management.sql` to an approved development project. Check that a pre-existing journal position has revision 1 with its original timestamp and values. With a dedicated test user, edit an existing $150 trade into two 50% take profits at 2.5R and 5.5R with $3.25 total costs. Verify $196.75 current net P&L, the original $150 revision and an unchanged account balance. Repeat an unchanged save, try a stale edit from a second tab, then delete, find under Deleted trades and restore. Verify a combined date and computed-result filter and confirm a second user cannot read the trade or its revisions.

## Balance Ledger

Accounts shows opening and current USD balances, totals for deposits and withdrawals, net settled trading P&L, and separate migration and balance adjustments. Open **Financial history** for movements, date and type filters, and links to the related trade revisions. Deposits, withdrawals and adjustments are journal entries. Account settings allow changes to the name, type and default risk.

Migration `supabase/migrations/202612100004_balance_ledger.sql` preserves existing initial and current balances. Older trades remain legacy unsettled. Select **Settle legacy trade** on an active trade only after confirming its P&L was never included in the balance. New trades settle automatically. Their historical account snapshots are independent of the current balance.

Run `npm.cmd run test:all` for the isolated migration upgrade, SQL, real Supabase API and browser checks. Hosted application of the migration requires owner approval. After approval, the [hosted smoke checklist](docs/TESTING.md#approved-hosted-balance-ledger-smoke-test) covers the stored balance and legacy settlement separately.

## Trade templates

Use **Templates** to create, view, edit, duplicate or delete a named setup. Search by name, instrument or saved strategy name, or filter by account and strategy. Select **Use template** or load a template inside **New trade**. Save reusable configuration directly from the trade form or use **Save as template** on an active trade.

Loading fetches the latest actual account balance and keeps the saved risk percentage. Use **Load current account default risk** to replace the percentage explicitly. The exact strategy version remains selected even when archived or superseded. Switching versions keeps selected stable rule IDs that still exist and shows changed, removed and new rules.

The journal initializes the trade date to today (UTC), clears actual outcomes and starts fees, commissions and duration at zero. Choose every active exit outcome before recording. The existing journal transaction applies the completed trade to the ledger. Template operations leave trade history and account balances intact.

Run `npm.cmd run test:all` for the template SQL, real Supabase API and browser checks. Hosted application of `202612100005_trade_templates.sql` and `202612100006_trade_record_retry.sql` requires owner approval. Apply them in that order. Follow the [hosted template checklist](docs/TESTING.md#approved-hosted-trade-template-smoke-test) after approval.

## GitHub and Vercel integration

The Supabase GitHub integration uses the repository root and `supabase/migrations`. This repo includes Supabase CLI configuration with seeding disabled. Leave **Automatic branching** and **Deploy to production** disabled during Phase 1 review. When preview migrations are explicitly approved, connect this repository in the development project's GitHub integration and enable branching only for the intended test environment. Check the target's migration history first. Keep production auto-deploy disabled during integration testing.

The application uses the Vercel Next.js preset and Node.js 22.x. Before an approved preview deployment, set the two public variables at build time for that environment and set the matching Supabase Auth Site URL. Keep the application and Auth confirmation host on HTTPS outside local development.

## Analytics engine

Phase 3.1 adds read-only journal statistics, ledger-based account performance and deterministic strategy groupings. Application screens remain on the existing routes. Run `npm.cmd run benchmark:analytics` for the isolated synthetic baseline. The [analytics specification](docs/ANALYTICS_SPECIFICATION.md) defines eligibility, denominators, precision and ordering.

## Analytics Dashboard

Overview presents the journal metrics and individual account performance from the Phase 3.1 engine. Select an account or explicitly choose account types, apply a UTC period, and narrow the journal with trade filters. The realized account section uses the account and posting dates. The four performance views distinguish journal P&L, posted trading P&L, actual balance and the cash-flow-adjusted index. Strategy and recent-trade links retain the active journal scope. See the [analytics and dashboard specification](docs/ANALYTICS_SPECIFICATION.md#phase-32-dashboard).

## Strategy Lab

Choose a strategy and account scope to compare individual rules, observed exact combinations, selected rule counts and historical versions. Combination Explorer supports exact and contains matching, with a matching-position drill-down. See the [Strategy Lab specification](docs/STRATEGY_LAB.md).

## Advanced Analytics

Use **Advanced Analytics** to research historical trading conditions, planned and realized R, recorded partial exits, duration and observed combinations of up to three dimensions. Tables and timeframe cells open the exact matching positions. Apply `202612150001_analytics_target_details.sql` on an isolated local stack for detailed target averages. Run `npm.cmd run benchmark:advanced-analytics` separately from the normal suite. See the [Advanced Analytics specification](docs/ADVANCED_ANALYTICS.md).

## Backtesting Workspace

Open **Backtesting** for manual historical research. Create a project with a dedicated virtual account, exact strategy version and fixed-USD or percentage-risk defaults, or use an existing standalone Backtesting account. Quick trade entry checks the current balance before settling, and the workspace includes testing days, journal history, performance and comparisons. Run `npm.cmd run benchmark:backtesting` separately in the isolated test environment. See the [Backtesting Workspace specification](docs/BACKTESTING_WORKSPACE.md).

## Permanent documentation

- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](docs/CHANGELOG.md)
