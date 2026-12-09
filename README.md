# TradeLab

Trading Journal & Strategy Optimization Platform.

Phase 1 provides an authenticated workspace for creating and editing USD trading accounts, plus an empty overview.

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

## GitHub and Vercel integration

The Supabase GitHub integration uses the repository root and `supabase/migrations`. This repo includes Supabase CLI configuration with seeding disabled. Leave **Automatic branching** and **Deploy to production** disabled during Phase 1 review. When preview migrations are explicitly approved, connect this repository in the development project's GitHub integration and enable branching only for the intended test environment. Check the target's migration history first. Keep production auto-deploy disabled during integration testing.

The application uses the Vercel Next.js preset and Node.js 22.x. Before an approved preview deployment, set the two public variables at build time for that environment and set the matching Supabase Auth Site URL. Keep the application and Auth confirmation host on HTTPS outside local development.

## Permanent documentation

- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](docs/CHANGELOG.md)
