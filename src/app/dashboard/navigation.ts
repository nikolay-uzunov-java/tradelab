export const plannedSections = {
  journal: 'Trade Journal',
  strategies: 'Strategy Builder',
  'strategy-lab': 'Strategy Lab',
  backtesting: 'Backtesting',
  calendar: 'Calendar',
  templates: 'Templates',
  settings: 'Settings',
} as const;

export const navigation = [
  ['', 'Overview'],
  ['journal', plannedSections.journal],
  ['strategies', plannedSections.strategies],
  ['strategy-lab', plannedSections['strategy-lab']],
  ['backtesting', plannedSections.backtesting],
  ['calendar', plannedSections.calendar],
  ['accounts', 'Accounts'],
  ['templates', plannedSections.templates],
  ['settings', plannedSections.settings],
] as const;
