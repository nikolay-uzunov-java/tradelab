# JSON restore v1

## Scope and operation

Settings → Restore from Backup accepts a complete, unencrypted [TradeLab JSON Backup v1](JSON_BACKUP.md). The signed-in destination must have **no business records**. An existing Auth user and profile are fine. The destination can differ from the original user. A valid empty file shows zero counts and offers no commit. There is no merge, partial import, reset, destructive replacement, sign-in recovery or legacy HTML import.

1. Choose the original file and select **Validate backup**. Validation reads the destination eligibility and writes nothing. Check the export time, all 15 counts and each account's opening and current balance. Account summaries are displayed ten at a time.
2. Check the destination identity carefully. Confirm the full history and select **Restore all records**. Selection, validation and confirmation are separate. Changing the file clears the preview. The server verifies the uploaded bytes again.
3. Check the returned counts and balances. If the connection fails after confirmation, retry with the **same** confirmation while valid. If expired, check the workspace before proceeding. A different request cannot overwrite a successful restore.

A matching SHA-256 digest checks file integrity. Anyone able to change a file can recompute it. Internally consistent fabricated histories cannot be distinguished from originals. Only use backups of trusted provenance.

## Installation and trust boundary

Apply `202612210001_json_restore.sql` followed by `202612220001_restore_posting_order.sql` after the v1 backup migration in an approved environment. PostgreSQL needs pgcrypto in the extensions schema. The first migration generates a separate 32-byte key. An authorized administrator can retrieve it for configuration using a secure database session.

```sql
select encode(secret, 'hex') from restore_private.signing_key where singleton;
```

Set the result as **TRADELAB_RESTORE_SECRET** in the private Next.js server environment, as exactly 64 lowercase hex characters. Restart the server. Never use NEXT_PUBLIC, a service-role credential, browser code, shared logs or chat for this value. Keep the key and database paired. Coordinate rotation with the database administrator and restart all workers together. Outstanding previews will expire on rotation. The isolated test runner obtains its own temporary key. No hosted secret is needed for tests, build, download or normal journal operations.

POST `/api/restore` accepts a same-origin JSON file with a known Content-Length, no compression or query parameters and an explicit preview or confirm header. Responses are private and no-store. Supabase Auth verifies the current user for both actions and again before committing. A 15-minute HMAC preview binds the destination, request UUID, expiry and hash of the exact file text. Confirmation requires that proof and explicit consent. Even whitespace changes require a fresh preview. No archive is stored by the application. Do not configure request-body or SQL parameter logging for these endpoints.

Only the server produces a second, domain-separated HMAC-SHA256 over the destination, request UUID, archive digest, expiry and SHA-256 of the UTF-8 remapped payload. This short-lived proof (120 seconds) never goes to the browser. The SQL function checks it before decoding the payload, derives ownership from auth.uid() and accepts only read-committed transactions. A valid Supabase session alone cannot submit arbitrary JSON for privileged insertion. All private helpers, key material and receipts are inaccessible to application roles. Authentication and the signing key are both required. The signing key does not grant database login.

## File and financial checks

The server limits upload bytes before materializing JSON, requires strict UTF-8 and scans structure before JSON.parse. It rejects duplicate decoded keys, prototype-related names, invalid Unicode, escaped NULs, unsafe numeric literals and trailing data. The closed schema requires TradeLab, format 1, source schema 202612180001, USD, a UTC export timestamp, manifest, ordered data and the canonical SHA-256 integrity record. Unknown fields, including owner or privilege claims, fail. Uploaded text is rendered as text.

The shared validator checks ordered unique keys, manifest counts, valid enums, dates, numeric scales, historical references and the checksum. Decimal.js validates each revision's risk, partial allocations, planned and realized multiples, costs, half-up USD amounts, net R and return. The original decimal strings are retained. The validator checks revision transitions and reconstructs expected nonzero postings, including account transfers, corrections, reversals and legacy activation. Each ledger begins at zero with its opening entry, has consecutive sequences, reconciles each signed movement and ends at the recorded balance. Missing pre-ledger or pre-fixed-risk snapshot fields stay absent. An explicit legacy settlement can follow its immutable activation revision.

For each account and trade, posted revisions must strictly increase in ledger sequence order. A transfer posts the same revision once on each of two accounts. Revisions without a financial change can leave gaps. Both preview and the database check this ordering because equal credits can be exchanged without changing running balances. Effective dates are descriptive and must be in the database's supported range, years 1000 through 9999.

## Identity and transaction

| Collections | Reconstruction |
|---|---|
| trading_accounts | Fresh account UUIDs and the original exact balances |
| strategies, strategy_versions, strategy_rules, strategy_version_rules | Fresh strategy and stable rule IDs keyed by source strategy and rule. Preserve versions, names, descriptions and positions |
| trades, trade_selected_rules, trade_exits, trade_revisions | Fresh trade IDs, remapped accounts, strategies and selected rules including nested snapshots. Preserve deleted records, immutable operations, timestamps and original revision numbers |
| trade_settlements, account_ledger | Fresh movement UUIDs. Map trade, revision and account references. Preserve activation, exact ledger sequence, reasons and posting dates. Legacy positions without an activation stay unsettled |
| trade_templates, trade_template_rules, trade_template_targets | Fresh template IDs with exact version, selected rules, plans and revisions |
| backtesting_projects | The new dedicated account ID is the project ID. Preserve lifecycle, version, defaults and nested mapped rule selections. Standalone accounts remain independent |

