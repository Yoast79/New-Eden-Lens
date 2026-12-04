export type PageId = 'home' | 'modules' | 'gallery' | 'changelog' | 'faq' | 'help' | 'admin';

export const MODULE_LABELS = [
  { id: 'general', label: 'General / Overview' },
  { id: 'tactical-map', label: 'Navigation & Maps' },
  { id: 'local-intel', label: 'Local & D-Scan Intel' },
  { id: 'intel-tracker', label: 'Live Chatlog Intel' },
  { id: 'killboard', label: 'Killboard' },
  { id: 'standings', label: 'Standings' },
  { id: 'skill-planner', label: 'Skills & Training' },
  { id: 'market-tracker', label: 'Finance' },
  { id: 'pilot-analytics', label: 'Statistics' },
  { id: 'mail', label: 'EVE Mail' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'assets-browser', label: 'Assets Browser' },
  { id: 'structure-timers', label: 'Structures' },
  { id: 'ship-fitter', label: 'Ship Fitter' },
  { id: 'fleet-planner', label: 'Fleet Composer' },
  { id: 'industry-calculator', label: 'Industry Calculator' },
  { id: 'planetary-interaction', label: 'Planetary Interactions' },
  { id: 'farming-tracker', label: 'Farming Tracker' },
  { id: 'mining-tracker', label: 'Mining' }
] as const;

export const DISCORD_URL = 'https://discord.gg/new-eden-lens';
export const GITHUB_URL = 'https://github.com/Yoast79/New-Eden-Lens';
export const REFERRAL_URL =
  'https://www.eveonline.com/signup?invc=1d722c89-d13f-4c71-928b-d2e0f05aa5a0';
