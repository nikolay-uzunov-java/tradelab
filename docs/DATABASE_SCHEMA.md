# Database schema

## CSV reporting

`202612220002_csv_export.sql` adds only `public.csv_report_v1(text, uuid[], text[], jsonb)`. It is STABLE, SECURITY INVOKER, uses an empty search path and UTC, checks `auth.uid()` and restricts execution to authenticated users. Existing RLS and column grants remain in effect. The function uses current revision snapshots, owned ledger movements or the existing compact analytics readers. Journal positions and movements have separate result limits. No table, financial mutation or secret is added. See [report contracts](CSV_EXPORT.md).

## JSON portability

`202612180001_json_backup.sql` adds only `public.export_backup_v1(p_preview boolean default false) returns json`. This stable security-invoker function pins an empty search path and UTC, checks `auth.uid()`, applies existing RLS and permits execution only by authenticated clients. The preview returns counts. A full export uses a transaction-scoped advisory lock per owner and returns the counts, export timestamp and 15 ordered collections from the calling statement's snapshot. See [JSON backup](JSON_BACKUP.md) for the inventory, error codes, limits and compatibility contract. No tables, indexes, policies or historical rows change.

### Transactional restore

`202612210001_json_restore.sql` adds pgcrypto in extensions if absent, plus a private schema with RLS-protected `signing_key` and `receipts`. The singleton key and owner-keyed receipt are operational state. The latter records request, file digest, timestamp, pending transaction ID or completed summary. Public, anonymous, authenticated and service roles have no direct private access.

Authenticated clients may execute the invoker `restore_eligible_v1()` and the narrowly scoped definer `restore_backup_v1(uuid,text,bigint,text,text)`. Both use an empty search path. The latter requires a short-lived server proof for the exact remapped payload, owner and request, then takes an exclusive owner advisory lock. The private `guard_root()` triggers on account and strategy inserts take shared transaction locks. All other business rows require these roots. `writing(uuid)` checks the current transaction's pending receipt in the two posting triggers. Only that reconstruction avoids extra openings and automatic settlements. The private `reconcile(uuid)` checks signed movement continuity, numeric revision history, child membership and financial totals before completing the receipt. The migration does not rewrite existing data. See [restore](JSON_RESTORE.md) for grants, key setup, rollback, resource limits and retry semantics.

`202612220001_restore_posting_order.sql` adds a private invoker trigger function `restore_private.check_posting_order()` with an empty search path and no execution grants to application roles. Before a pending receipt becomes complete, it verifies the transaction and owner and rejects non-increasing trade revisions in account sequence order, partitioned by account and trade. It does not fire during ordinary financial operations.

## Compact analytics reads

`202612170001_compact_analytics.sql` adds four stable SECURITY INVOKER functions with an empty search path and explicit caller identity checks. EXECUTE is revoked from PUBLIC, anon, authenticated and service_role, then granted only to authenticated. Existing RLS, views, indexes, tables, financial writers, historical versions and earlier RPCs are unchanged.

- `analytics_options()` joins owned accounts to optional project names and states, and strategies to current published names. Returns the full bounded choices or raises TL008.
- `analytics_journal_v2(uuid,text[],jsonb)` uses per-parameter planning, filters before aggregation and serializes ordered 23-field positions, including five-field exits. The version catalog remains keyed by strategy and version.
- `calendar_journal_v2(uuid,text[],jsonb,date,integer)` uses the journal in the same statement snapshot and joins at most 30 selected-day positions to their account, project and historical risk.
- `analytics_account_v2(uuid,date,date)` preserves the preceding opening row and ordered ten-field movement rows.

See `src/lib/analytics/compact.ts` for field order. Monetary quantities and ratios stay decimal strings. The journal and ledger reject more than 20,000 and 50,000 rows respectively. Each snapshot uses the 32 MiB JSONB size limit. Conservative key and alignment allowances of 640 bytes per trade with two exits and 240 per movement trigger an additional original-format check near the cap. This maintains the earlier limit even when compact rows would fit. The upgrade regression tests the populated original contracts and the byte boundary.

## Calendar read model

`202612160002_trading_calendar.sql` adds `calendar_journal_snapshot(uuid, text[], jsonb, date, integer)`. This stable security-invoker function requires `auth.uid()`, an empty search path and authenticated execution. It validates month bounds and owned identifiers, calls the existing journal snapshot and adds a map keyed by trade ID with account/project names, decimal-string risk and a fixed-mode flag for up to 30 matching positions. Offsets are multiples of 30 through 19,980. Owner-aware joins and RLS apply. Existing data, posting, revision and grant contracts remain intact. [Calendar contract](TRADING_CALENDAR.md).

