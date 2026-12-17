export function SampleFlag() {
  return <span className="text-amber-200" title="Small sample">
    <span aria-hidden="true"> ◆</span><span className="sr-only"> Small sample</span>
  </span>;
}

export function SampleGuide({ count, threshold }: { count: number; threshold: number }) {
  return <p className="muted text-sm">
    {count < threshold && <strong className="text-amber-200">Small sample · {count} eligible positions. </strong>}
    <SampleFlag /> marks fewer than {threshold} eligible positions for a group or metric.
    This threshold is a heuristic. Historical differences can arise by chance.
  </p>;
}
