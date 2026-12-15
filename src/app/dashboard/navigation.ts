export const plannedSections = {
  backtesting: 'Backtesting',
  calendar: 'Calendar',
} as const;

export const navigation = [
  ['', 'Overview'],
  ['journal', 'Trade Journal'],
  ['strategies', 'Strategy Builder'],
  ['strategy-lab', 'Strategy Lab'],
  ['backtesting', plannedSections.backtesting],
  ['calendar', plannedSections.calendar],
  ['accounts', 'Accounts'],
  ['templates', 'Templates'],
  ['settings', 'Settings'],
] as const;
