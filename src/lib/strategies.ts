export const strategyPath = '/dashboard/strategies';
export const strategyPageSize = 30;
export const nameLimit = 120;
export const descriptionLimit = 4000;

export type Rule = { id: string | null; name: string; description: string | null };
export type Definition = { name: string; description: string | null; rules: Rule[] };

export type StrategySummary = {
  id: string;
  archived: boolean;
  current_version: number;
  updated_at: string;
  name: string;
  description: string | null;
};

export type StrategyDetail = StrategySummary & Definition & {
  version: number;
  created_at: string;
  published_at: string;
  history: { version: number; name: string; created_at: string }[];
};

export function isStrategyId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
}

export function strategyNumber(value: unknown) {
  if (typeof value !== 'string' || !/^\d+$/.test(value)) return null;
  const number = Number(value);
  return number > 0 && number <= 2147483647 ? number : null;
}

export function strategyOffset(value: unknown) {
  const page = Math.min(strategyNumber(value) ?? 1, Math.floor(2147483647 / strategyPageSize));
  return { page, offset: (page - 1) * strategyPageSize };
}

function text(value: unknown, limit: number, label: string, required = false) {
  const cleaned = typeof value === 'string' ? value.replace(/^[\s\u0085]+|[\s\u0085]+$/g, '') : null;
  if (cleaned === null || cleaned.includes('\0') || (required && !cleaned) || [...cleaned].length > limit) {
    throw new Error(required ? label + ' must contain 1 to ' + limit + ' characters.' : label + ' must contain at most ' + limit + ' characters.');
  }
  return cleaned;
}

export function parseDefinition(form: FormData): Definition {
  const name = text(form.get('name'), nameLimit, 'Strategy name', true);
  const description = text(form.get('description') ?? '', descriptionLimit, 'Strategy description') || null;
  const input = form.get('rules');
  let rules: unknown;
  try {
    if (typeof input !== 'string') throw new Error();
    rules = JSON.parse(input) as unknown;
  } catch {
    throw new Error('The rules could not be read. Reload the page and try again.');
  }
  if (!Array.isArray(rules)) throw new Error('The rules could not be read. Reload the page and try again.');

  const ids = new Set<string>();
  return {
    name, description,
    rules: rules.map((rule: unknown, index) => {
      if (!rule || typeof rule !== 'object' || !('name' in rule)) throw new Error('Invalid rule.');
      const id = 'id' in rule ? rule.id : null;
      if (id !== null) {
        if (!isStrategyId(id) || ids.has(id.toLowerCase())) throw new Error('Invalid or repeated rule identity.');
        ids.add(id.toLowerCase());
      }
      return {
        id,
        name: text(rule.name, nameLimit, 'Rule ' + (index + 1) + ' name', true),
        description: text('description' in rule ? rule.description ?? '' : '', descriptionLimit, 'Rule ' + (index + 1) + ' description') || null,
      };
    }),
  };
}

export function moveRule<T>(rules: T[], index: number, direction: -1 | 1) {
  const target = index + direction;
  if (index < 0 || index >= rules.length || target < 0 || target >= rules.length) return rules;
  const reordered = [...rules];
  [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
  return reordered;
}
