# TradeLab analytics specification

## Calendar periods

The [Trading Calendar](TRADING_CALENDAR.md) applies the shared position metrics to one inclusive UTC month, each Monday–Sunday intersection with it and each historical trade date. Flat dates with positions count in the denominator of profitable-day rate and mean daily P&L. Empty dates do not. Best and worst rank only trading dates by net P&L, with ascending date as the tie-break (first maximum, last minimum). The ledger view separately reconciles the preceding balance and each UTC posting date for one account.

## Scope and snapshot contract

Phase 3.1 provides a server-side engine for the Dashboard, Strategy Lab, Advanced Analytics, Backtesting and Calendar. The engine is read-only. Each report uses one owner-scoped PostgreSQL statement snapshot, including the trade's current inputs, partial exits and immutable rule definitions. Account and journal reports have separate snapshots. If a future feature needs both views as of the same instant, add a combined read transaction before offering a shared as-of guarantee.

- Journal callers explicitly select one account ID or name the included account types from Personal, Demo, Backtesting and Prop Firm. Responses identify the current account types represented in eligible trades. Changing an account type also changes its historical journal grouping. Dashboards should label cross-type results and require an explicit choice to combine them.
- Use current, active completed trades. All Phase 2 journal rows represent completed trades. Soft-deleted rows are excluded. Archived strategies and exact historical versions remain eligible.
- Journal settlement filters are all active (default), settled and legacy unsettled. The settlement marker includes automatic and explicitly activated legacy trades, including settled zero-P&L trades. Legacy unsettled P&L is eligible for journal analysis, while actual account results come exclusively from posted ledger movements.
- Journal filters include strategy ID, exact version with its strategy ID, inclusive trade-date range, instrument, direction, session, HTF and LTF, in addition to the selected account scope. Instrument and session labels match after trimming ASCII spaces and folding ASCII A–Z to lowercase. Timeframes trim ASCII spaces and preserve case, so `1m` and `1M` remain distinct. Internal spaces, punctuation, non-ASCII case and aliases retain their meaning. For example, `BTC/USD` and `BTC-USD` remain distinct, as do `1h` and `60m`.
- One position counts once. Partial exits contribute to target denominators and use the persisted, position-level weighted results for P&L and R.
- Journal order is ascending trade date. If every eligible trade has an exit timestamp, use it for same-date ordering. Creation timestamp and trade UUID resolve all remaining ties. The ordering policy is reevaluated when filters change the eligible sample. Group subsets retain snapshot order.

Phase 3.4 extends the target payload with exact allocation, planned RR and realized R decimal strings. The additions retain existing target position and outcome fields and travel with the same statement snapshot. See the [Advanced Analytics specification](ADVANCED_ANALYTICS.md) for intervals, scopes, eligibility and performance.

Backtesting Workspace uses these same journal and realized-account contracts. Testing-day summaries partition active trades by historical `trade_date`. Comparisons display independent account snapshots. Fixed USD positions supply the existing stored authoritative net R and return percentage. See the [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md).

## Trading metrics

Let N be the number of eligible positions, W the number with positive stored net P&L, L the number with negative stored net P&L, and Z the number with zero net P&L. Let G be the sum of positive net P&L and D the absolute sum of negative net P&L. Use authoritative `net_pnl` after fees and commissions. Outcome labels are descriptive.

| Metric | Definition and eligible sample |
| --- | --- |
| Trades, wins, losses, zero results | N, W, L and Z |
| Win, loss and zero-result rates | 100 × W/N, 100 × L/N, 100 × Z/N, all include zero results in N |
| Positive, absolute negative and net P&L | G, D, G − D |
| Average and largest winner | G/W and maximum positive net P&L, eligible W |
| Average and largest loser | −D/L and minimum negative net P&L, eligible L |
| Profit factor | G/D over the sample N, unbounded for G > 0 and D = 0, undefined if both are zero |
| Payoff ratio | (G/W) / (D/L), requires both winners and losers, eligible W + L with W and L reported separately |
| USD expectancy | (G − D)/N |
| Net-R expectancy and average net R | Arithmetic mean of defined stored `net_r`, count of defined values |
| Average planned RR and gross realized R | Arithmetic means of stored weighted `planned_rr` and `gross_r`, each over N |
| Average trade return | Arithmetic mean of defined stored `return_pct`, count of defined values |
| Fees and commissions | Stored fee and commission sums, disclosed separately and together |
| Streaks | Longest and terminal consecutive positive or negative results in journal order, zero breaks both streaks |
| Average duration | Mean of stored days × 1,440 + hours × 60 + minutes, including zero over N |
| TP1 and TP2 hit rates | 100 × explicit `tp` outcomes / eligible positions containing that target, separately per position |

