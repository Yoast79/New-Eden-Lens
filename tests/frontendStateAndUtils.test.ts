import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_CALENDAR_NOTIF_SETTINGS,
  getIsoWeekKey,
  isWeeklyFreeSpDue,
  markWeeklyFreeSpClaimedThisWeek,
  snoozeWeeklyFreeSp
} from '@/modules/calendar/calendarNotificationSettings';
import {
  playAlertSound,
  shouldPlayDeduplicatedAlert
} from '@/core/utils/alertSounds';
import { playMailNotificationSound } from '@/modules/mail/mailNotificationSettings';
import { classifyJournalRefType } from '@/modules/market-tracker/WalletTab';

function installWindowMock(audioCtor?: () => unknown) {
  const storage = new Map<string, string>();
  const mockWindow = {
    localStorage: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        storage.set(k, v);
      },
      removeItem: (k: string) => {
        storage.delete(k);
      },
      clear: () => storage.clear()
    },
    dispatchEvent: vi.fn(),
    setTimeout: globalThis.setTimeout.bind(globalThis),
    AudioContext: audioCtor
  };
  vi.stubGlobal('window', mockWindow);
  return { storage, mockWindow };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('isWeeklyFreeSpDue', () => {
  beforeEach(() => {
    installWindowMock();
  });

  it('treats Sunday as after Tuesday in the same ISO week', () => {
    const settings = {
      ...DEFAULT_CALENDAR_NOTIF_SETTINGS,
      weeklyFreeSpEnabled: true,
      weeklyFreeSpDay: 2, // Tuesday
      weeklyFreeSpHour: 12
    };

    // Monday -> false
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 14, 15, 0))).toBe(false);
    // Tuesday 11:00 -> false (before 12:00)
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 15, 11, 0))).toBe(false);
    // Tuesday 12:00 -> true
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 15, 12, 0))).toBe(true);
    // Wednesday -> true
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 16, 9, 0))).toBe(true);
    // Sunday -> true (previously failed because getDay() === 0 < 2)
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 20, 9, 0))).toBe(true);
  });

  it('checks hour properly when configured reset day is Sunday', () => {
    const settings = {
      ...DEFAULT_CALENDAR_NOTIF_SETTINGS,
      weeklyFreeSpEnabled: true,
      weeklyFreeSpDay: 0, // Sunday
      weeklyFreeSpHour: 12
    };

    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 19, 20, 0))).toBe(false); // Saturday
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 20, 11, 0))).toBe(false); // Sunday 11:00
    expect(isWeeklyFreeSpDue(settings, new Date(2026, 11, 20, 12, 0))).toBe(true); // Sunday 12:00
  });

  it('respects claimed-this-week and snooze state', () => {
    vi.useFakeTimers();
    const wed = new Date(2026, 11, 16, 14, 0);
    vi.setSystemTime(wed);

    expect(getIsoWeekKey(wed)).toMatch(/^\d{4}-W\d{2}$/);
    expect(isWeeklyFreeSpDue(DEFAULT_CALENDAR_NOTIF_SETTINGS, wed)).toBe(true);

    snoozeWeeklyFreeSp(2);
    expect(isWeeklyFreeSpDue(DEFAULT_CALENDAR_NOTIF_SETTINGS, wed)).toBe(false);

    vi.advanceTimersByTime(3 * 3600 * 1000);
    const later = new Date();
    expect(isWeeklyFreeSpDue(DEFAULT_CALENDAR_NOTIF_SETTINGS, later)).toBe(true);

    markWeeklyFreeSpClaimedThisWeek();
    expect(isWeeklyFreeSpDue(DEFAULT_CALENDAR_NOTIF_SETTINGS, later)).toBe(false);
  });
});

describe('shouldPlayDeduplicatedAlert and AudioContext lifecycle', () => {
  it('deduplicates identical alert keys within window and allows distinct or expired keys', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));
    installWindowMock();

    expect(shouldPlayDeduplicatedAlert('evt-1', 2000)).toBe(true);
    expect(shouldPlayDeduplicatedAlert('evt-1', 2000)).toBe(false);
    expect(shouldPlayDeduplicatedAlert('evt-2', 2000)).toBe(true);

    vi.advanceTimersByTime(2500);
    expect(shouldPlayDeduplicatedAlert('evt-2', 2000)).toBe(true);
  });

  it('skips AudioContext creation on zero volume and reuses singleton AudioContext in playAlertSound', () => {
    const createMockCtx = () => ({
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      createOscillator: () => ({
        type: 'sine',
        frequency: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn()
      }),
      createGain: () => ({
        gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
        connect: vi.fn()
      })
    });

    const ctorSpy = vi.fn(createMockCtx);
    installWindowMock(ctorSpy);

    playMailNotificationSound('aura-ping', 0);
    playAlertSound('ping', 0);
    expect(ctorSpy).not.toHaveBeenCalled();

    playAlertSound('ping', 70);
    playAlertSound('chime', 70);
    expect(ctorSpy).toHaveBeenCalledTimes(1);
  });
});

describe('WalletTab classifyJournalRefType', () => {
  it('classifies common EVE journal ref types accurately', () => {
    expect(classifyJournalRefType('bounty_prizes')).toBe('Bounties');
    expect(classifyJournalRefType('brokers_fee')).toBe('Taxes & Fees');
    expect(classifyJournalRefType('corporation_tax')).toBe('Corporation Tax');
    expect(classifyJournalRefType('market_escrow')).toBe('Market');
    expect(classifyJournalRefType('contract_price')).toBe('Contracts');
    expect(classifyJournalRefType('manufacturing_job')).toBe('Industry & PI');
  });
});
