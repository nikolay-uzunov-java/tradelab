# Architecture

## Phase 1

Next.js App Router, React, strict TypeScript and Tailwind CSS implement the workspace. ESLint and Vitest run independently of the production build. Keep financial input and database decoding in decimal strings and use decimal.js for calculations. The current balance is editable in Phase 1. A transaction ledger will take over balance calculation once deposits, withdrawals and settlements exist.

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

## Planned boundaries

Supabase PostgreSQL stores tenant data and auditable versions. Private Supabase Storage buckets with owner-scoped policies will hold future screenshots. Vercel is the planned deployment target. Snapshot versioned rules in trades and keep portions subordinate to a single trade. Make balance and journal mutations transactional. Strategy Lab uses deterministic aggregations from eligible closed trades and returns denominators alongside statistics. Keep image processing, import adapters and billing outside the journal's core financial logic.
