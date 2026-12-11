# Core integration and readiness

Phase 2.6 reviews the core through Trade Templates. The base is merge commit `5fcd055d324c8c1459d15e1a404fa689516c0bf4`. Its GitHub Actions push run succeeded. Hosted smoke checks through Phase 2.5 are owner-reported. Phase 2.6 runs against disposable local and CI databases.

## Coverage matrix

| Boundary | Regression evidence |
| --- | --- |
| Identity and session | Browser registration, confirmation, sign-in/out and recovery. Password changes revoke refresh sessions. Dedicated short-lived JWT test verifies successful renewal and protected-route redirection after refresh revocation. |
| Cross-module lifecycle | A new user creates two accounts, deposits cash, publishes two strategy versions, creates a historical two-target template, records a trade, moves and edits it, deletes and restores it, withdraws cash, reads both histories and signs out. |
| Financial rules | Decimal fixtures for half-up, allocations, partial exits, fees, zero denominators, custom R and overflow. Mixed SQL verifies exact cents, unchanged template balances, immutable revisions, per-account continuity and zero contribution from deleted and legacy unsettled trades. |
| Concurrent operations | Separate authenticated clients or PostgreSQL connections cover strategy publications, ledger movements, duplicate trade recording, transfer locking, stale trade revisions, status races, template races and rollback. `test:races` repeats the six API scenarios three times. |
| Tenant boundaries | Real PostgREST probes compare owner, independent user and anonymous access across core parents, children, views and RPCs. Catalog checks cover RLS, grants, invoker views, definer search paths and internal functions. |
| Journal search and UI | Stable first and second pages for active and deleted routes, visibility and ordering parity with the filtered path, literal punctuation matching, and existing search/filter/sort regressions. Chromium exercises desktop, tablet and mobile widths, keyboard navigation, loading state, confirmation and unsaved draft warnings. |
| Migration integrity | Fresh Supabase install plus a separate database upgraded from populated Phase 2.2 through Phase 2.5 and journal paging. The fixture retains balances, migration adjustment, historical strategy, trade history, a manually settled legacy trade and a template. A post-upgrade retry creates one trade, exit, selected rule, revision and settlement. |

## Financial reconciliation

The mixed SQL scenario begins with accounts at $1,000.00 and $400.00. It posts a $250.00 deposit, a $50.00 withdrawal and adjustments of −$10.00 and −$500.00. The first trade risks $50.00. Its 60% take-profit portion at 2.5R and 40% stop at −1R yield 1.10R and $55.00 gross. Fees and commissions reduce the net to $53.00. A correction moves the trade to the second account and changes net P&L to $70.00. Its deletion and restoration offset exactly. A custom result contributes a half-cent rounded to $0.01, a deleted zero-balance trade contributes zero, and the zero-risk trade creates a settlement marker with no movement. Final balances are $1,250.00 and −$89.99. Trading contributions are $0.00 and $70.01. The test compares independent constants as well as running sums and the full movement chain.

The browser lifecycle reaches $1,303.00 after $53.00 P&L on the first account, then moves the trade to the second account and changes P&L to $52.00. It verifies reversal, restoration, the original $53.00 revision, and final reconciled balances of $1,250.00 and $452.00. The populated upgrade preserves the $250.75 migration adjustment and posts the known legacy $150.00 result once.

## Security and defects

- Server actions require a verified Supabase identity. Application queries run with the authenticated role and RLS. Privileged routine grants and fixed search paths are checked in PostgreSQL. Cross-owner foreign-key references and direct writes to financial or versioned records are covered by denial and rollback tests.
- Cookie flags, confirmation replay, password recovery, refresh revocation, short-lived tokens and protected cache behavior are exercised. The expiry regression exposed a revoked cookie that remained after a downstream login redirect. The proxy now returns the protected GET or HEAD redirect with Auth's cookie mutations and private no-store headers. Supabase bearer tokens already issued before revocation can remain usable until expiry. The isolated expiry setting does not change application or hosted settings. [Supabase session behavior](https://supabase.com/docs/guides/auth/sessions)
- The journal uses parameterized values and allowlisted sort choices. Literal apostrophe and wildcard input is verified over PostgREST. A browser asserts markup-like template text is displayed literally as text.
- Playwright generates raw failure contexts even with normal traces, screenshots and video disabled. Those files now stay in the guarded temporary workspace. The repo report contains test names, timing, static source references, step categories and masked screenshots. CI uploads only that report. A pattern scan checks for credential and token forms in tracked files and exported text diagnostics. Generated identities and passwords are local fixtures.
- Inline template save previously offered the same name after success, with a freshly allocated request ID. The form clears only template metadata after a confirmed save, so a second click cannot silently save another copy. Pending and retry protection remain in place.
- The default journal sort evaluated a generic sort and joined account and strategy labels too early. Migration `202612110001_journal_date_page.sql` pages via the owner/date index before reading labels. The filtered path retains its existing semantics. Both paths are compared with the same actual data.

This is an implementation review and regression assessment. Independent penetration testing and certification are outside this review.

## PostgreSQL performance baseline

