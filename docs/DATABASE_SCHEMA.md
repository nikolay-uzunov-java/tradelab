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

## Strategy Builder

| Relation | Purpose |
| --- | --- |
| `strategies` | Stable UUID, owner, archive flag, timestamps and current version pointer. |
| `strategy_versions` | Immutable numbered strategy name and description snapshots. |
| `strategy_rules` | Stable rule identities scoped to an owner and strategy. |
| `strategy_version_rules` | Immutable rule definitions and order per version. |

The pointer to the current snapshot is a deferred composite foreign key. Version and rule associations always include `user_id` and `strategy_id`. All four tables have owner-only read RLS, and client roles have no direct DML grants. Explicitly granted write RPCs authenticate with `auth.uid()`, verify ownership, and use an empty search path. The row lock serializes publication and status changes. Identical normalized definitions reuse the existing version. Stale, different definitions fail. A failure during publication rolls back the version, new identities, rules and pointer change. The original snapshots remain accessible when rules are removed or strategies archived. Copies start at version 1 with fresh identities.

Future trades can reference `strategy_versions(user_id, strategy_id, version)`. Future fulfilled rules can reference `strategy_version_rules(user_id, strategy_id, version, rule_id)`. Group exact combinations by a canonical sorted set of rule IDs, independent of display positions. Rule counts and individual rule analyses can use those same stable IDs. No trade tables are added by this phase.
