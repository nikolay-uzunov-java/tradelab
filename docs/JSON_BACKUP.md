# JSON backup v1

## Using the export

In Settings, open **Data and Backup**. **Preview record counts** runs a lightweight count query. **Download full backup** takes a new snapshot, checks it and sends a single JSON file to the browser. The preview can become stale. The file's own manifest describes its contents. Completion in the UI means that the browser received the file and was asked to save it. Check the browser's Downloads list and file location.

The file is **unencrypted** and includes private financial data, user-entered notes and descriptions. Keep it in protected storage. Never paste the archive into a ticket or upload it to a public checksum site. TradeLab retains no server-side archive. **Phase 4.1 provides export only. Restore is planned for Phase 4.2.** This file cannot recover a database server or a lost sign-in.

## Contract and inventory

The root object has exactly `product` (TradeLab), `formatVersion` (integer 1), `sourceSchema` (string 202612180001), `exportedAt` (ISO timestamp in UTC from PostgreSQL), `currency` (USD), `manifest`, `data` and `integrity`. The filename, e.g. `tradelab-backup-2026-12-18T120000Z.json`, uses the same timestamp to the second. Changing a name or note cannot affect the filename.

Every collection below has one integer count in the manifest and one array under data, including zero and [] for empty collections. Each count covers top-level rows only. [The closed field schema](../src/lib/backup/schema.ts) and [the v1 projection](../supabase/migrations/202612180001_json_backup.sql) define exact keys, nullable fields, lengths, numeric precision and order. The nested allowlists are in [the validator](../src/lib/backup/validate.ts). Unknown fields fail validation. New business columns require an explicit compatibility review.

| Collection | Data preserved | Ascending order |
|---|---|---|
| trading_accounts | All four types, name, currency, original and current balances, default percentage and creation time. No account status column exists. | id |
| strategies | Archive flag, current version, creation and modification times | id |
| strategy_versions | Every historical name, description and creation time | strategy_id, version |
| strategy_rules | Stable identities scoped to their strategy | strategy_id, id |
| strategy_version_rules | Historical definitions, rule IDs and display order | strategy_id, version, position |
| trades | Active and deleted current records, exact version, risk, balance snapshot, dates, times, duration, direction, instrument, session, timeframes, prices, label, notes, costs, results, timestamps and revision | id |
| trade_selected_rules | Rules fulfilled in the exact version | trade_id, rule_id |
| trade_exits | One or two allocations, plans, prices, actual outcomes and realized R | trade_id, position |
| trade_revisions | Every immutable snapshot, historical names, selected rule definitions, exits, operation and time | trade_id, revision |
| trade_settlements | Automatic or legacy enrollment, activation time and revision. Absence means legacy unsettled. | trade_id |
| account_ledger | Signed amounts, movement IDs, types, before/after balances, posting times, effective dates, reasons and exact trade revision links | account_id, numeric sequence |
| trade_templates | Configuration including account, exact version, risk, current revision and update time | id |
| trade_template_rules | Selected rule IDs and exact version | template_id, rule_id |
| trade_template_targets | Allocations and planned RR | template_id, position |
| backtesting_projects | Dedicated account, version, name, description, defaults including risk, rules, target plans, research period and trade goal, lifecycle, revision and timestamps | id |

Standalone Backtesting accounts have no project row. Deleted templates have no business record. Template and project revision counters identify the current configuration. Those entities have no immutable historical table. Business IDs are retained even where the original write used the same UUID for retries.

### Exclusions

The profiles table only links the Auth UUID and profile creation time. Exclude it and every tenant user_id. Omit trade_template_requests, request identifiers, request digests and project creation digests. These are replay receipts, not economic events. Do not copy Auth or storage infrastructure, credentials, email, password hashes, sessions, MFA, cookies, tokens, server keys, environment, SQL definitions, derived views, analytics, charts or caches. Free text is preserved verbatim, so users should never put credentials in their own notes.

### Representation and verification

UUIDs use the lowercase PostgreSQL representation. Dates retain YYYY-MM-DD. Timestamps retain UTC and up to six fractional digits. Missing nullable results use JSON null. Legacy revision snapshots may predate fixed_risk_amount, account_current_balance or settlement_enabled. Their original keys remain unchanged. Current percentage trades have null fixed_risk_amount. Never infer risk mode from an apparent round number.

All PostgreSQL numeric financial quantities, including prices, ratios, allocations, percentages, R and USD, cross the API as decimal strings without exponent notation. Sequence is a positive bigint string. Revision numbers, durations, positions and counts use bounded integers. No JavaScript floating-point conversion or display rounding enters the file. The validator uses the journal calculation contract to check stored historical results without rewriting them. One reference position risks 54.6250000000000000, earns 1 gross R and incurs USD 2 plus USD 1. Half-up settlement gives 51.63 and a final 1144.13. The fixed-risk reference retains 50.00 independently of the displayed percentage.

