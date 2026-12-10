import { expect, it } from 'vitest';
import { moveRule, parseDefinition, strategyNumber, strategyOffset } from './strategies';

const ruleId = '00000000-0000-4000-8000-000000000021';

function definition(rules: unknown, name = '  Breakout  ') {
  const form = new FormData();
  form.set('name', name);
  form.set('description', '  ');
  form.set('rules', JSON.stringify(rules));
  return form;
}

it('normalizes names and optional descriptions and allows a strategy with no rules', () => {
  expect(parseDefinition(definition([]))).toEqual({ name: 'Breakout', description: null, rules: [] });
});

it('preserves ordered rule identities and differentiates new rules', () => {
  expect(parseDefinition(definition([
    { id: ruleId, name: ' B ', description: ' revised ' }, { name: 'A' },
  ])).rules).toEqual([
    { id: ruleId, name: 'B', description: 'revised' }, { id: null, name: 'A', description: null },
  ]);
});

it('rejects invalid names, rule lists and duplicate identities', () => {
  expect(() => parseDefinition(definition([], '\u0085\u00a0'))).toThrow('Strategy name');
  expect(() => parseDefinition(definition([{ name: ' ' }]))).toThrow('Rule 1 name');
  expect(() => parseDefinition(definition(null))).toThrow('rules could not be read');
  expect(() => parseDefinition(definition([{ id: ruleId, name: 'A' }, { id: ruleId, name: 'B' }]))).toThrow('repeated');
});

it('reorders without mutating the list and keeps stable objects', () => {
  const list = [{ name: 'A' }, { name: 'B' }];
  const moved = moveRule(list, 1, -1);
  expect(moved).toEqual([list[1], list[0]]);
  expect(moved[0]).toBe(list[1]);
  expect(moveRule(list, 0, -1)).toBe(list);
  expect(list[0].name).toBe('A');
});

it('rejects invalid version values and computes a bounded database offset', () => {
  expect(strategyNumber('2.5')).toBeNull();
  expect(strategyNumber('2147483648')).toBeNull();
  expect(strategyOffset('2')).toEqual({ page: 2, offset: 30 });
  expect(strategyOffset('2147483647').offset).toBeLessThan(2147483647);
});
