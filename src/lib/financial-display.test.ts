import { expect, it } from 'vitest';
import { formatRatio, formatUsd } from './financial-display';

it.each([
  ['1250.75', '$1,250.75'], ['62.5375', '$62.54'], ['-1234567.005', '-$1,234,567.01'],
  ['9999999999999999.99', '$9,999,999,999,999,999.99'], ['-0.004', '$0.00'],
])('formats exact USD strings %s for display', (input, value) => expect(formatUsd(input)).toBe(value));

it('adds a profit sign only when the rounded amount is positive', () => {
  expect(formatUsd('150', true)).toBe('+$150.00');
  expect(formatUsd('0', true)).toBe('$0.00');
});

it('rounds displayed ratios without converting to floating point', () => {
  expect(formatRatio('3.935')).toBe('3.94');
  expect(formatRatio('-1.005')).toBe('-1.01');
  expect(formatRatio('0.000000000001')).toBe('0.00');
});
