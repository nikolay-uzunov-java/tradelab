import { metricValue } from './dashboard-display';
import { observedDifference } from './lab-analysis';
import { number } from './metrics';
import type { Metric } from './types';

export function describeObservedDifference({ name, observed, reference, unit, first, second }: {
  name: string; observed: Metric; reference: Metric; unit: 'pp' | 'usd' | 'r'; first: string; second: string;
}) {
  const difference = observedDifference(observed, reference);
  if (!difference) return name + ' comparison is undefined in this scope (' +
    first + ' n=' + observed.eligible + ', ' + second + ' n=' + reference.eligible + ').';
  const value = number(difference.delta);
  const magnitude = unit === 'pp' ? metricValue(value.abs().toFixed(), 'number') + ' percentage points'
    : metricValue(value.abs().toFixed(), unit);
  const metric = name === 'Win rate' ? 'win rate' : name === 'Net R expectancy' ? 'net R expectancy' : name;
  return 'Observed ' + metric + ' in this scope was ' +
    (value.isZero() ? 'equal' : magnitude + (value.isPositive() ? ' higher' : ' lower')) +
    ' for ' + first + ' (n=' + difference.observed + ') compared with ' + second + ' (n=' + difference.reference + ').';
}