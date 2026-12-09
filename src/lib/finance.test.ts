import { describe, expect, it } from 'vitest';
import { decimal, roundUsd } from './finance';

describe('USD rounding', () => {
  it.each([
    ['100199.94995', '100199.95'],
    ['1.005', '1.01'],
    ['-1.005', '-1.01'],
    ['-0.004', '0.00'],
    ['9999999999999999.985', '9999999999999999.99'],
  ])('rounds %s to %s', (value, expected) => expect(roundUsd(value)).toBe(expected));

  it.each(['1e3', 'NaN', 'Infinity', '1,00', ''])('rejects %s', (value) => {
    expect(() => decimal(value)).toThrow();
  });
});
