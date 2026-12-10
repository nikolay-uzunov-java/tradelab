import { expect, it } from 'vitest';
import { ledgerDate, readMovement } from './ledger';

function movement(type: string, amount: string, reason?: string, confirmed = false) {
  const form = new FormData();
  form.set('movement_type', type);
  form.set('amount', amount);
  if (reason) form.set('reason', reason);
  if (confirmed) form.set('confirmed', 'on');
  return form;
}

it('keeps exact USD cents at the declared range boundary', () => {
  expect(readMovement(movement('deposit', '9999999999999999.99'))).toEqual({
    type: 'deposit', amount: '9999999999999999.99', date: null, reason: null,
  });
  expect(readMovement(movement('adjustment', '-0.01', '  Journal correction  ', true)).amount).toBe('-0.01');
});

it.each(['0', '-0.01', '1.001', '10000000000000000', 'Infinity', '1e2', '1,200.20'])(
  'rejects invalid withdrawal amount %s',
  (value) => expect(() => readMovement(movement('withdrawal', value))).toThrow(),
);

it('requires a meaningful reason and confirmation for adjustments', () => {
  expect(() => readMovement(movement('adjustment', '-1', '\u0085\u00a0', true))).toThrow(/confirm/);
  expect(() => readMovement(movement('adjustment', '1', 'Correction'))).toThrow(/confirm/);
  expect(() => readMovement(movement('adjustment', '1', 'a'.repeat(501), true))).toThrow(/500/);
});

it('validates actual calendar days without time-zone conversions', () => {
  expect(ledgerDate('2028-02-29')).toBe('2028-02-29');
  expect(ledgerDate('')).toBeNull();
  expect(() => ledgerDate('2026-02-29')).toThrow();
  expect(() => ledgerDate(['2026-01-01'])).toThrow();
});