Generated IDs are assigned in canonical source-key order where ordering matters. UUID-like text in notes and descriptions remains verbatim. Source ownership, credentials and operational request secrets are never replayed.

The two roots are accounts and strategies. Every other collection depends on them through foreign keys. BEFORE INSERT triggers on both roots take a shared transaction lock keyed to the destination. Restore takes the exclusive counterpart, then rechecks emptiness against a fresh snapshot. Competing roots either commit first and block restoration, encounter a busy workspace, or execute after restoration. Parallel restore requests serialize. A completed owner/request/digest replay returns the stored summary. A different request is rejected.

One PostgreSQL RPC inserts a private pending receipt, explicitly projected rows in dependency order and finally a reconciled receipt. The two normal posting triggers recognize only that pending owner and transaction ID. This prevents a second opening or settlement without globally disabling triggers. Database constraints, RLS on the private tables, signed authorization and independent numeric, relationship and ledger checks protect the transaction. Reconciliation checks the latest children, historical revisions, settlement deltas, target plans and closing balances. Any failure rolls back the receipt and all rows together. TL015 means busy, TL016 means occupied and TL017 means reconciliation or insertion failed. Ordinary operations resume from the restored balance and sequence.

## Resources and measurements

The upload and remapped payload each have a **48 MiB** cap. The maximum is 180,000 total rows, 180,000 elements per array, 64 keys per object, 12 nesting levels, 3 million values and 16,000 UTF-16 units per string, with tighter per-field limits. One operation per server worker is admitted at a time. Upload uses a 60-second timeout, the RPC client waits up to 90 seconds and SQL lock acquisition waits up to four seconds. A network timeout can leave the outcome unknown. Server, proxy and database limits may be lower. In particular, verify request and statement limits before enabling larger restores. The in-memory v1 export ceiling of 128 MiB / 350,000 records exceeds this restore envelope. Do not split oversized files or drop history.

Run `npm.cmd run benchmark:restore` with Docker already running. The disposable fixture uses canonical journal and ledger writes with one extra revision per ten trades and 2.5 movements per trade. One warm-up precedes five measured samples. Median is sample three in sorted order, p95 is sample five. Parsing includes UTF-8 decoding. Validation includes the checksum. Mapping includes serialization. SQL covers signed reconstruction, reconciliation and constraint checks in rollback trials. The repeat reconciliation column measures a separate check, already performed once inside SQL. Timings exclude durable commit I/O, HTTP, Auth and browser rendering. Peak RSS covers Node fixture processing at each size, including export generation. It excludes PostgreSQL and the runner.

Isolated Ubuntu 24.04 CI, Node 22.23.2, [measurement run](https://github.com/nikolay-uzunov-java/tradelab/actions/runs/50853387329/job/156956000319). Times are milliseconds, median / p95.

| Trades | Revisions | Movements | Bytes | Parse | Validate | Map | SQL | Repeat reconciliation | Peak KiB |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|100|110|250|420,682|6.1 / 10.6|11.6 / 15.4|1.1 / 1.4|28.7 / 30.3|8.1 / 9.9|86,172|
|1,000|1,100|2,500|4,130,971|57.0 / 64.4|91.5 / 112.6|9.8 / 13.2|267.8 / 268.5|77.3 / 80.4|226,428|
|10,000|11,000|25,000|41,304,966|594.0 / 665.4|937.2 / 945.1|135.8 / 139.8|3,413.7 / 3,473.2|754.6 / 759.6|1,124,456|
|20,000|22,000|50,000|82,624,596|Rejected before parsing|—|—|—|—|613,084|

The rejected row measures generating and size-checking the source fixture. No transaction ran at that size. Record lengths and history density determine capacity. These measurements do not establish hosted throughput.

## Verification and hosted smoke checklist

The API suite exports one synthetic owner, restores into two different users and checks every field after translating only structured IDs. The browser suite uses actual downloaded files and a new export. Each archive passes its own checksum. Identical file hashes are not expected. The reference percentage sequence preserves $54.625 risk, $51.63 after costs and $1,144.13 closing balance. Separate fixed-risk positions retain $50 through a balance change. A new trade, edit, deletion, restoration and deposit continue the sequence to entry 9 and $1,319.75. SQL rollback, signed-request replay and concurrent root writes have dedicated tests.

After separate approval for hosted setup, use **only disposable test users**.

1. Configure both migrations and the private key. Create an empty destination and a separate source with a few synthetic trades and a correction.
2. Export privately, preview in the empty destination and verify counts, account names and balances. Cancel once and verify it is still empty.
3. Confirm once. Compare the journal, revisions, ledger, template, project and calendar to the source. Download again and verify the new archive independently.
4. Check a repeat attempt is refused, then add a small ordinary test movement and verify sequence continuity. Verify the source is unchanged. Securely remove local test files.
