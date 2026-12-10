import type { TemplateConfiguration, TradeTemplate } from '../../src/lib/templates';
import type { LocalClient } from './local';

type TemplateInput = TemplateConfiguration & Pick<TradeTemplate, 'name' | 'description'>;

export function templateInput(account: string, strategy: string, overrides: Partial<TemplateInput> = {}): TemplateInput {
  return {
    name: 'London breakout', description: 'Reusable setup', account_id: account, strategy_id: strategy, strategy_version: 1,
    rule_ids: [], instrument: 'ETH/USDT', direction: 'long', session_name: 'London', risk_pct: '5',
    higher_timeframe: '4h', lower_timeframe: '3m',
    targets: [{ allocation_pct: '100', planned_rr: '3' }], ...overrides,
  };
}

export function mutateTemplate(client: LocalClient, id: string, expected: number,
  input: ReturnType<typeof templateInput> | null, request = crypto.randomUUID()) {
  return client.rpc('mutate_trade_template', { p_id: id, p_expected: expected, p_request: request, p_input: input });
}

export function loadTemplate(client: LocalClient, id: string) {
  return client.rpc('load_trade_template', { p_id: id });
}