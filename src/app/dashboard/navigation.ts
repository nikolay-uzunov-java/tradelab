export const plannedSections = {
  calendar: 'Calendar',
} as const;

export const navigation = [
  ['', 'Overview'],
  ['journal', 'Trade Journal'],
  ['strategies', 'Strategy Builder'],
  ['strategy-lab', 'Strategy Lab'],
  ['advanced-analytics', 'Advanced Analytics'],
  ['backtesting', 'Backtesting'],
  ['calendar', plannedSections.calendar],
  ['accounts', 'Accounts'],
  ['templates', 'Templates'],
  ['settings', 'Settings'],
] as const;
