import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X
} from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type {
  CalendarCreatorKind,
  CalendarEventDto,
  CalendarSummaryDto
} from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { ModalShell } from '@/core/components/ModalShell';
import {
  isWeeklyFreeSpClaimedThisWeek,
  loadCalendarNotificationSettings,
  markWeeklyFreeSpClaimedThisWeek,
  saveCalendarNotificationSettings,
  type CalendarNotificationSettings
} from './calendarNotificationSettings';

type CreatorFilter = 'all' | 'self' | 'corp' | 'alliance' | 'esi' | 'app';

function getCreatorBadge(kind: CalendarCreatorKind): { label: string; cls: string } {
  if (kind === 'corp') {
    return { label: 'Corp', cls: 'border-emerald-500/60 bg-emerald-500/20 text-emerald-200' };
  }
  if (kind === 'alliance') {
    return { label: 'Alliance', cls: 'border-sky-500/60 bg-sky-500/20 text-sky-200' };
  }
  if (kind === 'self') {
    return { label: 'Personal', cls: 'border-yellow-500/60 bg-yellow-500/20 text-yellow-200' };
  }
  if (kind === 'eve_server') {
    return { label: 'EVE', cls: 'border-slate-500/50 bg-slate-500/15 text-slate-300' };
  }
  if (kind === 'faction') {
    return { label: 'Faction', cls: 'border-teal-500/50 bg-teal-500/15 text-teal-300' };
  }
  return { label: 'Pilot', cls: 'border-eve-border bg-eve-bg text-eve-muted' };
}

function toDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function stripHtml(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .trim();
}

