export const labReference = [
  { version: 1, selections: ['A', 'B'], pnl: 100 },
  { version: 1, selections: ['A'], pnl: -50 },
  { version: 1, selections: ['B'], pnl: 50 },
  { version: 1, selections: [], pnl: 0 },
  { version: 2, selections: ['A', 'C'], pnl: 150 },
  { version: 2, selections: ['C'], pnl: -100 },
] as const;