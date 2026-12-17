# Strategy Lab

## Scope and views

Open Advanced Analytics for timeframe, target, duration, RR, session, instrument, direction and combined research with compatible filters preserved. Strategy Lab remains the workspace for historical rule comparisons and definition changes. See the [Advanced Analytics specification](ADVANCED_ANALYTICS.md).

Strategy Lab uses the existing journal snapshot and financial engine. Select an owned active or archived strategy and either one account or an explicit set of account types. The sole account can be selected automatically. All versions or one exact historical version can contribute. UTC periods, instrument, direction, session, HTF, LTF and settlement filters follow the Dashboard contract. Active legacy unsettled positions are included under All active trades. The results describe journal history.

The five views are Overview, Individual Rules, Rule Combinations, Rule Count and Version Comparison. Overview is the scope baseline. Historical strategy links point to exact saved versions. The rule-count chart shows the groups on the current table page with counts beside values. Its bars use signed decimal values. Its text and table expose undefined and no-loss results. A zero-rule position is eligible.

## Eligibility

Individual rule comparisons use stable UUIDs scoped to the selected strategy. The eligible population consists of positions from versions in which that rule existed. Selection frequency is selected positions divided by this population. Each comparison uses its metric's eligible denominator. Historical display names come from the latest contributing definition. Changes in name or description after trimming surrounding whitespace are flagged. Rule order has no effect on identity. An empty subgroup has undefined performance metrics.

Exact combinations, selected counts and historical versions each partition the scoped positions. Each observed exact combination uses a sorted unique set of rule UUIDs and the strategy ID. The empty set is an observed group when at least one position selected no rules. Individual rules can overlap. Their subtotals should be interpreted individually.

Combination Explorer has two matching modes. Exact requires the same selections. Contains accepts positions that fulfill every requested rule and may include other rules. Both compare with all positions in versions that contained every requested rule, including the matching positions. Positions with a structurally absent rule are reported as exclusions. An empty exact set matches zero-rule positions. An empty contains set matches the full scope. The Explorer evaluates requested IDs only and does not generate theoretical combinations. A submitted URL can carry up to 100 rule choices.

## Ranking and drill-down

The default is descending eligible trade count, with deterministic key order for ties. Exact combination, count and version groups support ranking by count, signed P&L, win rate, profit factor, USD/net-R expectancy, average planned RR, average trade return and maximum journal USD drawdown. Individual rules rank by rule-eligible count, with two distinct performance samples per row. Rankings use decimal values before display rounding. No-loss profit factor sorts above finite values. Undefined results follow usable values in either direction and unavailable results follow undefined values. The optional minimum removes groups before sorting and paging, with exclusions explicitly counted. The independent small-sample warning defaults to 30. A minimum of zero includes every observed combination and count group.

Group pages contain ten rows. Drill-down pages contain 30 positions from the same matching predicate and canonical journal order, reversed for newest trade date first. The exact combination URL key is a SHA-256 digest of the strategy ID and canonical rule set. Historical membership resolves the key within the authorized snapshot. Individual rule drill-down validates the rule against contributing versions. Explorer validates each requested ID against the selected strategy. UTC presets are resolved to inclusive dates in drill-down links. Counts reconcile with the matching positions when the data and filters are unchanged. Edits and soft deletion affect subsequent reports.

The selected/unselected and Explorer comparisons show observed differences in win rate as percentage points, and in USD and net R expectancy where both values are defined. The ranking observation uses the complete filtered population, including groups beyond the current page. Sample warnings, historical changes, overlapping rule membership, selection bias, different risk sizes and overfitting inform interpretation. Descriptive comparisons do not supply a statistical significance test, causal conclusion or prediction.

## Data access and limits

A valid report reads one owner-scoped journal snapshot after validating scope metadata. Typical data calls include one metadata read and one snapshot. The combination view can make an additional paged owned-rule metadata read for the Explorer. Version comparison can make two additional paged metadata reads for immutable version names and definitions. Those reads allow comparison of published versions with no positions in the chosen period. Exact version scopes restrict the version report to that version. The all-versions scope enables comparison of any two published definitions. Client charts receive bounded point values. Other research views render bounded rows on the server. Ranked views compute the selected metric before paging and hydrate the visible ten groups. The diamond beside an affected group or denominator uses the threshold in the shared sample legend. See [analytics readiness](ANALYTICS_READINESS.md).

The journal snapshot retains its existing 20,000-position and 32 MiB bounds. Additional version metadata is paged in batches of 500 and bounded at 20,000 records. The detailed rule metadata also has a 32 MiB bound. Very large scopes can exceed these response limits. The existing journal occupancy cap applies to drill-down because it shares the analytics snapshot. Narrowing the filters, account or UTC period reduces the trade snapshot. Strategy Builder remains available for version details.

## Reference fixture

Version 1 has A and B. Version 2 renames A while retaining the UUID, removes B and adds C. The six independent expectations are $150 net P&L, 3 wins, 2 losses, 1 zero, 50% win rate, $300 positive net P&L, $150 absolute losing P&L, profit factor 2 and $25 USD expectancy.