A stored zero duration may mean unmeasured duration in the current schema. A custom R outcome does not prove a TP hit. Average trade return is an arithmetic per-trade statistic. Zero monetary risk can leave net R undefined. An empty sample has zero counts, totals and streak lengths and undefined ratios and averages.

All authoritative arithmetic uses PostgreSQL numeric inputs serialized as decimal strings and the application's 64-significant-digit, half-up Decimal.js context. Count, pagination and duration fields are bounded integers. Monetary report values use cents with half-up rounding, while monetary means use full sums before final rounding. Ratios preserve up to 32 significant digits at the response boundary and remain strings. The compounded index can use decimal exponent notation. Adjusted percentages have up to 24 decimal places and 32 significant digits. UI consumers can format the results for display. Metric results carry an eligible count and an explicit state of `value`, `undefined`, `unavailable` or `unbounded`. Zero remains a numeric value. No result uses NaN or Infinity.

## Account performance and ordering

### Actual realized balance

For a single account, scan the immutable ledger in ascending account sequence. Include signed opening, deposits, withdrawals, adjustments and trade postings. Historical snapshots on trade rows do not determine actual balances. An account period uses UTC posting timestamps starting at midnight on the first date and ending before midnight following the last inclusive date. Optional effective dates remain descriptive. The opening point is the last ledger balance before the period, or zero when no posting precedes it. Verify consecutive sequences, exact balance transitions and, for open-ended reads, the cached current balance. Return unavailable when reconciliation fails.

### Retrospective journal performance

Start a separate series at zero and add the current stored net P&L of every eligible trade in journal order. Editing and soft deletion change retrospective results without rewriting past postings. The series measures current journal results through the stated filters and cannot reconstruct actual historical account equity.

### Cash-flow-adjusted realized trading performance

Classify opening funding, deposits, withdrawals, manual adjustments and migration adjustments as non-trading capital changes. Report those categories separately. A migration adjustment reconciles the initial and pre-existing current balances and carries no inferred trading attribution. Trading P&L includes signed settlements, corrections, reversals, restorations, both sides of transfers on their respective accounts, and explicit legacy settlements.

For each trading posting with strictly positive beginning and ending capital, multiply the adjusted index by 1 + signed trading amount / actual balance before the posting. Between capital changes these factors telescope to current actual balance / segment starting balance, which avoids repeated rounding of equivalent factors. Non-trading postings contribute no return factor. Period opening positive capital starts the index at 1. An initially unfunded account may start its index at its first non-trading positive funding event if it has had no trading postings in the period. If the period has a negative opening balance, never receives funding, crosses zero after funding, or requires a trading factor with nonpositive capital, return undefined for the full-period adjusted index, percentage return and percentage drawdown. The USD series remain available. Period adjusted return is 100 × (ending index − 1). Posted returns describe realized-only performance without mark-to-market exposure.

Phase 3.1 returns account series for a single account. For a settled trade transfer, the source reverses the prior settlement and the destination posts the new net amount under the same trade revision. A future portfolio series must reduce the paired postings as one atomic event, retain genuine P&L differences, and establish authoritative ordering across accounts. Per-account sequence and posting timestamp do not supply a global transaction order or a cross-account snapshot contract. Combined realized balance, adjusted percentage returns and portfolio drawdown are deferred.

## Drawdown and recovery

