import type { TargetPlan } from '@/lib/trades';

export function TargetPlanFields({ target, index, single, change }: {
  target: TargetPlan; index: number; single: boolean; change: (patch: Partial<TargetPlan>) => void;
}) {
  const prefix = 'tp' + (index + 1) + '_';
  return <>
    <label>Allocation (%)
      <input name={prefix + 'allocation_pct'} value={single ? '100' : target.allocation_pct} readOnly={single} required
        inputMode="decimal" maxLength={40} onChange={(event) => change({ allocation_pct: event.target.value })} /></label>
    <label>Planned RR
      <input name={prefix + 'planned_rr'} value={target.planned_rr} required inputMode="decimal" maxLength={40}
        onChange={(event) => change({ planned_rr: event.target.value })} /></label>
  </>;
}