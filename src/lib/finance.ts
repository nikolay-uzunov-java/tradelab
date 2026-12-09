import Decimal from 'decimal.js';

const FinancialDecimal = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });

export function decimal(value: string) {
  if (!/^-?\d+(?:\.\d+)?$/.test(value) || value.length > 40) {
    throw new Error('Enter a decimal number using a period.');
  }
  return new FinancialDecimal(value);
}

export function roundUsd(value: Decimal.Value) {
  const rounded = new FinancialDecimal(value).toDecimalPlaces(2);
  return rounded.isZero() ? '0.00' : rounded.toFixed(2);
}
