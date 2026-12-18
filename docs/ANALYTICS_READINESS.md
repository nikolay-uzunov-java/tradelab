# Analytics integration and readiness

## Release assessment

The Phase 3.7 review covers the journal, Overview, Strategy Lab, Advanced Analytics, Backtesting, Calendar and single-account ledger. The local release gate passed. Phase 4 planning can use the existing exact financial and identity contracts after branch CI and review. Before rollout, separately authorize the additive migration and verify a development account. Hosted performance, production capacity, Brevo #5722478 and public deployment remain open. No portability or localization work is included.

## What changed

- Repeated JSON keys dominated transfer for regular positions, exits and ledger rows. Four authenticated invoker RPCs add compact reads and one scope catalog. The server restores named types once. The existing statement boundaries and historical version catalog remain intact. No financial write, additional index, dependency or shared report cache was introduced.
- Previously, sorting thousands of observed groups built all statistics and full paths for each one. The new path computes only the sort metric for all qualifying groups and then builds complete reports for the visible ten. Drawdown ranking still uses complete paths. Exact ties use stable group keys. Missing metrics sort behind usable values. A no-loss factor remains distinct from any finite result.
- Stored fixed-scale financial fields accumulate in integer units before Decimal.js division. Mixed scales take the exact decimal path. Zero stays eligible, null stays excluded. Calendar day and week summaries use only the shared outcome counts and sums. Full daily and monthly metrics still use the common engine. All series points participate in drawdowns, even when the 240-point chart omits a peak or trough.
- The two research screens share paging, an out-of-range recovery link and a sample legend. Small-denominator markers retain accessible text. Focus outlines, sticky group headers, aligned financial columns and labelled narrow-screen rows help with touch and keyboard use. The TP marker belongs alongside the rate so the row header keeps its exact accessible name. Route loading status and no-data guidance remain separate from errors.

## Reconciliation and privacy

The shared research fixture uses ordinary local Auth sessions and the existing journal, project and ledger transactions. Four account types are represented. A second owner and anonymous client exercise the denial paths. Two versions rename one rule, remove another and add one. Independent amounts for the project are +150, −50, +47 after $3 costs on TP/BE, +20 custom and zero. These span both directions, fixed and percentage risk and an archived strategy.

| Check | Expected and observed |
| --- | --- |
| Journal search, engine, Dashboard, Lab, Advanced, testing day, Calendar month and day | 5 positions, 3 wins, 1 loss, 1 zero, 60% win rate |
| Gains, absolute losses, net, profit factor | $217, $50, +$167, 4.34 |
| Payoff, USD expectancy, net R expectancy | 217/150, $33.40, 0.668 R |
| Planned RR, gross R, mean trade return, mean duration | 2.6, 0.68 R, 3.34%, 15 minutes |
| Fees and commissions, TP counts | $2 and $1, TP1 2/5, TP2 0/1 |
| Long and short partitions | +$197 and −$30 |
| Historical V1 and V2 | +$100 and +$67 |
| Capital and trading | $1,000 + $100 deposit − $30 withdrawal − $5 correction + $167 posted = $1,232 |
| Explicit type scope with separate legacy account | 7 positions, +$367 journal, 6 settled and one unposted +$150 |
| Edit +$150 to +$100, change version and move to February | +$117 all time, January +$17 and February +$100 |
| Transfer to Demo | Project +$17, $1,082 balance. Demo +$100 |
| Delete and restore −$50 | Project +$67 then +$17 |
| Post legacy +$150 | Separate fixture retains +$200 journal. Posted P&L rises from +$50 to +$200 |

Rule A and B Contains groups overlap. Versions without B are excluded from B's baseline. The integration test checks the exact sorted Journal amounts, then compares metric fields across the reports that supply them. Daily and weekly membership remains based on historical dates. Ledger activity follows UTC postings and sequence. Current journal rows exclude deleted positions. Posted reversals, transfers and restorations remain ledger movements. No cross-account return or drawdown is inferred.