The Phase 1 migration runs in a transaction. The grants and direct balance editing described in that section apply to the historical Phase 1 schema. Phase 2.4 supersedes those write permissions.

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

## Phase 2.4 Balance Ledger

Migration `202612100004_balance_ledger.sql` adds `account_ledger` and `trade_settlements`. Both have RLS and authenticated owner-only reads. Composite foreign keys bind each ledger entry to its owner and account and optionally to its exact trade revision. The revision key is deferred until commit because the trade trigger posts before the existing revision writer finishes. Ordinary clients cannot insert, modify or delete ledger entries or settlement markers. Account name, type and default risk retain column-scoped UPDATE grants. Account inserts and direct balance updates are revoked.

| Ledger field | Meaning |
| --- | --- |
| `id`, `user_id`, `account_id` | Stable movement UUID and owner-scoped account identity |
| `sequence` | Contiguous account-local order assigned while holding the account lock |
| `movement_type`, `amount` | Signed USD recurrence and movement type. Amount uses `numeric(25,2)` so differences can exceed the balance range |
| `balance_before`, `balance_after` | Exact `numeric(18,2)` values with at most 16 whole digits, with the after value equal to before plus amount |
| `recorded_at`, `effective_date` | Posting timestamp and optional business date. History filters by effective date when provided and UTC recording date otherwise |
| `reason`, `request_id` | Optional reason, required for adjustments, and stable operation identity |
| `trade_id`, `trade_revision` | Exact affected revision for settlement, correction, transfer, reversal and restoration |

The first chain entry opens at zero and posts the original initial balance. When an existing account's balance differs, migration appends an explicitly typed `migration_adjustment` of current minus initial balance, including negative differences. It preserves current balances and old snapshots without marking existing trades as settled. The `trade_settlements` marker records one enrollment per trade, the exact activation revision, request identity, time and mode. An active legacy trade requires confirmation and a matching revision to enroll. Reusing the same activation request has no additional effect.

The authoritative `net_pnl` comes from the existing PostgreSQL calculation. The opening amount uses USD half-up rounding through the account server action. Manual movements take exact cents. For an active trade, record posts net P&L, edit posts new minus old P&L, a transfer posts minus old and new on their respective accounts, deletion posts minus applied P&L, and restoration posts current P&L. Zero postings skip the ledger entry. Historical trade balance before and calculated after values stay in the trade and its revisions. Fees and commissions are already included in `net_pnl`. External cash flows, migrations, manual adjustments and trading results remain distinct movement types for later analytics.

Write RPCs use caller identity and a fixed empty search path. Manual movement retries are deduplicated per owner/account/request and mismatched payloads are rejected. Trade postings use the existing record and revision idempotency plus a unique trade/revision/movement-type key. Locking serializes cached balances and rejects overdraft withdrawals against committed funds. PostgreSQL numeric bounds reject overflow and abort all related writes.

### Reconciliation

For every account, sum signed `amount` values and compare with `trading_accounts.current_balance`. Check the first movement against the opening balance, consecutive sequences, and continuity from each prior `balance_after` to the next `balance_before`. The owner-scoped `account_ledger_summary` RPC returns `ledger_balance` and `reconciled`; Accounts displays a discrepancy. New postings also check the existing chain tail against the cache before writing.

If reconciliation fails, preserve the account and movement history and inspect the first discontinuity and its associated operation and revision in an approved environment. Resolve the cause before posting further movements. Use an explained balance adjustment for a legitimate journal correction after reconciliation. Treat a corrupted chain or cache as a database incident requiring separately approved repair.

## Phase 2.5 Trade Templates

Migration `202612100005_trade_templates.sql` adds these owner-scoped relations.

| Relation | Purpose |
| --- | --- |
| `trade_templates` | Name, description, instrument, direction, session, HTF, LTF, USD account, exact strategy version, risk, update revision and timestamp |
| `trade_template_rules` | Unique selected rule IDs, bound to the template and its exact strategy version through composite owner keys |
| `trade_template_targets` | Ordered targets with exact allocation and planned RR. One row represents a single target and two rows represent TP1 and TP2 |
| `trade_template_requests` | Internal request digests and recorded result revisions. Receipts stay until profile deletion so repeated requests cannot recreate deleted templates |

