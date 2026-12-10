export const plannedSections = {
  'strategy-lab': 'Strategy Lab',
  backtesting: 'Backtesting',
  calendar: 'Calendar',
  templates: 'Templates',
} as const;

export const navigation = [
  ['', 'Overview'],
  ['journal', 'Trade Journal'],
  ['strategies', 'Strategy Builder'],
  ['strategy-lab', plannedSections['strategy-lab']],
  ['backtesting', plannedSections.backtesting],
  ['calendar', plannedSections.calendar],
  ['accounts', 'Accounts'],
  ['templates', plannedSections.templates],
  ['settings', 'Settings'],
] as const;