The regression suite retains the independent references. Overview A ends at $1,450 with +$450 net and $100 trading drawdown. B ends at $1,300 with −$100 trading, −1% adjusted return and $700 raw versus $200 trading drawdown. Lab retains six positions at +$150. Advanced retains six at +$295. Backtesting keeps $50 fixed risk and the $54.625 percentage risk case closing at $1,144.13. Calendar keeps +$459.50 over five trading days and $1,524.50 after capital changes.

Authenticated reads verify identity, join on owner and ID, and apply RLS. The four functions check auth.uid(), use an empty search path and grant execution to authenticated callers only. The API checks full decoded equality with the object RPCs and foreign and anonymous denials. Existing tests also exercise forged group, strategy, account, project, trade and revision identifiers. Server-only reports and private no-store headers prevent shared response reuse. Neither the benchmark nor failure reporter prints raw snapshots or credentials. This is a local engineering review. It does not certify external security.

## Measurement protocol

Compare the pre-change main tree at `53fe029c08a5950c4031189212b68996e89f049e` with Phase 3.7 using the same staged generator and financial inputs. Each run starts a fresh guarded local Supabase stack. Auto-generated rule UUIDs and posting times vary. Position IDs, version numbers, rule membership by ordinal, trade dates, target allocations, outcomes, account types and capital changes follow identical sequences. Observed group counts can be checked against the table below. Costs and elapsed times from other phase-specific datasets are excluded.

Windows 11 Home, i5-12500H, 16 logical processors, 31.7 GiB RAM. Docker 27.2.0 with 16 processors and 15.5 GiB, Supabase PostgreSQL 17.12.0.006, Node 22.23.2, Next.js 16.5.1 production webpack build, local Playwright Chromium. Each operation warms once and records five runs. Median is the third sorted observation. Interpolated p95 weights the fourth by 20% and fifth by 80%. These short warm samples are sensitive to background load, GC and scheduler noise.

Run `npm.cmd run benchmark:release` with Docker already running. The guarded runner owns all data and tears it down. For a historical replay use a separate checkout with the Phase 3.7 runner and benchmark files and the baseline `src` tree. Use the original `*_snapshot` names in the release SQL in place of `*_v2`. Pass the named results straight through in `scripts/release-benchmark.ts` without the compact import and decode timing. The original run omitted the new boundary checks. Never run these SQL files against a hosted project.

January 2024 holds every project trade, with at least half on January 2. Each fourth trade uses two targets. Rule sets alternate between repeated and high-cardinality histories on two versions with 16 rules each. One percent of instruments are SELECTIVE. Type scope adds a Demo account with one posted and one legacy trade to a Backtesting account and filters Long. Ledger size includes opening, settlements, deposits, withdrawals and corrections. The SQL plan probes are separate from the timed calls.

| Positions | Movements | Observed combinations | Decode both snapshots ms, median / p95 | Calendar decoded HTML bytes, both runs |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 250 | 73 | 0.21 / 0.49 | 119016 |
| 1000 | 2500 | 673 | 0.88 / 1.75 | 119198 |
| 10000 | 25000 | 6673 | 3.31 / 4.27 | 120125 |
| 20000 | 50000 | 13340 | 5.96 / 6.42 | 120349 |

### PostgreSQL

Times in ms exclude serialization to text and network. Bytes are uncompressed PostgreSQL JSONB text. Savings equal 100 × (before − after) / before. Negative savings indicate a slower result. Day includes the full month and bounded detail page. Each measured SQL operation invokes one report RPC.

