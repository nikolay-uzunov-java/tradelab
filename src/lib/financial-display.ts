import { roundDecimal, roundUsd } from './finance';

export function formatUsd(value: string, signed = false) {
  const rounded = roundUsd(value);
  const [whole, cents] = rounded.replace(/^-/, '').split('.');
  const prefix = rounded.startsWith('-') ? '-' : signed && rounded !== '0.00' ? '+' : '';
  return prefix + '$' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + cents;
}

export function formatRatio(value: string) {
  return roundDecimal(value, 2);
}
