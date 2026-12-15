export const plannedSections = {
  backtesting: 'Backtesting',
  calendar: 'Calendar',
} as const;

export const navigation = [
  ['', 'Overview'],
  ['journal', 'Trade Journal'],
  ['strategies', 'Strategy Builder'],
  ['strategy-lab', 'Strategy Lab'],
  ['advanced-analytics', 'Advanced Analytics'],
  ['backtesting', plannedSections.backtesting],
  ['calendar', plannedSections.calendar],
  ['accounts', 'Accounts'],
  ['templates', 'Templates'],
  ['settings', 'Settings'],
] as const;