| Positions | Query | Before median / p95 | After median / p95 | Median saving | Bytes before → after | Byte saving |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 100 | day | 6 / 7.06 | 3.46 / 5.12 | 42.3% | 100414 → 60489 | 39.8% |
| 100 | journal | 5.88 / 6.25 | 3.24 / 3.46 | 44.9% | 96351 → 56426 | 41.4% |
| 100 | ledger | 2.05 / 2.3 | 0.98 / 1.11 | 52.2% | 77534 → 41787 | 46.1% |
| 100 | selective | 1.84 / 2.05 | 1.55 / 1.97 | 15.8% | 2665 → 2214 | 16.9% |
| 100 | types | 3.08 / 3.5 | 1.96 / 2.29 | 36.4% | 50623 → 29032 | 42.7% |
| 1000 | day | 44.76 / 45.88 | 25.47 / 28.25 | 43.1% | 986868 → 586718 | 40.5% |
| 1000 | journal | 38.47 / 39.86 | 22.04 / 25.02 | 42.7% | 982805 → 582655 | 40.7% |
| 1000 | ledger | 21.05 / 26.58 | 9.33 / 10.56 | 55.7% | 776515 → 418995 | 46.0% |
| 1000 | selective | 2.77 / 3.3 | 2.94 / 3.11 | -6.1% | 12209 → 7690 | 37.0% |
| 1000 | types | 19.45 / 20.52 | 13.48 / 15.86 | 30.7% | 499692 → 290226 | 41.9% |
| 10000 | day | 467.62 / 488.83 | 246.35 / 265.56 | 47.3% | 10210784 → 6208384 | 39.2% |
| 10000 | journal | 413.61 / 476.34 | 307.6 / 402.56 | 25.6% | 10206721 → 6204321 | 39.2% |
| 10000 | ledger | 254.3 / 274.12 | 98.47 / 101.24 | 61.3% | 7829834 → 4254765 | 45.7% |
| 10000 | selective | 17.12 / 18.05 | 18.64 / 21.54 | -8.9% | 109825 → 64626 | 41.2% |
| 10000 | types | 217.86 / 227.57 | 130.55 / 153.03 | 40.1% | 5169638 → 3081422 | 40.4% |
| 20000 | day | 1020.42 / 1024.24 | 475.33 / 503.08 | 53.4% | 20670970 → 12676070 | 38.7% |
| 20000 | journal | 948.87 / 1212.83 | 461.16 / 498.76 | 51.4% | 20666907 → 12672007 | 38.7% |
| 20000 | ledger | 466.49 / 514.72 | 182.81 / 193.52 | 60.8% | 15679538 → 8529507 | 45.6% |
| 20000 | selective | 32.39 / 35.65 | 23.81 / 24.33 | 26.5% | 220688 → 130389 | 40.9% |
| 20000 | types | 407.28 / 463.7 | 221.42 / 229.12 | 45.6% | 10464169 → 6293453 | 39.9% |

### Server calculations

Node timings exclude parsing, database transfer and output serialization. Decode is measured separately above. Model bytes are serialized server result sizes. RSS is the process high-water mark to that point in a fixed sequence, including parsed inputs and previous operations. It cannot be attributed to an individual function. Rules measures an individual comparison page, ranking uses exact combinations sorted by net R and Advanced combines the exact rule set with HTF and LTF.

