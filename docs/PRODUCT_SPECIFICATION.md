# Product specification

TradeLab is a commercial-ready trading journal centered on deterministic statistical optimization of each trader's strategies. The application uses a responsive navy and charcoal interface with teal controls, green gains, red losses and accessible typography. English and Bulgarian interfaces are planned. Navigation includes Overview, Trade Journal, Strategy Builder, Strategy Lab, Advanced Analytics, Backtesting, Calendar, Accounts, Templates and Settings. Real accounts always start without generated trades.

Phase 1 includes email registration and confirmation, sign-in and sign-out, password recovery by email and authenticated password changes in Settings. Account balances and risk retain exact decimal precision. Risk inputs display only meaningful fractional digits.

## Accounts and strategies

Users can create multiple Personal, Demo, Backtesting and Prop Firm accounts in USD with initial and current balances and default risk. Phase 2.4 adds deposits, withdrawals, confirmed balance adjustments with a reason, and paginated financial history with date and movement-type filters. Opening and current balances are read-only after account creation. Withdrawals cannot exceed the positive available balance. Valid trade losses and corrections can leave a negative balance. These entries are journal records and involve no transfer of money.

Users can create unlimited strategies and entry rules with names and descriptions. Each trade independently selects the rules it fulfilled. Immutable versions preserve the strategy and rule definitions applicable to historical trades.

Phase 2.1 supports creating, viewing, editing, duplicating, archiving and restoring strategies with history and active/archived filters. Rules contain a name, optional description, stable identity and display order. There are no generated strategies or rules, weights, categories or mandatory rules. Future trades can select any subset, including zero and all rules. Exact combinations use stable identities as a set, independent of display order.

## Trading journal

Manual entries capture account, instrument, strategy, direction (Long or Short), selected rules, balance before trade, risk percentage and monetary risk, planned RR, realized R, outcome (Win, Loss, Break Even or custom), session, optional entry/stop-loss/take-profit prices, fees and commissions, and notes. Support edit, deletion, history and filters.

Each trade supports a single target or multiple targets, including independent TP1 and TP2 planned RR and configurable allocations. Each portion records Take Profit, Stop Loss, Break Even or custom R. Aggregate weighted realized R and net USD and percentage returns. Count the position once across all partial exits.

Record higher timeframes for market structure and lower timeframes for entry, including custom timeframes. Store duration as separate days, hours and minutes on input, with optional entry and exit timestamps. Report average duration and approximate candles for timeframes with a defined duration.

Phase 2.2 records completed positions and provides paginated read-only views. The form supports explicit historical strategy selection, independent fulfilled-rule checkboxes, historical balance override, and one or two exits. A user-supplied outcome label is independent of net P&L. Optional prices are reference inputs. Duration uses normalized days, hours and minutes, with UTC timestamps validated against duration when both are supplied. Trade modification and advanced filters are Phase 2.3. Account balance settlement is Phase 2.4.

Phase 2.3 allows editing all journal inputs, viewing immutable revisions, moving trades to Deleted trades and restoring them. Changes preserve historical balance and risk by default. URL-based search and filters can be combined with sorting and pagination. Computed result filters use net P&L rather than the outcome label. Default future analytics exclude deleted trades.

## Account settlement

A newly recorded trade posts its authoritative net P&L to the selected account. A settled edit posts the difference, or reverses the previous settlement and posts the full new result when changing accounts. Deletion reverses the settled result. Restoration reapplies it. Zero P&L and non-financial edits produce no movement. Historical trade balances are independent of actual current and ledger balances. The form previews the expected financial effect and requires nonnegative historical risk inputs even if the current account balance is negative.

The migration preserves existing account balances and labels the difference between initial and current balance as a migration adjustment. Existing trades remain financially inactive until the owner explicitly confirms that an active trade's P&L has never been reflected in the account. Past revisions retain the original trade metrics.

## Trade templates

Create, view, edit, duplicate, delete and load named templates with optional descriptions. The Templates list supports search, account and strategy filters, sorting and pagination. Templates store account, instrument, direction, session, risk, timeframes, exact strategy version, selected rule identities and the plan for one or two active targets. Use an active trade or a new trade draft as a starting point. The template description is independent of trade notes.

On load, default the historical balance to the account's latest actual balance and keep the saved risk. The user can explicitly load the current account default risk. A negative actual balance leaves the historical balance empty for valid nonnegative input. Show warnings for archived strategies and newer versions. A version switch retains matching rule IDs, drops unavailable rules and leaves new rules unselected.

Templates omit historical money values, trade dates, timestamps, duration, prices, realized outcomes and R, fees, notes and results. A loaded draft starts with today's UTC date, zero costs and zero duration, and requires a separately chosen outcome for every active target. Warn before replacing a changed draft. Recording a completed trade uses the normal journal and settlement workflow.

## Analytics

The dashboard reports net P&L, percentage returns, win rate, profit factor, expectancy, maximum drawdown, average planned RR, an equity curve, recent trades and strategy performance. Strategy Lab researches individual rules, selected rule count, exact combinations and historical versions. Advanced Analytics groups historical results by trading conditions and supports combined rule and timeframe analysis. Reports show monetary and percentage returns, realized R and sample sizes. Statistical guidance flags insufficient data, selection bias and overfitting. Historical performance provides no guarantee of future results.

