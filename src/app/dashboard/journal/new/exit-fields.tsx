import { exitOutcomes, type ExitDraft } from '@/lib/trades';
import { TargetPlanFields } from '../target-plan-fields';

export function ExitFields({ target, index, single, change }: {
  target: ExitDraft; index: number; single: boolean; change: (patch: Partial<ExitDraft>) => void;
}) {
  const prefix = 'tp' + (index + 1) + '_';
  return (
    <fieldset className="strategy-rule form-grid">
      <legend>TP{index + 1}</legend>
      <div className="journal-fields">
        <TargetPlanFields target={target} index={index} single={single} change={change} />
        <label>Target price
          <input name={prefix + 'take_profit_price'} value={target.take_profit_price} inputMode="decimal" maxLength={40}
            onChange={(event) => change({ take_profit_price: event.target.value })} /></label>
        <label>Exit result
          <select name={prefix + 'outcome'} value={target.outcome} required onChange={(event) => change({ outcome: event.target.value, actual_r: '' })}>
            <option value="">Select an exit result</option>
            {Object.entries(exitOutcomes).map(([outcome, label]) => <option key={outcome} value={outcome}>{label}</option>)}
          </select></label>
        {(target.outcome === 'tp' || target.outcome === 'custom') && <label>Actual realized R
          <input name={prefix + 'actual_r'} value={target.actual_r} required={target.outcome === 'custom'} inputMode="decimal" maxLength={40}
            placeholder={target.outcome === 'tp' ? 'Defaults to planned RR' : undefined}
            onChange={(event) => change({ actual_r: event.target.value })} /></label>}
      </div>
    </fieldset>
  );
}