| Positions | Operation | Before median / p95 | After median / p95 | Median saving | Model bytes before → after | Peak MiB before → after |
| ---: | --- | ---: | ---: | ---: | ---: | ---: |
| 100 | dashboard | 6.62 / 9.98 | 1.79 / 3.14 | 73.0% | 13556 → 13556 | 54 → 54 |
| 100 | rules | 10.52 / 10.99 | 4.21 / 4.42 | 60.0% | 39650 → 40315 | 54 → 54 |
| 100 | ranking | 5.40 / 6.26 | 2.49 / 2.64 | 53.9% | 27949 → 27752 | 61 → 55 |
| 100 | advanced | 3.02 / 5.82 | 2.06 / 3.23 | 31.8% | 18740 → 18730 | 62 → 60 |
| 100 | testingDays | 0.50 / 1.09 | 0.75 / 2.43 | -50.0% | 17080 → 17080 | 62 → 60 |
| 100 | calendar | 3.37 / 3.83 | 1.61 / 2.86 | 52.2% | 20763 → 20763 | 62 → 62 |
| 100 | ledger | 1.59 / 1.79 | 2.02 / 2.39 | -27.0% | 48269 → 48272 | 62 → 63 |
| 1000 | dashboard | 14.20 / 17.69 | 8.30 / 11.05 | 41.5% | 25191 → 25191 | 65 → 72 |
| 1000 | rules | 48.61 / 52.40 | 20.57 / 32.03 | 57.7% | 40972 → 40929 | 73 → 76 |
| 1000 | ranking | 23.46 / 24.29 | 11.01 / 14.24 | 53.1% | 34389 → 33910 | 94 → 76 |
| 1000 | advanced | 22.47 / 24.56 | 8.28 / 8.41 | 63.2% | 19016 → 19002 | 94 → 81 |
| 1000 | testingDays | 3.74 / 4.02 | 2.06 / 2.25 | 44.9% | 17390 → 17390 | 94 → 88 |
| 1000 | calendar | 20.09 / 21.05 | 5.15 / 5.53 | 74.4% | 21159 → 21159 | 96 → 89 |
| 1000 | ledger | 16.97 / 17.26 | 14.17 / 16.04 | 16.5% | 89959 → 89953 | 97 → 92 |
| 10000 | dashboard | 141.56 / 204.67 | 61.13 / 71.21 | 56.8% | 25488 → 25488 | 131 → 151 |
| 10000 | rules | 782.54 / 866.74 | 189.09 / 220.53 | 75.8% | 41215 → 42104 | 131 → 158 |
| 10000 | ranking | 430.73 / 471.16 | 88.59 / 89.64 | 79.4% | 41054 → 41492 | 203 → 195 |
| 10000 | advanced | 407.60 / 447.72 | 98.41 / 181.32 | 75.9% | 19049 → 19049 | 250 → 234 |
| 10000 | testingDays | 61.03 / 63.73 | 46.25 / 47.74 | 24.2% | 19986 → 19986 | 251 → 234 |
| 10000 | calendar | 291.07 / 327.46 | 125.42 / 144.40 | 56.9% | 22233 → 22233 | 256 → 236 |
| 10000 | ledger | 356.35 / 376.63 | 332.16 / 393.20 | 6.8% | 91686 → 91690 | 258 → 237 |
| 20000 | dashboard | 265.78 / 322.40 | 102.07 / 104.42 | 61.6% | 25538 → 25538 | 185 → 255 |
| 20000 | rules | 1857.39 / 1967.92 | 352.37 / 795.28 | 81.0% | 41251 → 42356 | 199 → 269 |
| 20000 | ranking | 1143.90 / 1245.21 | 446.43 / 473.98 | 61.0% | 43947 → 43360 | 409 → 349 |
| 20000 | advanced | 1069.00 / 1216.59 | 375.45 / 548.83 | 64.9% | 19060 → 19050 | 422 → 398 |
| 20000 | testingDays | 112.67 / 139.97 | 88.59 / 91.64 | 21.4% | 20066 → 20066 | 422 → 398 |
| 20000 | calendar | 657.77 / 717.28 | 199.58 / 235.68 | 69.7% | 22320 → 22320 | 422 → 398 |
| 20000 | ledger | 868.99 / 1052.78 | 705.37 / 828.29 | 18.8% | 91804 → 91797 | 422 → 398 |

### Browser and query counts

HTTP is Chromium navigation request start through response end. Render is wall time from full navigation to the selected Calendar day becoming visible plus two animation frames. The decoded document sizes above exclude subresources. These figures describe one local production route, with no inference about hosted response times or other routes.

| Positions | Measurement | Before median / p95 ms | After median / p95 ms | Median saving |
| ---: | --- | ---: | ---: | ---: |
| 100 | http | 168.80 / 203.46 | 129.70 / 155.40 | 23.2% |
| 100 | render | 466.32 / 507.60 | 461.08 / 503.82 | 1.1% |
| 1000 | http | 263.40 / 277.26 | 159.50 / 199.44 | 39.4% |
| 1000 | render | 432.11 / 474.62 | 462.90 / 473.85 | -7.1% |
| 10000 | http | 1276.30 / 1418.22 | 625.90 / 674.86 | 51.0% |
| 10000 | render | 1364.43 / 1520.75 | 697.34 / 771.58 | 48.9% |
| 20000 | http | 2420.20 / 2463.10 | 1059.20 / 1115.66 | 56.2% |
| 20000 | render | 2527.57 / 2572.26 | 1193.56 / 1226.39 | 52.8% |

