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

## Supabase setup

1. Copy `.env.example` to `.env.local`. Set the project URL, its `sb_publishable_` key, and the canonical `APP_URL`. Leave `.env.local` absent for offline checks. This application accepts the modern publishable key format.
2. Use a disposable Supabase development environment. Apply the migration in `supabase/migrations` to that environment before signing up. The migration expects Supabase Auth and PostgreSQL 15 or newer.
3. Enable email confirmation and set the Auth Site URL to the application's base URL. Set the **Confirm signup** email link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`. For local tests use your development email inbox.
4. Register, confirm, sign in, create and edit a trading account, then sign out. Repeat with another user to verify that each sees only their own accounts.

The optional RLS smoke test in `supabase/tests/accounts.sql` expects the migration to be installed in an isolated development database. It rolls back its fixture rows.

No hosted migration or Vercel deployment is part of Phase 1. Never place service-role credentials or database passwords in public configuration.

## Permanent documentation

- [Product specification](docs/PRODUCT_SPECIFICATION.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database schema](docs/DATABASE_SCHEMA.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](docs/CHANGELOG.md)