Compute peak-to-subsequent-trough declines from the full series, including its initial baseline. Use the first maximum decline and first occurrence of a tied peak. Current drawdown ends at the latest point. Responses provide peak and trough identifiers, timestamps and values for both maximum and current drawdowns. Raw realized balance declines include cash movements such as withdrawals. Cash-flow-neutral drawdown uses the zero-based cumulative signed trading P&L series in USD and the adjusted return index in percent when available. Journal drawdown uses the zero-based journal cumulative series in USD. Percentage declines in the adjusted index are 100 × (peak index − trough index) / peak index. No zero-based USD series provides a percentage denominator. The data measures posted or completed results without intratrade or unrealized drawdown.

Journal and trading recovery use net P&L divided by the corresponding positive maximum USD drawdown. The raw balance change divided by its maximum USD drawdown, where available, reflects all capital movements and is labelled separately. Each series returns up to 240 evenly sampled sequence positions, including baseline and end. Maxima and their peak/trough points always use the full series.

## Strategy groups and interpretation

Supported pivots include strategy, exact version, selected rule count, exact selected-rule combination, instrument, direction, session, HTF, LTF, paired HTF/LTF, exact planned RR, duration minutes and single/multiple target configuration. Exact selections are sorted, unique stable UUID sets scoped to a strategy. An empty set is valid. Rule count groups are also strategy scoped. Duplicate strategies have independent identities. Normalize free-form labels using the same rules as journal filters.

For a stable rule, compare selected and unselected trades only for historical versions in which the rule existed. Report the absent-rule exclusions and the eligible population and each subgroup's sample size. Return the historical definitions from contributing versions and flag any change in name or description after trimming surrounding whitespace. Rule order alone does not affect interpretation. Strategy ID and exact version identify archived and renamed definitions. Pivot or compare one requested dimension at a time with deterministic key order and group paging.

The provisional low-sample threshold warns below 30 eligible trades and can be overridden. It is a heuristic. Rule-selected groups can overlap. Version changes, selection bias and overfitting make simple subgroup comparisons unreliable as causal evidence. Historical performance provides neither a guarantee nor a trading recommendation.

## Server interfaces and safety

`readJournalAnalytics(scope, filters, request)` provides summaries, paginated groups or comparisons for one strategy. `readRealizedAccountAnalytics(accountId, period)` provides realized account results. Use the authenticated server data access layer to call these interfaces from future screens. It verifies claims before calling a read-only, `STABLE SECURITY INVOKER` RPC using the user's public client. The database checks `auth.uid()`, owner-aware joins and RLS. RPCs are executable by authenticated clients. A foreign or missing account yields an empty journal aggregate or unavailable account result without disclosing whether the account exists. Supabase errors are mapped to safe result codes.

Each RPC returns a bounded JSON snapshot independent of the PostgREST table-row limit. The current caps are 20,000 eligible trades and 50,000 postings per account period, plus a 32 MiB internal JSON bound. Exceeding the limits returns an explicit request to narrow scope. Group pages have at most 100 groups. A future larger-scope implementation can move targeted reductions into the database or use materialized aggregates tied to the same eligibility contract.

## Independent verification fixtures

- Ten reference trades produce 4 wins, 5 losses, 1 zero, 40% wins, $700.00 positive and $250.00 negative P&L, $450.00 net, 2.8 profit factor and $45.00 expectancy. With $1,000.00 funding they end at $1,450.00, at 45% return with $100.00 maximum USD drawdown, approximately 8.695652% adjusted maximum drawdown and 4.5 trading recovery. Longest win and loss streaks are both 2.
- Opening $1,000.00, a $100.00 trading gain, a $900.00 deposit, a $200.00 trading loss and a $500.00 withdrawal end at $1,300.00. Posted trading P&L is −$100.00. Raw maximum balance drawdown is $700.00, trading P&L maximum drawdown is $200.00, adjusted return is −1% and adjusted maximum drawdown is 10%.

## Local benchmark methodology

Run `npm.cmd run benchmark:analytics` on a host with Docker Desktop, Node.js and the project dependencies installed. The guarded runner creates its own Supabase project on loopback. It seeds a cumulative 100, 1,000 and 10,000 synthetic trades in PostgreSQL across two owners with four accounts and strategies per owner, two versions of each strategy, historical rules and one or two exits. A deterministic subset of positions is soft-deleted. All measured reads act as one authenticated owner.