Risk and allocation use `numeric(15,12)`, and planned RR uses `numeric(16,12)`. The transactional write RPC validates unrounded inputs with the journal decimal parser, requires one or two targets, and requires allocations to sum to exactly 100%. Foreign keys enforce account ownership, version ownership and exact rule membership. Stored templates have no link to a source trade, no historical balance, and no actual exit or financial result.

Authenticated users can read their own configuration through RLS, including the security-invoker `trade_template_details` view. The search RPC orders by update time or name with deterministic ID tie-breaking and applies filters before pagination. The load RPC returns latest balance and default risk from the owner account as decimal strings, alongside the exact strategy snapshot and saved risk. It performs no writes.

The definer-only write path `mutate_trade_template` checks `auth.uid()`, uses an empty search path and serializes operations per owner and template. An expected revision protects updates and deletion. An identical request returns its recorded revision. Reusing an identity with different data is rejected. Deletion removes the configuration and its children together. Direct table writes and access to request receipts are unavailable to application roles.

Follow-up migration `202612100006_trade_record_retry.sql` updates conflict arbitration in the journal recording RPC to cover all immediate unique constraints on trades. The `(user_id, id)` constraint can race with the primary key when two requests insert the same trade. The RPC validates the owner and original request digest before accepting a retry. Trade calculations, grants, existing data and settlement triggers stay in use.

## Phase 2.6 journal paging

Migration `202612110001_journal_date_page.sql` replaces the implementation of `search_trades` and uses the existing owner/date indexes for newest-first, unfiltered active or deleted pages. It limits the ordered core rows before joining account and strategy labels. The RPC keeps its signature, caller privileges, RLS, response fields and sorting tie-breakers. Filtered requests retain the existing plan. The migration adds no tables, rewrites or grants.

## Phase 3.1 analytics snapshots

`202612110002_analytics_snapshots.sql` adds the read-only, stable security-invoker functions `analytics_journal_snapshot(uuid, text[], jsonb)` and `analytics_account_snapshot(uuid, date, date)`. Both use an empty search path and authenticated-only EXECUTE grants. The journal uses owner-scoped composite joins and existing active-date, account and strategy indexes. PostgreSQL gathers rules and targets as sets and returns definitions once per historical version. The ledger reuses owner and account indexes, orders by sequence and returns the previous posting for range opening. All amounts and sequences cross the API boundary as text. No table change or backfill is required. See the [analytics specification](ANALYTICS_SPECIFICATION.md) for precise read contracts and scope caps.

## Phase 3.2 Dashboard reads

Overview uses the existing security-invoker trading account details view and `journal_options` for owner-scoped filter metadata, and the Phase 3.1 analytics snapshot functions for results. The view keeps current balance as text independently of the ledger's period-ending balance. Overview uses sequential immutable version IDs within a selected owned strategy to validate an exact version. Phase 3.2 requires no migration.

## Phase 3.3 Strategy Lab reads

Strategy Lab reuses the Phase 3.1 journal snapshot and owner-scoped strategy version and rule reads. A strategy ID and exact version number identify the immutable version. A stable rule UUID identifies a rule across versions. No migration is required.

## Phase 3.4 target details

Migration `202612150001_analytics_target_details.sql` updates the journal snapshot RPC in place. Each target retains position and outcome and now includes `allocation_pct`, `planned_rr` and `realized_r` as decimal strings from the owner-aware exit join. The stable caller-privilege function retains its authentication check, empty search path and restricted grants. The statement gathers exits and current trade values together and keeps both snapshot bounds. It changes no tables or stored financial records. The test runner checks both fresh installation and populated upgrade.

## Phase 3.5 Backtesting Workspace

`202612160001_backtesting_workspace.sql` adds `backtesting_projects` with owner-scoped RLS, a unique owner/account/type foreign key restricted to Backtesting and an owner/strategy/version foreign key. Its private creation digest supports normalized retries. The migration keeps stored `trades.risk_amount` values and makes canonical preparation populate the column explicitly. A nullable `fixed_risk_amount` distinguishes fixed USD from historical percentage trades. Financial checks validate rounded P&L, monetary risk, actual ratios and historical balance. Trade details, new revisions and account-scoped history serialize fixed amounts as decimal strings. The owner/account/date index supports bounded active history reads. The [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md) describes the lock order and lifecycle.
