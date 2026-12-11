import Decimal from 'decimal.js';

export const FinancialDecimal = Decimal.clone({ precision: 64, rounding: Decimal.ROUND_HALF_UP });

export function decimal(value: string) {
  if (!/^-?\d+(?:\.\d+)?$/.test(value) || value.length > 40) {
    throw new Error('Enter a decimal number using a period.');
  }
  return new FinancialDecimal(value);
}

export function roundUsd(value: Decimal.Value) {
  return roundDecimal(value, 2);
}

export function roundDecimal(value: Decimal.Value, places: number) {
  const rounded = new FinancialDecimal(value).toDecimalPlaces(places);
  return (rounded.isZero() ? new FinancialDecimal(0) : rounded).toFixed(places);
}