Recompute the digest by removing only the root integrity field, sorting every object's ASCII keys in ascending UTF-16 code-unit order, preserving array order and string content without Unicode normalization, and serializing with ECMAScript JSON.stringify escaping and integer formatting, no replacer-dependent conversions, whitespace, BOM or final newline. Hash the resulting UTF-8 bytes with SHA-256. Append integrity with algorithm "SHA-256" and digest as 64 lowercase hex characters. The digest covers all metadata, counts and data. A checksum detects accidental corruption. Anyone can recompute it after malicious changes.

The verifier rejects unsupported versions, missing or unordered records, duplicate keys within relational identities, invalid types, broken account or strategy membership, missing historical versions, inconsistent selected rules or exits, broken revision chains, incorrect totals and invalid project associations. For every account, start at sequence 1 and zero before the opening. Verify initial balance, contiguous sequences, each signed transition and final current balance. For each enrolled trade, match activation, later differences, transfers, reversals and restorations against the expected account, kind, revision and amount. Zero amounts generate no trade movement. Unenrolled trades must have none. Manual capital changes remain distinct. Any mismatch fails the whole request.

## Access, consistency and limits

POST `/dashboard/settings/backup` uses the session cookies, a same-origin Origin check, an empty body, no query parameters and the header `X-TradeLab-Backup` set to preview or download. The server verifies the user through Supabase Auth. Responses are private and no-store, downloads are JSON attachments with sniffing disabled. No data goes to a public bucket. The UI disables both actions while busy. A process-local guard limits downloads to one per user and two per process. The database also takes a nonblocking, owner-keyed transaction advisory lock for full reads. It covers the database phase only. Replicas of the application do not share an in-memory guard.

The sole full-data call uses `export_backup_v1(false)`, a stable security-invoker function with an empty search path, authenticated-only execution, explicit auth.uid() and existing RLS. Revisions use the globally unique owned trade ID plus revision RLS because the user_id column is restricted. All SELECTs in the stable function see the calling statement snapshot, including the counts, metadata checks and ordered aggregation. A concurrent commit appears completely or awaits a later export. No pagination or analytics caps apply. The function returns one JSON value.

Limits are 350,000 top-level records across the manifest and 128 MiB (134,217,728 bytes) each for the SQL response and final JSON. The SQL guard also measures materialized row bytes plus separator overhead before aggregation. It can conservatively reject a near-limit archive. TL012 signals excessive size, TL013 a busy export and TL014 unsupported historical fields. The endpoint budgets 60 seconds for preparation, aborts the RPC on timeout or disconnect and checks elapsed time after synchronous serialization. It cannot interrupt CPU work mid-operation or guarantee browser transfer time. Infrastructure timeouts, memory and response limits may be lower. No truncated fallback is permitted. Try later for a busy or slow request. For size or integrity failures contact support without sending the file. Do not delete history to make an export fit.

## Local measurements

Run `npm.cmd run benchmark:backup` with Docker already running. The guarded disposable Supabase stack uses synthetic UUIDs and the canonical write paths. One account has two historical strategy versions, varying rule selections, one or two exits, fees, deposits, withdrawals and adjustments. Every tenth position has a second revision. Each scale warms once and records five runs. Median is the third sorted observation, nearest-rank p95 the fifth. SQL measures the authenticated function call inside PostgreSQL. Node 22.23.2 on Windows reads one captured snapshot via stdin. Generation includes JSON parsing, validation, canonical serialization, checksum and file byte count. Validation is a subset of generation. Peak RSS covers all Node iterations at that size, excluding the runner, database, HTTP stack and browser.

| Trades | Revisions | Movements | SQL ms median / p95 | Validation ms median / p95 | Generation ms median / p95 | JSON bytes | Peak KiB |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 100 | 110 | 250 | 8.8 / 9.2 | 10.8 / 12.8 | 15.5 / 18.0 | 420,697 | 56,512 |
| 1,000 | 1,100 | 2,500 | 59.6 / 63.9 | 78.7 / 83.1 | 122.9 / 127.7 | 4,130,998 | 122,844 |
| 10,000 | 11,000 | 25,000 | 667.2 / 703.2 | 1,691.9 / 1,744.7 | 2,608.5 / 2,790.2 | 41,305,094 | 521,380 |
| 20,000 | 22,000 | 50,000 | 1,347.8 / 1,405.8 | 3,427.0 / 3,609.7 | 5,490.3 / 5,595.7 | 82,624,812 | 1,007,232 |

These are short local samples. The largest SQL snapshot was 85,031,739 bytes. Memory grows with the file and its parsed representation. Long notes and numerous revisions can reach limits much earlier. These measurements do not establish hosted throughput, available memory or a guaranteed maximum trade count. Test the actual hosting stack before enabling large exports there.

## Future restore boundary

Treat every file as hostile, even with a matching digest. Before accepting uploads, bound the raw stream, depth and string sizes, reject duplicate JSON object keys and invalid UTF-8, enforce supported versions, verify the checksum and rerun structural, reference and financial checks. The current in-memory verifier handles files produced by this exporter. It is not an upload endpoint. Require fresh destination authorization. Generate a destination-specific ID map for all entities and nested references, including the project/account identity and rule/version membership. Never trust a source owner, replay old requests, settle legacy positions automatically or post existing ledger history twice. A future restore needs collision handling, explicit consent, atomic rollback and post-restore reconciliation.
