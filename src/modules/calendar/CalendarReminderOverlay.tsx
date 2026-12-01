import { useEffect, useState } from 'react';
import { Bell, Check, Clock, Sparkles, X } from 'lucide-react';
import type { CalendarEventDto } from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { playMailNotificationSound } from '@/modules/mail/mailNotificationSettings';
import {
  isWeeklyFreeSpDue,
  loadCalendarNotificationSettings,
  loadNotifiedEventIds,
  markWeeklyFreeSpClaimedThisWeek,
  saveNotifiedEventIds,
  snoozeWeeklyFreeSp
} from './calendarNotificationSettings';

export function CalendarReminderOverlay() {
  const { characters } = useAccounts();
  const [showNesPopup, setShowNesPopup] = useState(false);
  const [dueEvents, setDueEvents] = useState<CalendarEventDto[]>([]);

  useEffect(() => {
    const check = async () => {
      const cfg = loadCalendarNotificationSettings();
      if (isWeeklyFreeSpDue(cfg)) {
        if (cfg.inAppPopupEnabled) {
          setShowNesPopup(true);
        }
        const weekStamp = new Date().toISOString().slice(0, 10);
        const alreadyPinged = localStorage.getItem('eveLens:nesDesktopNotifiedDate') === weekStamp;
        if (!alreadyPinged) {
          localStorage.setItem('eveLens:nesDesktopNotifiedDate', weekStamp);
          if (cfg.desktopEnabled) {
            void window.eveLens.app.notify(
              'Weekly Free Skill Points (NES)',
              'Your weekly free Skill Points are ready to claim in the New Eden Store!'
            );
          }
          if (cfg.soundEnabled) {
            playMailNotificationSound('crystal-note', 0.5);
          }
        }
      }

      if (characters.length === 0) return;
      try {
        const res = await window.eveLens.calendar.getCalendar(null, false);
        const now = Date.now();
        const leadMs = Math.max(1, cfg.eventLeadMinutes) * 60_000;
        const notified = loadNotifiedEventIds();
        const newlyDue: CalendarEventDto[] = [];

        for (const ev of res.events) {
          const catOk =
            ev.creatorKind === 'self'
              ? cfg.categories.self
              : ev.creatorKind === 'corp'
                ? cfg.categories.corp
                : ev.creatorKind === 'alliance'
                  ? cfg.categories.alliance
                  : cfg.categories.other;
          if (!catOk) continue;

          const startMs = Date.parse(ev.eventDate);
          if (Number.isNaN(startMs)) continue;
          const diff = startMs - now;
          if (diff >= -60_000 && diff <= leadMs && !notified.has(ev.id)) {
            notified.add(ev.id);
            newlyDue.push(ev);
          }
        }

        if (newlyDue.length > 0) {
          saveNotifiedEventIds(notified);
          if (cfg.inAppPopupEnabled) {
            setDueEvents((prev) => [...prev, ...newlyDue].slice(-3));
          }
          if (cfg.desktopEnabled) {
            const first = newlyDue[0];
            void window.eveLens.app.notify(
              `Calendar Event: ${first.title}`,
              `${first.creatorName} - starts soon`
            );
          }
          if (cfg.soundEnabled) {
            playMailNotificationSound('aura-ping', 0.5);
          }
        }
      } catch {
        // ignore background poll errors
      }
    };

    const onTestNes = () => setShowNesPopup(true);
    const onSettingsChanged = () => {
      const cfg = loadCalendarNotificationSettings();
      if (!isWeeklyFreeSpDue(cfg)) setShowNesPopup(false);
    };

    void check();
    const timer = window.setInterval(() => void check(), 60_000);
    window.addEventListener('nel:test-nes-sp', onTestNes);
    window.addEventListener('nel:calendar-notif-settings', onSettingsChanged);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('nel:test-nes-sp', onTestNes);
      window.removeEventListener('nel:calendar-notif-settings', onSettingsChanged);
    };
  }, [characters.length]);

  if (!showNesPopup && dueEvents.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2">
      {showNesPopup && (
        <div className="photon-panel border-2 border-yellow-500/70 bg-eve-panel p-3 shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-yellow-300">
              <Sparkles className="h-4 w-4" />
              Weekly Free Skill Points (NES)
            </div>
            <button
              type="button"
              onClick={() => {
                snoozeWeeklyFreeSp(2);
                setShowNesPopup(false);
              }}
              className="text-eve-muted hover:text-eve-text"
              title="Snooze 2 hours"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-eve-muted">
            Remember to claim your weekly free Skill Points in the New Eden Store!
          </p>
          <div className="mt-2.5 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => {
                snoozeWeeklyFreeSp(2);
                setShowNesPopup(false);
              }}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[10px] text-eve-muted hover:text-eve-text"
            >
              <Clock className="h-3 w-3" />
              Snooze 2h
            </button>
            <button
              type="button"
              onClick={() => {
                markWeeklyFreeSpClaimedThisWeek();
                setShowNesPopup(false);
              }}
              className="inline-flex items-center gap-1 border border-yellow-500/70 bg-yellow-500/20 px-2.5 py-1 text-[10px] font-semibold text-yellow-200 hover:bg-yellow-500/30"
            >
              <Check className="h-3 w-3" />
              Claimed This Week
            </button>
          </div>
        </div>
      )}

      {dueEvents.map((ev) => (
        <div key={ev.id} className="photon-panel border border-eve-accent/70 bg-eve-panel p-3 shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-eve-accent">
              <Bell className="h-3.5 w-3.5" />
              {ev.title}
            </div>
            <button
              type="button"
              onClick={() => setDueEvents((prev) => prev.filter((x) => x.id !== ev.id))}
              className="text-eve-muted hover:text-eve-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-1 text-[11px] text-eve-muted">
            {ev.creatorName} - {new Date(ev.eventDate).toLocaleTimeString()} ({ev.characterName})
          </div>
        </div>
      ))}
    </div>
  );
}