| Rule | Eligible | Selected | Eligible unselected | Missing-rule exclusions |
| --- | ---: | --- | --- | ---: |
| A | 6 | 3, +$200, 66.67% wins | 3, −$50, 33.33% wins | 0 |
| B | 4 | 2, +$150, 100% wins | 2, −$50, 0% wins | 2 |
| C | 2 | 2, +$50, 50% wins | 0, undefined expectancy and win rate | 4 |

There are six observed exact combinations. Exact A has −$50, Contains A has +$200 and Exact A+B has +$100. The zero-, one- and two-rule partitions total $0, −$100 and +$250. Versions 1 and 2 contribute $100 and $50 respectively.

## Local benchmark

The guarded `npm.cmd run benchmark:strategy-lab` command uses disposable Supabase on loopback. PostgreSQL seeds 100, 1,000 and 10,000 positions per strategy, with two strategies and separate accounts. Each strategy has two versions with 16 rules per version. The next version renames one rule, retains 14 IDs and replaces two definitions. One dataset repeats up to 24 exact selections. The stress dataset uses a different observed combination for each position. Positions vary by date, direction, instrument, partial exits and offsetting fees. The benchmark analyzes observed positions.

One first and 15 warm observations are collected per case. The SQL measurement runs the authorized journal snapshot and measures its uncompressed JSON. The calculation measurement starts from one already parsed snapshot and includes the same report composition used by the page. The second drill-down page is tested where the dataset permits it. The chart column measures serialized point props. Other views render result rows on the server. These local measurements cover SQL and report computation. The Chromium suite verifies browser behavior separately.

## Measured results

The final run took 160.6 seconds on Windows with Node.js 22.23.2 and Docker PostgreSQL 17.12 with 128 MB shared buffers. Each cell reports warm median / p95 in milliseconds, followed by maximum uncompressed bytes. SQL bytes describe the input snapshot. The remaining bytes describe the computed report before rendering.

### Repeated selections

24, 24, 24 observed combinations at the three dataset sizes.

| Operation | 100 positions | 1,000 positions | 10,000 positions |
| --- | ---: | ---: | ---: |
| SQL snapshot | 4.440 / 5.225 · 80,190 B | 27.668 / 30.011 · 774,084 B | 294.314 / 333.086 · 7,711,962 B |
| Overview | 1.662 / 2.205 · 11,011 B | 6.774 / 7.894 · 22,639 B | 65.538 / 72.866 · 22,917 B |
| Individual rules | 5.522 / 6.516 · 40,419 B | 38.926 / 41.768 · 41,429 B | 965.489 / 1060.925 · 41,796 B |
| Exact grouping and net-R ranking | 1.605 / 2.017 · 25,580 B | 6.367 / 7.462 · 26,125 B | 162.319 / 206.351 · 26,376 B |
| Contains and eligible reference | 1.466 / 1.847 · 27,456 B | 10.158 / 11.874 · 27,527 B | 256.152 / 289.245 · 28,734 B |
| Rule counts | 0.871 / 1.078 · 9,922 B | 6.765 / 7.518 · 10,670 B | 214.830 / 260.619 · 10,830 B |
| Version comparison | 0.712 / 1.088 · 4,846 B | 6.573 / 7.119 · 4,911 B | 220.610 / 254.166 · 4,983 B |
| Contains drill-down page | 0.031 / 0.049 · 8,048 B | 0.166 / 0.195 · 8,046 B | 2.525 / 3.595 · 8,048 B |

### Distinct combinations

100, 1,000, 10,000 observed combinations at the three dataset sizes.

| Operation | 100 positions | 1,000 positions | 10,000 positions |
| --- | ---: | ---: | ---: |
| SQL snapshot | 4.206 / 4.493 · 84,736 B | 29.319 / 30.595 · 890,226 B | 324.229 / 377.439 · 9,485,766 B |
| Overview | 0.644 / 1.019 · 11,011 B | 6.087 / 6.457 · 22,639 B | 179.023 / 243.887 · 22,917 B |
| Individual rules | 4.566 / 4.814 · 38,426 B | 39.348 / 43.838 · 38,421 B | 1072.733 / 1154.010 · 38,284 B |
| Exact grouping and net-R ranking | 2.394 / 2.963 · 25,583 B | 24.977 / 27.748 · 31,070 B | 749.465 / 869.720 · 38,605 B |
| Contains and eligible reference | 1.356 / 2.207 · 30,248 B | 11.523 / 11.926 · 36,439 B | 285.425 / 398.472 · 43,460 B |
| Rule counts | 0.818 / 1.114 · 14,128 B | 7.222 / 7.546 · 20,462 B | 206.642 / 253.887 · 21,822 B |
| Version comparison | 0.698 / 0.869 · 4,834 B | 6.475 / 6.839 · 4,899 B | 178.099 / 211.814 · 4,971 B |
| Contains drill-down page | 0.028 / 0.029 · 7,935 B | 0.058 / 0.072 · 7,937 B | 2.857 / 3.978 · 7,939 B |

The Overview's chart props measured 4,031, 9,502, 9,741 bytes, respectively. Rule, combination, version and trade views use server-rendered result rows. Their figures and tables need no separate chart-data payload. The drill-down now applies membership and projects the requested trade page without rebuilding subgroup and reference metrics. At 10,000 trades its median dropped from 123.707 ms to 2.525 ms with repeated selections, and from 120.024 ms to 2.857 ms with distinct combinations. SQL snapshot cost is measured separately.