Data calls by code path exclude authentication and prefetching. One options request replaces two metadata calls and Calendar's additional project lookup. Account Overview uses 4 → 3 calls, type Overview and filtered journal 3 → 2, Calendar with projects 4 → 2, and Lab and Advanced 3 → 2 plus catalog pages where needed. Backtesting keeps two financial reads per account, one for testing days. Comparison has a maximum of four separate workspaces. There are no per-cell reads. Near the byte ceiling one RPC may recheck the original representation within the same SQL statement.

At the largest size EXPLAIN ANALYZE with BUFFERS showed index-only page scans on `trades_owner_account_active_date` and `account_ledger_user_id_account_id_sequence_key` (34 and 7 shared hits respectively). These are 30-row page probes, not the full RPC plans. No extra index was justified. The broad snapshot still needs all qualifying rows. The optimized journal requests per-parameter planning to accommodate selective filters.

The main reductions exceed 30% in snapshot bytes and 25% in several large computation medians. Ledger calculation at 50,000 rows improved by 19%, testing-day aggregation at 20,000 by 21%. The small testing-day and ledger medians rose by 0.25 and 0.43 ms respectively. The 10,000-position selective SQL median rose by 1.52 ms and 1,000-position browser render by 30.79 ms. Keep these cases under observation. Avoid new indexes or cross-request caches based on five warm samples. Full reports still require server memory proportional to scope. Version catalogs and rule histories can grow independently of position counts. The response limits do not bound all transient PostgreSQL memory.

## Verification record

All counts below refer to the guarded Windows run. The local aggregate completed in 265.6 s. ESLint took 15.0 s, TypeScript 3.7 s, production build 13.6 s and the separate isolated webpack build 31.1 s. The respective Playwright durations below exclude service startup and compilation. Suite totals overlap the aggregate.

| Check | Passed | Failed | Skipped | Time |
| --- | ---: | ---: | ---: | ---: |
| Vitest | 206 | 0 | 0 | 1.18 s |
| PostgreSQL packages and independent connection races | 19 + 2 | 0 | 0 | 18.4 s |
| Real Supabase API | 28 | 0 | 0 | 18.4 s |
| Chromium | 30 | 0 | 0 | 135.9 s |
| Expiry and revocation | 1 | 0 | 0 | 47.9 s |
| Repeated concurrent API scenarios | 21 | 0 | 0 | 15.1 s |
| Calendar activity navigation repeats | 10 | 0 | 0 | 28.0 s |

The first standalone Chromium run caught the TP2 accessible-name regression. The unchanged assertion passed in the full rerun. Calendar activity waits for the selected ledger view before navigating to the current month. The new history test follows the group link via keyboard, checks query scope and exercises back, forward and reload. The two research screens, Overview, project workspace and Calendar have local synthetic captures at 1440, 768 and 375 pixels under ignored `test-results/<module>/`. No screenshots from customer data are checked in. npm audit reported zero known vulnerabilities.

The original migration chain installed on an empty stack and upgraded the populated test database. The compatibility test checks original rule metadata, historical trades, exact risk and balances. The binary JSONB fixture reaches 32 MiB − 4, exactly 32 MiB, then 32 MiB + 4. The release workload verifies 19,999 / 20,000 / 20,001 positions and 49,999 / 50,000 / 50,001 movements. Oversize requests raise TL008 and the application asks for a smaller scope. Count checks and fixtures run exclusively inside disposable local services.

## Minimal hosted smoke checks after separate approval

1. Confirm migration order and approval for `202612170001_compact_analytics.sql`. Verify authenticated-only execution, invoker rights and original RPC availability.
2. On one authorized development account, compare journal count, P&L, posted trading amount and current balance with the previous version. Use a known historical month and verify the activity tab by UTC posting date.
3. In both labs verify a historical version, an empty or no-loss group, an exact combination and its trade links. Check keyboard navigation and a narrow viewport.
4. Open an existing Backtesting workspace and compare testing days with the same Calendar scope. Verify access denial from a separate test account and after logout. No financial record needs to be changed for these checks.

For Phase 4 planning, retain decimal strings, durable rule IDs, explicit account types, version identity and UTC dates across future format boundaries. Keep presentation labels separate from canonical enum values. Production rollout remains deferred.
