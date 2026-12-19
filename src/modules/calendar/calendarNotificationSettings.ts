export interface CalendarNotificationSettings {
  inAppPopupEnabled: boolean;
  desktopEnabled: boolean;
  soundEnabled: boolean;
  eventLeadMinutes: number;
  weeklyFreeSpEnabled: boolean;
  weeklyFreeSpDay: number; // 0 = Sun, 1 = Mon, 2 = Tue, ...
  weeklyFreeSpHour: number; // 0..23 local hour
  categories: {
    self: boolean;
    corp: boolean;
    alliance: boolean;
    other: boolean;
  };
}

const SETTINGS_KEY = 'nel:calendar-notification-settings:v1';
const CLAIMED_SP_WEEK_KEY = 'nel:nes-free-sp-claimed-week:v1';
const SNOOZE_SP_UNTIL_KEY = 'nel:nes-free-sp-snooze-until:v1';
const NOTIFIED_EVENTS_KEY = 'nel:calendar-notified-events:v1';

export const DEFAULT_CALENDAR_NOTIF_SETTINGS: CalendarNotificationSettings = {
  inAppPopupEnabled: true,
  desktopEnabled: true,
  soundEnabled: true,
  eventLeadMinutes: 15,
  weeklyFreeSpEnabled: true,
  weeklyFreeSpDay: 2, // Tuesday (typical EVE weekly NES reset day)
  weeklyFreeSpHour: 12,
  categories: {
    self: true,
    corp: true,
    alliance: true,
    other: true
  }
};

export function loadCalendarNotificationSettings(): CalendarNotificationSettings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_CALENDAR_NOTIF_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<CalendarNotificationSettings>;
    return {
      ...DEFAULT_CALENDAR_NOTIF_SETTINGS,
      ...parsed,
      categories: {
        ...DEFAULT_CALENDAR_NOTIF_SETTINGS.categories,
        ...(parsed.categories ?? {})
      }
    };
  } catch {
    return DEFAULT_CALENDAR_NOTIF_SETTINGS;
  }
}

export function saveCalendarNotificationSettings(s: CalendarNotificationSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('nel:calendar-notif-settings'));
}

export function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function isWeeklyFreeSpClaimedThisWeek(): boolean {
  try {
    return window.localStorage.getItem(CLAIMED_SP_WEEK_KEY) === getIsoWeekKey();
  } catch {
    return false;
  }
}

export function markWeeklyFreeSpClaimedThisWeek(): void {
  try {
    window.localStorage.setItem(CLAIMED_SP_WEEK_KEY, getIsoWeekKey());
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent('nel:calendar-notif-settings'));
}

export function snoozeWeeklyFreeSp(hours = 2): void {
  try {
    window.localStorage.setItem(SNOOZE_SP_UNTIL_KEY, String(Date.now() + hours * 3600 * 1000));
  } catch {
    // ignore
  }
}

export function isWeeklyFreeSpDue(settings: CalendarNotificationSettings, now = new Date()): boolean {
  if (!settings.weeklyFreeSpEnabled) return false;
  if (isWeeklyFreeSpClaimedThisWeek()) return false;
  try {
    const snoozeUntil = Number(window.localStorage.getItem(SNOOZE_SP_UNTIL_KEY) ?? '0');
    if (now.getTime() < snoozeUntil) return false;
  } catch {
    // ignore
  }
  // Convert JS getDay() (0 = Sun .. 6 = Sat) to ISO day-of-week (1 = Mon .. 7 = Sun)
  // so Sunday properly evaluates as after Tuesday in the same ISO week.
  const toIsoDay = (d: number) => (d === 0 ? 7 : d);
  const currentIsoDay = toIsoDay(now.getDay());
  const targetIsoDay = toIsoDay(settings.weeklyFreeSpDay);
  if (currentIsoDay > targetIsoDay) return true;
  if (currentIsoDay === targetIsoDay && now.getHours() >= settings.weeklyFreeSpHour) return true;
  return false;
}

export function loadNotifiedEventIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_EVENTS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw) as string[];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

export function saveNotifiedEventIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(NOTIFIED_EVENTS_KEY, JSON.stringify(Array.from(ids).slice(-500)));
  } catch {
    // ignore
  }
}
