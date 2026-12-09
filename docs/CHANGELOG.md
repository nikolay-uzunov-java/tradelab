# Changelog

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