Phase 3.1 provides a shared read-only engine for these screens. Journal analysis defaults to active positions including unsettled legacy positions. Actual account results use posted ledger movements, with raw balance, trading P&L and cash-flow-adjusted returns presented separately. Account-type aggregation requires an explicit scope. The [analytics specification](ANALYTICS_SPECIFICATION.md) defines the data contract and the remaining multi-account performance limitation.

Overview exposes the analytics engine via an explicit account or account-type selection, inclusive UTC period and trade filters. Account-level returns and drawdown use the posting period for a single account. Strategy summaries and the most recent eligible trades link to their original versions and the same journal scope. Chart points are sampled after finding full-series drawdowns, and sample warnings stay visible near the journal performance view.

Strategy Lab supports rule-selected and eligible-unselected comparisons, observed exact combinations, custom exact and contains selection, rule counts and version comparisons. The results expose samples, excluded positions, historical definitions and exact trade membership. Ranking and minimum samples are user-controlled. See the [Strategy Lab specification](STRATEGY_LAB.md).

Advanced Analytics covers independent HTF/LTF and pair reports with an observed-pair heatmap, planned and net R intervals, recorded target outcomes, duration with approximate fixed-interval candle counts, sessions, instruments and direction. Combined analysis supports up to three dimensions with exact observed groups, optional historical rule matching, ranking, samples and drill-down. It uses current eligible journal positions and preserves exact historical strategy and rule references. See the [Advanced Analytics specification](ADVANCED_ANALYTICS.md).

Backtesting Workspace supports organized manual historical research. Managed projects each have one dedicated Backtesting account and reusable settings for an exact historical strategy version, risk, timeframes and planned exits. Quick entry checks the actual virtual balance and requires explicit exit outcomes. Existing Backtesting accounts remain standalone research workspaces. Testing days and project comparisons use shared journal and ledger analytics. See the [Backtesting Workspace specification](BACKTESTING_WORKSPACE.md).

## Financial definitions

Use decimal arithmetic and PostgreSQL numeric columns. Round USD half-up to cents (100199.94995 rounds to 100199.95). Retain decimal precision in risk percentages and RR. Compute risk amount from balance before trade × risk percentage ÷ 100. Planned RR expresses target reward divided by planned stop risk. Each portion contributes its allocation fraction times its outcome R to weighted realized R. Allocations sum to exactly 100%. A target uses its realized reward multiple, a full stop uses −1 R, and break even uses 0 R before fees. Net P&L equals risk amount × weighted realized R minus fees and commissions, rounded once at settlement. Net R divides net P&L by positive risk amount. Trade return divides net P&L by positive balance before trade. Metrics with zero or unavailable denominators are undefined. Store planned RR independently of realized R.

The default win rate counts closed trades with positive net P&L divided by all closed trades with known net P&L, including zero and custom outcomes. Profit factor divides gross positive net P&L by the absolute sum of negative net P&L. Expectancy is average net R over eligible trades, alongside mean USD P&L if displayed. Maximum drawdown is the largest peak-to-subsequent-trough decline on the chosen equity series. Average planned RR uses closed trades with valid planned RR, weighted by position fractions within each trade. TP hit rates use trades eligible for the target as denominator and show eligible counts. Account-level returns and drawdown need cash-flow-adjusted series when deposits and withdrawals are supported.

## Trading Calendar

The [Trading Calendar](TRADING_CALENDAR.md) reconciles positions on historical trade dates with daily and Monday-based weekly totals clipped to the selected month. Select an individual account, managed Backtesting project, standalone workspace or explicit account types. Inspect the contributing trades and compare a single account's actual UTC postings in a separate view. Project quick entry preserves the selected date and respects lifecycle controls.

## Portable user data

Settings provides a counts preview and a complete [JSON v1 backup](JSON_BACKUP.md) of the signed-in user's business data, including deleted positions, all revisions, historical rules and ledger entries. A download must be internally consistent or fail in full. Do not retain a server copy or include authentication or request secrets. Explain that the file is unencrypted.

[Restore from Backup](JSON_RESTORE.md) supports full v1 restoration into the current authenticated user's empty workspace. Validation shows the archive metadata, eligibility, record counts and account balances before explicit confirmation. Preserve the complete financial history under fresh IDs. Empty files have no effect. Reject merging, partial import, replacement, repeated insertion and automatic settlement of old positions.

## CSV reports

Export complete filtered journal positions, account ledger activity, strategy versions, Backtesting workspace results and daily calendar statistics. Preserve exact amounts and historical definitions. Keep deleted trades in their own explicit report. CSV is for analysis. Use JSON for recovery. See [CSV export](CSV_EXPORT.md).

## Additional modules and future features

Import from the TradeLab v1.6 HTML prototype remains future work. Future image features include Trade Capture from TradingView and exchange screenshots, automatic form completion, multiple HTF and LTF screenshots, and AI rule recognition. Later services include AI Trade Review, AI Trading Coach, AI Strategy Optimizer, automatic exchange and broker imports, Stripe subscriptions, Free/Pro/Elite plans and an administration dashboard.
