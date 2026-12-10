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

Trades reference `strategy_versions(user_id, strategy_id, version)`. Fulfilled rules reference `strategy_version_rules(user_id, strategy_id, version, rule_id)`. Group exact combinations by a canonical sorted set of rule IDs, independent of display positions. Rule counts and individual rule analyses can use those same stable IDs. Phase 2.2 adds those trade references.

## Trading Journal

| Relation | Purpose |
| --- | --- |
| `trades` | One completed position, its historical inputs and calculated result. Composite references bind the account and version to the same owner. |
| `trade_selected_rules` | Unique fulfilled rule IDs within the exact trade version, enforced by composite foreign keys to both the trade and strategy version rules. |
| `trade_exits` | Ordered per-position exits with an owner-aware trade foreign key. The recording RPC allows one or two exits. The table supports additional positive positions. |

All three tables have owner-only read RLS and no direct application write grants. The definer RPC resolves ownership from `auth.uid()`, uses an empty search path and writes all three relations in one transaction. Duplicate form IDs accept only the same submitted inputs, with rule IDs sorted for comparison. Trade date is a calendar date entered by the user. Optional entry and exit times are UTC at minute precision. Both require matching elapsed duration when present. Optional prices are positive, independent of planned RR and the realized result.

Balances before trade and separate fee and commission inputs use nonnegative `numeric(18,2)`. The form allows zero balance or zero risk and calculates undefined ratios accordingly. Risk and allocation percentages retain 12 fractional digits and are bounded by 100. Planned target RR and realized portion R use `numeric(16,12)`, with absolute values below 10,000 and positive planned RR. Optional prices use `numeric(30,12)`. Derived weighted RR and gross R use `numeric(32,26)`. The unrounded monetary risk uses `numeric(32,16)`, and USD results use `numeric(24,2)`. Net R and return percent are rounded half-up to 12 fractional digits within `numeric(64,12)`. The write path rejects input precision and range overflow.

Actual TP defaults to planned RR and accepts a nonnegative realized override. SL is −1R and BE is 0R. Custom R may be negative or positive. The weighted planned and actual R values each sum the respective R times allocation divided by 100. Exact allocations sum to 100. Compute risk as balance × risk percentage ÷ 100. Gross P&L is risk × weighted realized R before rounding. Gross and net P&L round separately to cents with half-up rounding, with fees and commissions subtracted from the unrounded gross for net. Net R divides rounded net P&L by positive risk. Return percent uses rounded net P&L and positive opening balance, expressed as `net / balance * 100`. A zero denominator yields NULL. Calculated closing balance is opening balance plus rounded net P&L. The account itself is unaffected. The outcome label is stored separately from computed net P&L.

## Trade Management

Migration `202612100003_trade_management.sql` adds `revision`, `updated_at` and nullable `deleted_at` to `trades`. Existing trades are backfilled at revision 1 using their original creation timestamp. Existing positions, rules, exits, account balances and financial amounts are preserved. The owner/state/date index supports journal queries, alongside the existing owner/account and owner/strategy indexes.

`trade_revisions` is keyed by owner, trade and revision, with an owner-aware foreign key to the trade. A row stores the operation, timestamp and complete JSON snapshot with decimal strings. The snapshot includes account and strategy references, names at recording time, version and rule definitions, exit portions, inputs and derived results. Application access is owner-only through RLS, with read access to visible history columns and no direct writes. Request IDs and digests are internal.

`record_trade` and `edit_trade` share validation and exact calculations. An edit or status change takes an owner-scoped row lock and requires the expected revision. Identical normalized edits and repeated requests do not create extra revisions. Conflicting stale operations return `TL004`. Parent, children and snapshot commit together. The original create request digest is retained independently of subsequent edits. Delete and restore only change status and revision metadata. The journal and future default analytics use `deleted_at is null` for active trades. The whole history can be read by the owner even when a trade is deleted.

An explicit TP override equal to its planned RR is represented by the same persisted values as its default. The edit form treats that equality as the default. Distinct TP overrides and all custom realized R values are prefilled. Fees, risk and USD settlement rules stay as documented above.
