# Advanced Analytics

Advanced Analytics is available at `/dashboard/advanced-analytics`. It researches completed journal positions by trading conditions. Links to and from Strategy Lab retain the compatible account, strategy, version, date, instrument, direction, session, timeframe and settlement filters. Choose one owned account or explicitly include account types. The sole account can be preselected. All dates use inclusive UTC trading dates. By default, active settled and legacy unsettled positions contribute. Archived strategy versions remain eligible. The report describes retrospective journal P&L, with no ledger reads or account balance changes.

## Reports and grouping

| View | Observed groups and details |
| --- | --- |
| Overview | Reference metrics, settlement counts, a bounded cumulative P&L series from zero, full-series USD drawdown and recovery. |
| Timeframes | HTF, LTF or HTF + LTF. The heatmap uses the full scoped sample before the minimum group filter. Each axis shows up to eight labels at a time. Observed cells link to their exact positions, including cells with zero P&L. Missing cells show “No positions”. |
| Risk/Reward | Exact weighted planned RR, planned RR intervals or realized net R intervals. The planned-RR views chart observed net R expectancy and eligible counts beside group details. |
| Take Profit | Single versus multiple targets, recorded outcome combinations and target-level statistics. |
| Duration | Duration intervals and distribution, minimum, maximum, median, means, positive-duration subset and approximate candles. |
| Sessions, Instruments, Direction | Recorded labels and observed financial comparisons with exact group membership. |
| Combined Analysis | Up to three nonredundant dimensions, including timeframes, selected rules, rule count, version, instrument, direction, session, planned RR interval, duration interval and target configuration. |

Instrument and session identities trim ASCII space and fold ASCII case. The first matching display label in canonical position order represents the group. Punctuation, internal spaces and different market labels remain significant. Sessions use the recorded label. Timeframes retain case after trimming ASCII space. For example, `1m` and `1M` have distinct identities, and `1h` and `60m` remain distinct. The heatmap sorts recognized sizes by duration, resolves equal sizes by exact label, then lists unsupported labels in exact lexical order. The heatmap metric choices are position count, win rate, net P&L, net R expectancy and profit factor. At narrow widths, keyboard-focusable table regions scroll independently. Cells include text values, sample counts and accessible links.

Combined tuples are built exclusively from observed positions. A pair dimension already includes HTF and LTF. An exact rule set already implies its selected rule count. Strategy version, rule set and rule count require an explicit owned strategy and respect immutable historical definitions. Sorted unique stable UUIDs identify an exact rule set. Labels display historical names from the most recent contributing version, show a warning when a selected definition changed across contributing versions, and abbreviate sets with more than six displayed names. Strategy Lab provides full rule history.

The optional Exact rule match requires the same selections. Contains accepts additional selected rules. Both check every requested rule existed in each historical version and report the excluded positions separately. An empty Exact set matches positions with zero selected rules. An empty Contains set matches the full scope. Each matching position contributes to exactly one observed tuple before sample filtering. Individual rule-selected/eligible-unselected comparisons in Strategy Lab can overlap across rules. Rule choices are paged in batches of 40 from the owned catalog. Apply analysis settings before changing rule pages to preserve selections.

## RR, duration and candle definitions

Planned RR groups use the persisted allocation-weighted planned RR with Decimal.js comparisons before display rounding. The intervals are below 1, [1, 2), [2, 3), [3, 4), [4, 5), [5, 6), and [6, ∞). Realized net R uses the stored after-cost value and has separate intervals below −1, [−1, 0), exactly zero, (0, 1), [1, 2), and ≥2. The undefined net R bucket retains positions for counts and USD metrics. Net R expectancy includes only defined net R values. Planned RR, gross realized R before costs and net realized R each have separate labels.

Duration is stored days × 1,440 + hours × 60 + minutes. The intervals are exactly zero, (0, 5), [5, 15), [15, 30), [30, 60), [60, 240), [240, 1,440), [1,440, 4,320), and ≥4,320 minutes. The overall mean includes zero. A recorded zero may be unmeasured. The duration report gives separate averages for positive durations, wins, losses and zero net P&L. Median averages the middle two values for an even sample.

Fixed candle intervals accept 1 to 7 decimal digits without leading zeros, followed by `m`, `h`, `d`/`D` or `w`/`W`. Their length is the integer multiplied by 1, 60, 1,440 or 10,080 minutes respectively. For positive-duration positions, approximate candles equal position duration divided by that position's recognized timeframe duration. The report averages those ratios independently for HTF and LTF. It counts zero-duration exclusions first and unsupported or variable-length timeframes among the remaining positions. Examples include 5m, 4h and 1D. A calendar month such as 1M and arbitrary custom labels are unsupported. The results express elapsed-time equivalents. Session closures, gaps and bar alignment can change the number of real chart candles.

