# Strategy Lab

## Scope and views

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

A valid report reads one owner-scoped journal snapshot after validating scope metadata. Typical data calls include two metadata reads and one snapshot. The combination view can make an additional paged owned-rule metadata read for the Explorer. Version comparison can make two additional paged metadata reads for immutable version names and definitions. Those reads allow comparison of published versions with no positions in the chosen period. Exact version scopes restrict the version report to that version. The all-versions scope enables comparison of any two published definitions. Client charts receive bounded point values. Other research views render bounded rows on the server.

The journal snapshot retains its existing 20,000-position and 32 MiB bounds. Additional version metadata is paged in batches of 500 and bounded at 20,000 records. The detailed rule metadata also has a 32 MiB bound. Very large scopes can exceed these response limits. The existing journal occupancy cap applies to drill-down because it shares the analytics snapshot. Narrowing the filters, account or UTC period reduces the trade snapshot. Strategy Builder remains available for version details.

## Reference fixture

Version 1 has A and B. Version 2 renames A while retaining the UUID, removes B and adds C. The six independent expectations are $150 net P&L, 3 wins, 2 losses, 1 zero, 50% win rate, $300 positive net P&L, $150 absolute losing P&L, profit factor 2 and $25 USD expectancy.

| Rule | Eligible | Selected | Eligible unselected | Missing-rule exclusions |
| --- | ---: | --- | --- | ---: |
| A | 6 | 3, +$200, 66.67% wins | 3, −$50, 33.33% wins | 0 |
| B | 4 | 2, +$150, 100% wins | 2, −$50, 0% wins | 2 |
| C | 2 | 2, +$50, 50% wins | 0, undefined expectancy and win rate | 4 |

There are six observed exact combinations. Exact A has −$50, Contains A has +$200 and Exact A+B has +$100. The zero-, one- and two-rule partitions total $0, −$100 and +$250. Versions 1 and 2 contribute $100 and $50 respectively.