export function CalendarModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [charScope, setCharScope] = useState<number | null>(null);
  const [filter, setFilter] = useState<CreatorFilter>('all');
  const [summary, setSummary] = useState<CalendarSummaryDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = useMemo(() => new Date(), []);
  const [cursorMonth, setCursorMonth] = useState<Date>(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => toDayKey(today));

  // Add Event modal state
  const [addOpen, setAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDateTime, setNewDateTime] = useState(() => {
    const d = new Date();
    d.setMinutes(0, 0, 0);
    d.setHours(d.getHours() + 1);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60_000);
    return local.toISOString().slice(0, 16);
  });
  const [newDuration, setNewDuration] = useState(60);
  const [newCreatorKind, setNewCreatorKind] = useState<'self' | 'corp' | 'alliance'>('self');
  const [newCreatorName, setNewCreatorName] = useState('');
  const [newCharId, setNewCharId] = useState<number | 'all'>(
    activeCharacterId ?? 'all'
  );
  const [newNotes, setNewNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [pendingDeleteEvent, setPendingDeleteEvent] = useState<CalendarEventDto | null>(null);

  // Notification settings modal state
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [notifSettings, setNotifSettings] = useState<CalendarNotificationSettings>(() =>
    loadCalendarNotificationSettings()
  );
  const [nesClaimed, setNesClaimed] = useState(() => isWeeklyFreeSpClaimedThisWeek());

  const updateNotifSettings = (
    updater: (prev: CalendarNotificationSettings) => CalendarNotificationSettings
  ) => {
    setNotifSettings((prev) => {
      const next = updater(prev);
      saveCalendarNotificationSettings(next);
      return next;
    });
  };

  const loadCalendar = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await window.eveLens.calendar.getCalendar(charScope, forceRefresh);
        setSummary(res);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load calendar');
      } finally {
        setLoading(false);
      }
    },
    [charScope]
  );

  useEffect(() => {
    void loadCalendar(false);
  }, [loadCalendar]);

  const filteredEvents = useMemo(() => {
    const list = summary?.events ?? [];
    return list.filter((ev) => {
      if (filter === 'self') return ev.creatorKind === 'self';
      if (filter === 'corp') return ev.creatorKind === 'corp';
      if (filter === 'alliance') return ev.creatorKind === 'alliance';
      if (filter === 'esi') return ev.source === 'esi';
      if (filter === 'app') return ev.source === 'app';
      return true;
    });
  }, [summary, filter]);

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEventDto[]>();
    for (const ev of filteredEvents) {
      const d = new Date(ev.eventDate);
      if (Number.isNaN(d.getTime())) continue;
      const key = toDayKey(d);
      const arr = map.get(key) ?? [];
      arr.push(ev);
      map.set(key, arr);
    }
    return map;
  }, [filteredEvents]);

  const calendarDays = useMemo(() => {
    const year = cursorMonth.getFullYear();
    const month = cursorMonth.getMonth();
    const first = new Date(year, month, 1);
    const startOffset = (first.getDay() + 6) % 7; // Monday = 0
    const gridStart = new Date(year, month, 1 - startOffset);
    const cells: Array<{ date: Date; key: string; inMonth: boolean }> = [];
    for (let i = 0; i < 42; i += 1) {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      cells.push({
        date: d,
        key: toDayKey(d),
        inMonth: d.getMonth() === month
      });
    }
    return cells;
  }, [cursorMonth]);

  const selectedDayEvents = useMemo(
    () => eventsByDay.get(selectedDayKey) ?? [],
    [eventsByDay, selectedDayKey]
  );

  const upcomingEvents = useMemo(() => {
    const now = Date.now() - 3600 * 1000;
    return filteredEvents.filter((ev) => Date.parse(ev.eventDate) >= now).slice(0, 15);
  }, [filteredEvents]);

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newDateTime) return;
    setSaving(true);
    try {
      const iso = new Date(newDateTime).toISOString();
      await window.eveLens.calendar.addAppEvent({
        characterId: newCharId === 'all' ? null : newCharId,
        title: newTitle.trim(),
        eventDate: iso,
        durationMinutes: newDuration,
        creatorKind: newCreatorKind,
        creatorName: newCreatorName.trim(),
        notes: newNotes.trim()
      });
      setAddOpen(false);
      setNewTitle('');
      setNewCreatorName('');
      setNewNotes('');
      await loadCalendar(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteAppEvent = async (appEventId: number) => {
    await window.eveLens.calendar.deleteAppEvent(appEventId);
    await loadCalendar(false);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      {/* Header */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <CalendarDays className="h-4 w-4 text-eve-accent" />
            Calendar
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'self', label: 'Self' },
                { id: 'corp', label: 'Corp' },
                { id: 'alliance', label: 'Alliance' },
                { id: 'esi', label: 'In-Game' },
                { id: 'app', label: 'In-App' }
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilter(f.id)}
                className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                  filter === f.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={charScope === null ? 'all' : String(charScope)}
            onChange={(e) => setCharScope(e.target.value === 'all' ? null : Number(e.target.value))}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
          >
            <option value="all">All Registered Characters</option>
            {characters.map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.characterName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Event
          </button>

          <button
            type="button"
            onClick={() => {
              setNesClaimed(isWeeklyFreeSpClaimedThisWeek());
              setNotifModalOpen(true);
            }}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text hover:border-eve-accent hover:text-eve-accent"
            title="Calendar Notification Settings & Weekly Free SP Reminder"
          >
            <Bell className="h-3 w-3 text-eve-accent" />
            Notifications
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadCalendar(true)}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Calendar
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger/60 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {error}
        </div>
      )}

      {(summary?.missingCalendarScopeChars.length ?? 0) > 0 && (
        <div className="border border-eve-warning/50 bg-eve-warning/10 px-3 py-1.5 text-[11px] text-eve-warning">
          Calendar ESI scope missing for: {summary?.missingCalendarScopeChars.join(', ')}. Re-authorize those pilots in Account Management to pull in-game EVE calendar events (in-app events still work).
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Monthly Grid */}
        <div className="photon-panel flex min-h-0 flex-col p-3 lg:col-span-8">
          <div className="mb-2 flex items-center justify-between">
            <div className="text-sm font-bold uppercase tracking-wider text-eve-text">
              {cursorMonth.toLocaleString('en-US', { month: 'long', year: 'numeric' })}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setCursorMonth((d) => new Date(d.getFullYear(), d.getMonth() - 1, 1))
                }
                className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:text-eve-text"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setCursorMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                  setSelectedDayKey(toDayKey(now));
                }}
                className="border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] font-semibold text-eve-text hover:border-eve-accent"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() =>
                  setCursorMonth((d) => new Date(d.getFullYear(), d.getMonth() + 1, 1))
                }
                className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:text-eve-text"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-eve-border pb-1 text-center text-[10px] font-semibold uppercase text-eve-muted">
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
              <div key={d}>{d}</div>
            ))}
          </div>

          <div className="grid min-h-0 flex-1 grid-cols-7 grid-rows-6 gap-1 pt-1">
            {calendarDays.map((cell) => {
              const dayEvents = eventsByDay.get(cell.key) ?? [];
              const isToday = cell.key === toDayKey(today);
              const isSelected = cell.key === selectedDayKey;
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDayKey(cell.key)}
                  className={`flex flex-col overflow-hidden border p-1 text-left transition-colors ${
                    isSelected
                      ? 'border-eve-accent bg-eve-accent-muted/20'
                      : isToday
                        ? 'border-eve-accent/50 bg-eve-bg/80'
                        : 'border-eve-border/50 bg-eve-bg/40 hover:border-eve-border-strong'
                  } ${cell.inMonth ? '' : 'opacity-45'}`}
                >
                  <div className="flex items-center justify-between text-[10px]">
                    <span className={`num-mono font-bold ${isToday ? 'text-eve-accent' : 'text-eve-text'}`}>
                      {cell.date.getDate()}
                    </span>
                    {dayEvents.length > 0 && (
                      <span className="num-mono text-[9px] text-eve-muted">{dayEvents.length}</span>
                    )}
                  </div>
                  <div className="mt-0.5 space-y-0.5 overflow-hidden">
                    {dayEvents.slice(0, 3).map((ev) => {
                      const badge = getCreatorBadge(ev.creatorKind);
                      return (
                        <div
                          key={ev.id}
                          className={`truncate border px-1 py-0 text-[9px] ${badge.cls}`}
                          title={`${ev.title} (${badge.label}: ${ev.creatorName})`}
                        >
                          {ev.title}
                        </div>
                      );
                    })}
                    {dayEvents.length > 3 && (
                      <div className="text-[9px] text-eve-muted">+{dayEvents.length - 3} more</div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day + Upcoming Agenda */}
        <div className="photon-panel flex min-h-0 flex-col gap-3 p-3 lg:col-span-4">
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="border-b border-eve-border pb-1.5 text-xs font-semibold uppercase tracking-wider text-eve-accent">
              Events on {selectedDayKey} ({selectedDayEvents.length})
            </div>
            <div className="mt-2 flex-1 space-y-2 overflow-y-auto pr-1">
              {selectedDayEvents.length === 0 ? (
                <div className="py-4 text-center text-xs text-eve-muted">
                  No events scheduled for this day.
                </div>
              ) : (
                selectedDayEvents.map((ev) => (
                  <EventCard
                    key={ev.id}
                    ev={ev}
                    onDelete={
                      ev.source === 'app' && ev.appEventId
                        ? () => setPendingDeleteEvent(ev)
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </div>

          <div className="flex min-h-0 flex-1 flex-col border-t border-eve-border pt-2">
            <div className="pb-1.5 text-xs font-semibold uppercase tracking-wider text-eve-muted">
              Upcoming Events ({upcomingEvents.length})
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto pr-1">
              {upcomingEvents.length === 0 ? (
                <div className="py-4 text-center text-xs text-eve-muted">No upcoming events.</div>
              ) : (
                upcomingEvents.map((ev) => (
                  <EventCard
                    key={`up-${ev.id}`}
                    ev={ev}
                    onDelete={
                      ev.source === 'app' && ev.appEventId
                        ? () => setPendingDeleteEvent(ev)
                        : undefined
                    }
                  />
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Notification Settings Modal */}
      {notifModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md space-y-4 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-eve-accent">
                <Bell className="h-3.5 w-3.5" />
                Calendar Notification Settings
              </span>
              <button
                type="button"
                onClick={() => setNotifModalOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 font-semibold text-yellow-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  Weekly Free Skill Points (NES)
                </span>
                <input
                  type="checkbox"
                  checked={notifSettings.weeklyFreeSpEnabled}
                  onChange={(e) =>
                    updateNotifSettings((s) => ({ ...s, weeklyFreeSpEnabled: e.target.checked }))
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Reset Day</span>
                  <select
                    value={notifSettings.weeklyFreeSpDay}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, weeklyFreeSpDay: Number(e.target.value) }))
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
                  >
                    {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map(
                      (day, idx) => (
                        <option key={day} value={idx}>
                          {day}
                        </option>
                      )
                    )}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">From Hour</span>
                  <select
                    value={notifSettings.weeklyFreeSpHour}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, weeklyFreeSpHour: Number(e.target.value) }))
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[10px] text-eve-muted">
                  Status: {nesClaimed ? 'Claimed this week' : 'Not claimed this week'}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => window.dispatchEvent(new CustomEvent('nel:test-nes-sp'))}
                    className="border border-yellow-500/60 bg-yellow-500/20 px-2 py-0.5 text-[10px] font-semibold text-yellow-200"
                  >
                    Test Popup
                  </button>
                  {!nesClaimed && (
                    <button
                      type="button"
                      onClick={() => {
                        markWeeklyFreeSpClaimedThisWeek();
                        setNesClaimed(true);
                      }}
                      className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-text hover:border-eve-accent"
                    >
                      Mark Claimed
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                Alert Channels &amp; Timing
              </div>
              <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-1.5">
                <span>In-App Pop-up Notification</span>
                <input
                  type="checkbox"
                  checked={notifSettings.inAppPopupEnabled}
                  onChange={(e) =>
                    updateNotifSettings((s) => ({ ...s, inAppPopupEnabled: e.target.checked }))
                  }
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-1.5">
                <span>Desktop Notification</span>
                <input
                  type="checkbox"
                  checked={notifSettings.desktopEnabled}
                  onChange={(e) =>
                    updateNotifSettings((s) => ({ ...s, desktopEnabled: e.target.checked }))
                  }
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-1.5">
                <span>Sound Alert</span>
                <input
                  type="checkbox"
                  checked={notifSettings.soundEnabled}
                  onChange={(e) =>
                    updateNotifSettings((s) => ({ ...s, soundEnabled: e.target.checked }))
                  }
                />
              </label>
              <label className="flex items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-1.5">
                <span>Remind Before Event</span>
                <select
                  value={notifSettings.eventLeadMinutes}
                  onChange={(e) =>
                    updateNotifSettings((s) => ({ ...s, eventLeadMinutes: Number(e.target.value) }))
                  }
                  className="border border-eve-border bg-eve-panel px-2 py-0.5 text-xs text-eve-text"
                >
                  <option value={5}>5 min</option>
                  <option value={15}>15 min</option>
                  <option value={30}>30 min</option>
                  <option value={60}>60 min</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                Event Categories
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { key: 'self', label: 'Personal (Yellow)' },
                    { key: 'corp', label: 'Corp (Green)' },
                    { key: 'alliance', label: 'Alliance (Blue)' },
                    { key: 'other', label: 'EVE / Other' }
                  ] as const
                ).map((cat) => (
                  <label
                    key={cat.key}
                    className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-2.5 py-1.5"
                  >
                    <span>{cat.label}</span>
                    <input
                      type="checkbox"
                      checked={notifSettings.categories[cat.key]}
                      onChange={(e) =>
                        updateNotifSettings((s) => ({
                          ...s,
                          categories: { ...s.categories, [cat.key]: e.target.checked }
                        }))
                      }
                    />
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setNotifModalOpen(false)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add In-App Event Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Calendar Event"
        maxWidthClass="max-w-md"
        bodyClassName="p-4"
      >
            <form onSubmit={(e) => void handleAddEvent(e)} className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Title *</span>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Fleet op, structure timer, moon pop..."
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Date &amp; Time *</span>
                  <input
                    type="datetime-local"
                    required
                    value={newDateTime}
                    onChange={(e) => setNewDateTime(e.target.value)}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Duration (min)</span>
                  <input
                    type="number"
                    min={5}
                    value={newDuration}
                    onChange={(e) => setNewDuration(Number(e.target.value))}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Created By</span>
                  <select
                    value={newCreatorKind}
                    onChange={(e) =>
                      setNewCreatorKind(e.target.value as 'self' | 'corp' | 'alliance')
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    <option value="self">Self</option>
                    <option value="corp">Corp</option>
                    <option value="alliance">Alliance</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Pilot Scope</span>
                  <select
                    value={newCharId === 'all' ? 'all' : String(newCharId)}
                    onChange={(e) =>
                      setNewCharId(e.target.value === 'all' ? 'all' : Number(e.target.value))
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    <option value="all">All Pilots</option>
                    {characters.map((c) => (
                      <option key={c.characterId} value={c.characterId}>
                        {c.characterName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Creator Name (Optional)</span>
                <input
                  type="text"
                  value={newCreatorName}
                  onChange={(e) => setNewCreatorName(e.target.value)}
                  placeholder="Corp / Alliance / FC name"
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Notes</span>
                <textarea
                  rows={3}
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="Formup system, doctrine, details..."
                  className="w-full border border-eve-border bg-eve-bg p-2 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Event'}
                </button>
              </div>
            </form>
      </ModalShell>

      <ConfirmModal
        open={Boolean(pendingDeleteEvent)}
        title="Delete Calendar Event"
        message={
          pendingDeleteEvent
            ? `Delete in-app calendar event "${pendingDeleteEvent.title}"?`
            : ''
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          const target = pendingDeleteEvent;
          setPendingDeleteEvent(null);
          if (target?.appEventId) void handleDeleteAppEvent(target.appEventId);
        }}
        onCancel={() => setPendingDeleteEvent(null)}
      />
    </div>
  );
}

function EventCard({ ev, onDelete }: { ev: CalendarEventDto; onDelete?: () => void }) {
  const badge = getCreatorBadge(ev.creatorKind);
  const dt = new Date(ev.eventDate);
  const cleanNotes = ev.notes ? stripHtml(ev.notes) : '';

  return (
    <div className="border border-eve-border bg-eve-bg/60 p-2 text-xs">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`border px-1 py-0 text-[9px] font-semibold uppercase ${badge.cls}`}>
              {badge.label}: {ev.creatorName}
            </span>
            <span className="border border-eve-border px-1 py-0 text-[9px] uppercase text-eve-muted">
              {ev.source === 'esi' ? 'In-Game' : 'In-App'}
            </span>
          </div>
          <div className="mt-1 font-semibold text-eve-text">{ev.title}</div>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-eve-muted">
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3 w-3" />
              {Number.isNaN(dt.getTime()) ? ev.eventDate : dt.toLocaleString()} ({ev.durationMinutes}m)
            </span>
            <span>Pilot: {ev.characterName}</span>
          </div>
          {cleanNotes && (
            <div className="mt-1 whitespace-pre-wrap text-[10px] text-eve-muted">{cleanNotes}</div>
          )}
        </div>
        {onDelete && (
          <button
            type="button"
            onClick={onDelete}
            className="shrink-0 border border-eve-border p-1 text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger"
            title="Delete in-app event"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        )}
      </div>
    </div>
  );
}