Report the first measured invocation and the median and p95 of 25 subsequent runs, in milliseconds. The first call may have cached storage from seeding and is not a cold storage test. SQL time includes gathering and constructing the JSON snapshot and excludes HTTP transport and client serialization. Payload bytes measure the uncompressed SQL JSON text. Node.js measurements start from one parsed snapshot and time pure calculations only. The reported byte count measures the serialized computed view model. Nested plans use actual rows and buffer counts at 10,000 seeded trades.

### Measured baseline

Windows host, Intel Core i5-12500H, Docker Engine 27.2.0, PostgreSQL 17.12 with 128 MB shared buffers, and Node.js 22.23.2. One benchmark run finished in 59.9 seconds including database startup, synthetic writes, measurements and cleanup. The measured owner had 78, 781 and 7,814 eligible trades. Results are local and exclude hosted network and concurrency effects.

Cells show warm median / p95 in milliseconds, followed by maximum payload bytes.

| Operation | 100 trades | 1,000 trades | 10,000 trades |
| --- | ---: | ---: | ---: |
| SQL journal snapshot | 3.736 / 4.203 · 59,510 B | 22.330 / 24.708 · 573,861 B | 202.510 / 234.722 · 5,719,661 B |
| SQL journal account, date and instrument filters | 1.164 / 1.805 · 1,117 B | 3.228 / 3.578 · 12,737 B | 7.011 / 7.631 · 112,362 B |
| SQL single-account ledger snapshot | 0.165 / 0.470 · 7,114 B | 1.288 / 1.713 · 69,129 B | 13.764 / 14.550 · 692,112 B |
| Node.js journal summary and series | 1.241 / 2.042 · 9,153 B | 5.112 / 8.773 · 22,578 B | 48.244 / 56.891 · 22,851 B |
| Node.js rule combination pivot | 0.618 / 0.928 · 14,274 B | 3.544 / 3.985 · 15,417 B | 35.593 / 39.507 · 15,629 B |
| Node.js individual rule comparisons | 0.328 / 0.546 · 15,966 B | 1.704 / 2.046 · 16,390 B | 17.044 / 18.471 · 16,506 B |
| Node.js realized account report | 0.216 / 0.382 · 8,391 B | 1.873 / 2.669 · 66,225 B | 37.497 / 56.634 · 77,349 B |

The filtered SQL read matched 1, 16 and 148 trades. The measured ledger contained 21, 206 and 2,048 postings. First invocation times at 10,000 trades were 292.009 ms for the full SQL journal snapshot, 9.496 ms for the filtered snapshot and 16.159 ms for the ledger snapshot.

Nested PostgreSQL plans at 10,000 trades used sequential scans with hash joins for the broad scope that matched about 78% of all trades. The selective scope used a bitmap scan of `trades_owner_account` and retrieved 148 filtered positions. The ledger used the owner/account prefix of `ledger_account_effective_date` with an in-memory sort on posting sequence. The measured plans did not show a sort spilling to disk. The first benchmark exposed a generic-plan regression for repeated broad-scope journal reads. At 1,000 trades the warm median was 536.373 ms before the fix. Forcing a custom plan on the journal RPC kept broad and selective plans appropriate to their inputs and reduced the same warm median to 22.330 ms. Reproduce the nested plans with the benchmark command and the instrumented SQL in supabase/benchmarks/analytics_plans.sql.

## Phase 3.2 Dashboard

Overview accepts a single owned account or an explicitly chosen set of account types. It can select the sole owned account automatically. Account-type reports show the contributing types. Group selection and UTC presets live in validated query parameters. Today, last 7 and last 30 days include the current UTC day. Current month and year run through that day. Custom dates include both boundary days. The filtered Journal links pin those resolved date boundaries and pass the same settlement and exact-match trade filters.

Journal cards use trade dates and eligible current positions. The account section uses a single account and its posting dates, regardless of trade filters. It labels the latest account balance separately from the period-ending balance. Posted trading P&L includes corrections and reversals in posted sequence. Combined account-type scopes render journal charts and omit the realized account metrics.

