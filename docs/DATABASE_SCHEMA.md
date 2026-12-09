# Database schema

The Phase 1 migration runs in a transaction.

| Object | Purpose |
| --- | --- |
| `profiles` | One row per Supabase Auth user. Auth signup creates the row through a restricted trigger. Existing users are backfilled. |
| `trading_accounts` | Owner, type, name, USD currency, initial and current `numeric(18,2)` balances, `numeric(15,12)` risk percent, and creation timestamp. |
| `trading_account_details` | Security-invoker read view returning exact decimal strings under the caller's RLS policies. |

Accounts have a unique `(user_id, id)` key. The owner defaults to `auth.uid()` and references the owner's profile. Authenticated users can read their rows and write only account business columns. RLS additionally checks row ownership for reads, inserts and updates. Profile creation and cascades are database-managed. Account deletion has no client grant. Blank names, unsupported types, non-USD currency and out-of-range values are constrained in PostgreSQL.

Future user-owned foreign keys must include the same owner column on both ends. Enable RLS and explicitly grant each operation for every new user-owned table. Planned relations cover account cash movements, strategy and rule versions, trades, selected rules, partial exits, trade revisions, templates and screenshot metadata. Backups and imports must validate ownership and restore references transactionally.

Password changes and recovery are handled by Supabase Auth. The application stores no passwords or recovery tokens in its tables. Risk display formatting leaves the stored numeric precision intact.
