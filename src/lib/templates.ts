import { isStrategyId, strategyOffset } from './strategies';
import {
  readActiveTargetPlan, readRiskPercentage, readTradeConfiguration, readTradeText, validateTargetPlan,
  type TargetPlan, type TradeDetail, type TradeOptions, type TradeStrategy,
} from './trades';

export const templatesPath = '/dashboard/templates';

export type TemplateConfiguration = ReturnType<typeof readTradeConfiguration> & { risk_pct: string; targets: TargetPlan[] };
export type TradeTemplate = TemplateConfiguration & {
  id: string; name: string; description: string | null; account: string; strategy: string;
  revision: number; updated_at: string; current_version: number; archived: boolean;
};

export type LoadedTemplate = { template: TradeTemplate; account: TradeOptions['accounts'][number]; strategy: TradeStrategy };

export function readTemplate(form: FormData) {
  if (form.get('risk_mode') === 'fixed') throw new Error('Trade templates use percentage risk. Select that mode to save a template.');
  const risk = form.get('risk_pct');
  const targets = validateTargetPlan(readActiveTargetPlan(form));
  return {
    ...readTradeConfiguration(form),
    name: readTradeText(form, 'template_name', 'Template name', 120),
    description: readTradeText(form, 'template_description', 'Template description', 4000, true) || null,
    risk_pct: readRiskPercentage(typeof risk === 'string' ? risk : '').toFixed(),
    targets: targets.map(({ portion, rr }) => ({ allocation_pct: portion.toFixed(), planned_rr: rr.toFixed() })),
  };
}

export function configurationFromTrade(trade: TradeDetail): TemplateConfiguration {
  const { account_id, strategy_id, strategy_version, instrument, direction, session_name, risk_pct,
    higher_timeframe, lower_timeframe, rules, exits } = trade;
  return { account_id, strategy_id, strategy_version, instrument, direction, session_name, risk_pct,
    higher_timeframe, lower_timeframe, rule_ids: rules.flatMap(({ id }) => id ? [id] : []),
    targets: exits.map(({ allocation_pct, planned_rr }) => ({ allocation_pct, planned_rr })),
  };
}

export function matchVersionRules(before: TradeStrategy | null, after: TradeStrategy, selected: string[]) {
  const previous = new Map(before?.rules.map((rule) => [rule.id, rule]));
  const next = new Map(after.rules.map((rule) => [rule.id, rule]));
  return {
    selected: selected.filter((id) => next.has(id)),
    removed: [...previous].filter(([id]) => !next.has(id)).map(([, rule]) => rule.name),
    changed: [...next].filter(([id, rule]) => {
      const earlier = previous.get(id);
      return earlier && (earlier.name !== rule.name || earlier.description !== rule.description);
    }).map(([, rule]) => rule.name),
    added: [...next].filter(([id]) => !previous.has(id)).map(([, rule]) => rule.name),
  };
}

export function templateFilters(query: Record<string, unknown>) {
  const { page, offset } = strategyOffset(query.page);
  return {
    page, offset, q: typeof query.q === 'string' ? [...query.q.trim()].slice(0, 120).join('') : '',
    account: isStrategyId(query.account) ? query.account : '',
    strategy: isStrategyId(query.strategy) ? query.strategy : '',
    sort: query.sort === 'name' ? 'name' : 'updated',
  };
}