The four chart modes use the engine's sampled journal P&L, actual realized balance, cash-flow-neutral cumulative trading P&L and adjusted realized return index. Drawdown peaks, troughs and recovery stay tied to the full matching series. The chart uses Canvas with normalized coordinates derived from Decimal.js. A native range input gives keyboard and touch access to each sampled point and exposes exact values. This adds no charting dependency, license or network asset. Desktop shows performance and distribution side by side. Tablet and mobile stack the panels and display table values with individual labels.

A selected-account Overview normally uses one owner-scoped metadata query and two report queries, one journal and one ledger. An account-type Overview uses the same metadata and one journal query. Strategy KPIs and recent trades use the same journal snapshot. The strategy overview is limited to the eight strategies with the most eligible trades, with exact historical version links and strategy ID tie-breaking. Recent trades show eight positions in reverse canonical journal order. The filtered Journal projects pages of 30 from the same authorized snapshot semantics. Current account metadata, journal and ledger reports use independent statement snapshots. See [Phase 3.7 measurements](ANALYTICS_READINESS.md) for the compact snapshot migration.

Fixed-scale PostgreSQL decimal strings are summed as signed integer coefficients at the field's native scale. Decimal.js handles alternate scales, ratios and rounding. Missing values contribute to neither sum nor denominator. Calendar day and week summaries share outcome classification with the full report. Research rankings compute the requested metric across every qualifying partition before pagination. Only visible rows need the remaining metrics. Comparing drawdown uses every point, including unsampled extrema. USD expectancy for ranking retains the original research precision until display.

The dashboard benchmark extends the Phase 3.1 sample protocol. It measures the one-account journal RPC and owner metadata reads, and composes the report for the matching account ledger as well as a type-wide journal-only report. View-model sizes are serialized JSON before compression. They describe computed data and exclude Next.js markup and browser transport.

### Dashboard benchmark results

Windows, Node.js 22.23.2, PostgreSQL 17.12 in Docker with 128 MB shared buffers. The full command took 72.5 seconds, including startup, seeding, measurements, query plans and cleanup. The single account contributed 20, 195 and 1,953 eligible trades and 21, 206 and 2,048 postings. The type-wide scope contributed 78, 781 and 7,814 eligible trades. Cells show warm median / p95 in milliseconds, followed by maximum serialized payload bytes.

| Operation | 100 trades | 1,000 trades | 10,000 trades |
| --- | ---: | ---: | ---: |
| SQL metadata for both lookups | 0.349 / 0.746 · 1,701 B | 0.346 / 0.463 · 1,709 B | 0.719 / 1.063 · 1,709 B |
| SQL one-account journal snapshot | 2.530 / 4.228 · 15,314 B | 6.235 / 7.855 · 143,467 B | 55.943 / 67.892 · 1,430,581 B |
| SQL one-account ledger snapshot | 0.238 / 0.695 · 7,117 B | 1.528 / 2.291 · 69,123 B | 19.152 / 22.538 · 692,116 B |
| SQL type-wide journal snapshot | 3.915 / 4.190 · 59,510 B | 23.842 / 26.641 · 573,861 B | 220.375 / 270.645 · 5,719,661 B |
| Node.js one-account composition | 1.416 / 2.193 · 20,832 B | 4.513 / 9.190 · 132,907 B | 39.337 / 44.691 · 156,458 B |
| Node.js type-wide composition | 1.290 / 1.691 · 16,354 B | 9.044 / 11.284 · 36,173 B | 84.870 / 145.070 · 36,710 B |

The metadata time measures both SQL reads together, as used before Phase 3.7 consolidated the two lookups. The two report reads for a single account can also run concurrently. The Node.js payload column includes the server-side report and derived bounded chart model to show the size of the computed envelope. Only chart inputs and filter options are passed to client components. The command measures SQL and calculation rather than page latency.

## Phase 3.3 Strategy Lab

Strategy Lab extends the journal analysis with full-population ranking, rule sample differences, custom exact and contains matches, version comparison and matching-position pages. The [Strategy Lab specification](STRATEGY_LAB.md) defines eligibility, ranking, interpretation, limits and its benchmark baseline.