## Partial exits and eligible samples

The target breakdown classifies stored TP, SL, BE and custom outcomes. Target hit rate divides explicit TP outcomes by positions containing that target. The conditional TP2 rate includes two-target positions with recorded TP on TP1 and divides their recorded TP2 hits by that conditional population. A positive custom R, a price, or a trade label supplies no inference about hits or sequence. Each target has means for planned RR, realized R, allocation percentage and gross realized R × allocation / 100. Costs apply at position level, which counts each trade once. A position's full P&L never becomes per-target P&L.

Metrics use the existing Decimal.js and authoritative stored financial inputs. Wins and losses use the sign of after-cost net P&L. A fee-only loss therefore counts as a loss. Undefined, unavailable, zero and unbounded profit factor are distinct. A current application connected to a database with the previous snapshot contract can report hit rates, while the additional target averages report unavailable until migration.

## Ranking, drill-down and safeguards

Ranking uses the Strategy Lab contract. It defaults to descending eligible count, resolves ties by stable tuple key, sorts exact decimals before pagination, and treats no-loss profit factor as above finite values. Undefined and unavailable results sort after usable values in either direction. The minimum sample excludes groups before sorting and reports their count. A separate low-sample threshold defaults to 30. A metric denominator can be smaller than its group's position count, and the sample warning can apply to that denominator.

A group key is a digest of the dimensions and their exact value tuple. The report resolves it within the authorized journal snapshot and checks the same membership predicate as the parent. Drill-down retains the filtered dates and canonical order in reverse, with at most 30 positions per page. Its count reconciles with the parent group when the data and filters are unchanged. Edits and soft deletions change subsequent reports. An unavailable group may indicate a changed scope or a group no longer present.

Sample thresholds are descriptive heuristics. Position selection, different historical rule definitions, risk size, overlapping reports and overfitting can change results. The workspace provides descriptive associations. Statistical significance, causal conclusions and future returns require distinct evidence.

## SQL and limits

`202612150001_analytics_target_details.sql` updates the existing `analytics_journal_snapshot(uuid, text[], jsonb)` implementation. It adds `allocation_pct`, `planned_rr` and `realized_r` as exact decimal strings to each existing target object. Target details, trades, selected IDs and historical rule definitions come from the same statement snapshot. The RPC keeps SECURITY INVOKER, empty search path, `auth.uid()`, owner-aware joins, RLS and authenticated-only execution. Its signature, legacy fields, ordering and 20,000-position and 32 MiB bounds are unchanged. The richer payload can reach the byte limit sooner. The workspace reports exceeded scopes and asks users to narrow the filters.

A typical page uses two authorized scope metadata queries and one journal snapshot after verifying identity. Advanced Analytics uses zero ledger queries. Combined Analysis may page the historical rule catalog in batches of 500, bounded by 20,000 rows and 32 MiB. Heatmaps use at most 64 observed or empty cells per page, group results show ten rows, drill-down shows at most 30 positions and client chart props contain only the bounded cumulative series. Tables, bar comparisons and the heatmap use server-rendered HTML and CSS. No additional runtime dependency is required.

## Independent reference

The six-position acceptance fixture totals +$295.00 net, with 3 wins, 2 losses and 1 zero. The win rate is 50%, profit factor about 6.36, USD expectancy $49.17, net R expectancy about 0.98333 R and planned RR about 2.83333. Win and loss durations average 70 and 10 minutes. The five positive-duration positions average 46 minutes and 38 approximate LTF candles. TP1 has 3/6 explicit hits and TP2 1/2. For the two TP2 exits the averages are 4 RR planned, 2 R realized, 50% allocation and 1 R weighted contribution.

## Benchmark methodology

Run `npm.cmd run benchmark:advanced-analytics` with Docker Desktop running. The guarded harness loads all migrations into disposable Supabase and seeds 100, 1,000 and 10,000 rows per strategy. It exercises two versions, recorded fees, one- and two-target trades, common timeframes and an observed high-cardinality fixture with many custom timeframe labels. SQL measures the authenticated RPC without network time. Node measures report composition on its parsed result. Each operation records the first observation and 15 warm observations with median and interpolated p95, and uncompressed bytes. Overview chart props are reported separately from the computed model. Browser behavior is measured by Chromium regression tests. The benchmark measures local SQL and engine computation. It provides no hosted latency or throughput estimate.