The benchmark uses Windows and Docker Desktop 27.2.0 on an Intel Core i5-12500H, with 16 logical processors and about 15.5 GiB RAM visible to Docker. The disposable container runs PostgreSQL 17.12 with 128 MB shared buffers. It seeds 100, 1,000 and 10,000 synthetic trades using the real record RPC with two owners, eight accounts, eight strategies with two versions each, versioned rules, one or two exits, fees and a subset of deleted trades. The measured owner has 80, 800 and 8,000 visible trades before filtering by status. At each size PostgreSQL analyzes the tables, then a fresh connection with ordinary authenticated privileges measures one first sample and 25 warm samples per operation using `clock_timestamp()`. The database cache is warmed by seeding. The first sample includes first use for that operation in the session. Settled-write samples include input construction, trade children, revision and ledger changes inside a rolled-back SQL transaction. They exclude commit and network time.

`npm run benchmark:core -- --before-journal-page` reproduces the previous behavior by omitting the new migration from a newly created disposable stack. `npm run benchmark:core` applies all migrations and uses identical seeds and operations. The data is synthetic, and the times do not establish hosted throughput, concurrent latency or a production service level. The benchmark reports server-side RPC elapsed time and JSON bytes. Browser and API behavior are exercised separately.

Measured warm median / p95 in milliseconds. “Deep page” offsets were 60, 600 and 6,000. The filtered case combines account, instrument substring, start date and winning results, then sorts by net P&L.

| Synthetic trades | First page before | First page after | Deep page before | Deep page after | Filter and sort after | Account summary after | Settled write after |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 0.464 / 1.029 | 0.191 / 0.562 | 0.447 / 0.514 | 0.152 / 0.237 | 0.128 / 0.626 | 0.419 / 0.545 | 1.693 / 2.270 |
| 1,000 | 2.995 / 3.344 | 0.504 / 1.059 | 2.894 / 3.035 | 0.371 / 0.920 | 0.702 / 1.612 | 0.958 / 1.267 | 2.124 / 2.674 |
| 10,000 | 25.640 / 37.679 | 0.664 / 1.029 | 32.288 / 37.482 | 2.599 / 6.776 | 3.317 / 4.181 | 7.175 / 9.635 | 2.060 / 2.565 |

The first sample of the newest page measured 3.820, 6.293 and 30.979 ms before, and 6.026, 3.521 and 4.617 ms after. The full before and after commands took 48.7 and 46.4 seconds, respectively. Maximal observed journal JSON payload was 7,458 bytes for a bounded page of at most 31 records. The four-account summary was at most 1,476 bytes. UI journal rendering uses one RPC for the page and one for filter options, with labels in the page result. It needs no per-row HTTP calls.

At 10,000 trades the actual previous RPC plan scanned the trades table, passed 7,814 active owner rows through both joins, then used a top-N sort. The new nested plan scanned `trades_owner_date` for 31 rows and enriched those rows. The inner plan's shared-buffer hits dropped from 415 to 36. A structural filtered plan used `trades_owner_account` with a bitmap scan and a top-N sort. A per-account movement aggregate used the owner/account prefix of `ledger_account_effective_date`. Account summaries still process movement histories for reconciliation, and deeper offset pages still step through preceding index entries. Filter-option collections and the account summary grow with the owner's number of accounts and strategies. This benchmark uses four accounts per owner and does not size those collections for unusually large portfolios.

## Verification boundary

The separate expiry run passed in 105.1 seconds with one Chromium scenario. The repeated race command passed all 18 cases in 43.3 seconds. Fresh and populated SQL upgrades exercised both the previous migrations and the new read-path migration. Test environments use ordinary API users and real local Supabase services for integration and browser assertions. SQL role and claim fixtures are used for catalog assertions, rolled-back financial cases and controlled migration sentinels.

Phase 2.6 hosted smoke testing remains pending. With owner approval, apply the journal paging migration in a development project and compare first and second active and deleted pages against the expected order, open a filtered result, and check sign-in, sign-out and inline template capture with a dedicated user.

## Phase 3 data decisions

| Metric or grouping | Available data and decision |
| --- | --- |
| Net P&L, win rate, profit factor | Use current active trades and exact signed `net_pnl`. The product definition includes zero results in the win-rate denominator. Specify the display for no-loss samples and show eligible counts. Do not mix cash flows into gains or losses. |
| Expectancy and planned RR | Stored `net_r` is undefined at zero risk. Count defined ratios explicitly and show the eligible count. Use the existing weighted planned RR once per position. |
| Equity curve, drawdown and cash-flow-adjusted returns | Ordered ledger rows capture running USD movement, a posting timestamp and an optional effective date. Contribution and withdrawal movements are distinct from trade events, migration adjustments and corrections. Define the treatment of adjustments and opening seeds, backdating, valuation and simultaneous cross-account events before publishing results. The ledger contains realized balances and no mark-to-market valuations. |
| Rules and combinations | Immutable strategy snapshots and stable rule IDs support grouping by strategy/version, individual rule, count and canonical sorted combination. Missing eligibility in a version differs from an eligible unselected rule. Keep trades with no selected rules distinguishable. |
| TP1 and TP2 | Ordered exits carry allocations, planned RR, realized R and outcome. Define hit rates using eligible target counts. Custom realized R does not independently prove a take-profit execution. |
| Session, instrument, direction, timeframes and duration | Raw trade fields preserve all dimensions. Define normalization of instrument aliases, free-form session names and timeframes across accounts before cross-strategy aggregation. Store counts and document how zero duration, absent timestamps and partial positions contribute. |

**Readiness**. The core schema supports implementation of Phase 3 once the metric and eligibility conventions are agreed. Keep journal performance, settled cash P&L and legacy inclusion explicit in the analytics specification. Validate scale using representative production-like distributions before making capacity commitments. Hosted migration and smoke testing require separate approval. Brevo support ticket #5722478 remains an outstanding production email-security requirement.