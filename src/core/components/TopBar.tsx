import { useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, User } from 'lucide-react';
import type { EsiStatusSnapshot } from '@shared/types/esi';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useModules } from '@/core/contexts/ModuleContext';
import { useTheme } from '@/core/contexts/ThemeContext';
import { APP_VERSION } from './HelpModal';
import { NewEdenLensLogo } from './NewEdenLensLogo';

interface TopBarProps {
  esiStatus: EsiStatusSnapshot | null;
  onOpenAccountManager?: () => void;
  onOpenModuleHelp: () => void;
}

export function TopBar({ esiStatus, onOpenAccountManager, onOpenModuleHelp }: TopBarProps) {
  const { characters, activeCharacterId, selectCharacter } = useAccounts();
  const activePilotSelectId = useId();
  const { activeModule } = useModules();
  const { settings } = useTheme();

  const [esiMenuOpen, setEsiMenuOpen] = useState(false);
  const esiMenuRef = useRef<HTMLDivElement | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [timeZone, setTimeZone] = useState<string>(() => localStorage.getItem('eveLens:timeZone') || 'local');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const onTzChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      setTimeZone(detail || localStorage.getItem('eveLens:timeZone') || 'local');
    };
    window.addEventListener('eveLens:timeZoneChanged', onTzChange);
    const formatDtCountdown = (date: Date) => {
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 11, 0, 0));
    if (date.getTime() >= target.getTime()) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    const diffSec = Math.max(0, Math.floor((target.getTime() - date.getTime()) / 1000));
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    const s = diffSec % 60;
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };

  return () => {
      window.clearInterval(timer);
      window.removeEventListener('eveLens:timeZoneChanged', onTzChange);
    };
  }, []);

  const formatClock = (date: Date, tz: string) => {
    try {
      return date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
        ...(tz !== 'local' ? { timeZone: tz } : {})
      });
    } catch {
      return date.toLocaleTimeString('en-GB', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
    }
  };

  useEffect(() => {
    if (!esiMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (esiMenuRef.current && !esiMenuRef.current.contains(e.target as Node)) {
        setEsiMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    const formatDtCountdown = (date: Date) => {
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 11, 0, 0));
    if (date.getTime() >= target.getTime()) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    const diffSec = Math.max(0, Math.floor((target.getTime() - date.getTime()) / 1000));
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    const s = diffSec % 60;
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };

  return () => document.removeEventListener('mousedown', onDocClick);
  }, [esiMenuOpen]);

  const hasEsiError =
    Boolean(esiStatus?.lastError) ||
    (esiStatus?.rateLimitedUntil !== null &&
      esiStatus?.rateLimitedUntil !== undefined &&
      esiStatus.rateLimitedUntil > Date.now());

  const formatDtCountdown = (date: Date) => {
    const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 11, 0, 0));
    if (date.getTime() >= target.getTime()) {
      target.setUTCDate(target.getUTCDate() + 1);
    }
    const diffSec = Math.max(0, Math.floor((target.getTime() - date.getTime()) / 1000));
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    const s = diffSec % 60;
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  };

  return (
    <header className="relative z-50 flex h-11 shrink-0 items-center justify-between gap-2 border-b border-eve-border bg-eve-panel px-3 select-none">
      {/* Left: Brand Logo + Active Module Title */}
      <div className="flex min-w-0 items-center gap-2.5">
        <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
          <img
            src={new URL('../../../resources/Logo Transparent.png', import.meta.url).href}
            alt="New Eden Lens"
            className="h-5 w-5 shrink-0 object-contain"
          />
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-eve-accent">
            NEW EDEN LENS
          </span>
          <span className="num-mono text-[10px] text-eve-muted">{APP_VERSION}</span>
        </div>
        <span className="h-3.5 w-[1px] shrink-0 bg-eve-border-strong" />
        {activeModule && (
          <div className="flex min-w-0 items-center gap-1.5">
            <activeModule.definition.icon className="h-4 w-4 shrink-0 text-eve-accent" />
            <span className="truncate whitespace-nowrap text-xs font-semibold uppercase tracking-wider text-eve-text">
              {activeModule.definition.name}
            </span>
            <button
              type="button"
              onClick={onOpenModuleHelp}
              title={`Open help for ${activeModule.definition.name}`}
              className="flex h-5 w-5 shrink-0 items-center justify-center border border-eve-border bg-eve-bg text-[11px] font-bold text-eve-accent hover:border-eve-accent hover:bg-eve-elevated"
            >
              ?
            </button>
          </div>
        )}
      </div>

      {/* Right: Active Pilot + Clocks + ESI Warning/Status + Endpoint Health Popover */}
      <div ref={esiMenuRef} className="relative flex shrink-0 items-center gap-1.5">
        {characters.length > 0 ? (
          <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-eve-border bg-eve-bg/60 px-2 py-0.5 text-[11px]">
            <label
              htmlFor={activePilotSelectId}
              className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-eve-muted"
            >
              <User className="h-3 w-3 shrink-0 text-eve-accent" aria-hidden="true" />
              <span className="sr-only xl:not-sr-only">Pilot</span>
            </label>
            <select
              id={activePilotSelectId}
              value={activeCharacterId ?? ''}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (Number.isFinite(next) && next > 0) {
                  selectCharacter(next);
                }
              }}
              title="Active pilot for autopilot and single-pilot actions"
              className="max-w-[140px] truncate bg-eve-bg py-0.5 text-[11px] font-medium text-eve-text outline-none focus-visible:ring-1 focus-visible:ring-eve-accent"
            >
              {activeCharacterId === null && (
                <option value="" className="bg-eve-bg text-eve-muted">
                  All Pilots (Select...)
                </option>
              )}
              {characters.map((c) => (
                <option key={c.characterId} value={c.characterId} className="bg-eve-bg text-eve-text">
                  {c.characterName}
                </option>
              ))}
            </select>
          </div>
        ) : onOpenAccountManager ? (
          <button
            type="button"
            onClick={onOpenAccountManager}
            className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border border-eve-border bg-eve-bg/60 px-2 py-1 text-[11px] text-eve-muted hover:border-eve-accent hover:text-eve-text focus-visible:ring-1 focus-visible:ring-eve-accent"
            title="Link an EVE character"
          >
            <User className="h-3 w-3 shrink-0 text-eve-accent" aria-hidden="true" />
            <span>Link Pilot</span>
          </button>
        ) : null}
        <div className="hidden shrink-0 items-center gap-2 whitespace-nowrap border border-eve-border bg-eve-bg/60 px-2 py-1 text-[11px] lg:flex">
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-eve-muted">My Time</span>
            <span className="num-mono font-medium text-eve-text">{formatClock(now, timeZone)}</span>
          </div>
          <span className="h-3 w-[1px] shrink-0 bg-eve-border-strong" />
          <div className="flex items-center gap-1 whitespace-nowrap">
            <span className="text-eve-muted">Eve Time</span>
            <span className="num-mono font-medium text-eve-accent">{formatClock(now, 'UTC')}</span>
          </div>
          <span className="h-3 w-[1px] shrink-0 bg-eve-border-strong" />
          <div className="flex items-center gap-1 whitespace-nowrap" title="Time until daily EVE downtime (11:00 UTC)">
            <span className="text-eve-muted">DT</span>
            <span className="num-mono font-medium text-amber-300">{formatDtCountdown(now)}</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setEsiMenuOpen((v) => !v)}
          className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap border px-2 py-1 text-[11px] transition-colors ${
            hasEsiError
              ? 'border-eve-danger/60 bg-eve-danger/15 font-medium text-eve-danger hover:bg-eve-danger/25'
              : 'border-eve-border bg-eve-bg/60 text-eve-muted hover:border-eve-accent hover:text-eve-text'
          }`}
          title={
            hasEsiError
              ? (esiStatus?.lastError ?? 'ESI is rate-limited or unreachable')
              : 'EVE Stable Infrastructure (ESI) Status — Click for endpoint health'
          }
        >
          {hasEsiError ? (
            <>
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span className="max-w-[240px] truncate">
                ESI Warning: {esiStatus?.lastError ?? 'Rate Limited'}
              </span>
            </>
          ) : (
            <>
              <span className="h-1.5 w-1.5 rounded-full bg-eve-success" />
              <span className="num-mono">ESI {esiStatus?.compatibilityDate ?? '2026-08-18'}</span>
              {esiStatus?.errorLimitRemain !== null && esiStatus?.errorLimitRemain !== undefined && (
                <span className="num-mono text-eve-text">({esiStatus.errorLimitRemain})</span>
              )}
            </>
          )}
          <ChevronDown className="h-3 w-3 opacity-70" />
        </button>

        {esiMenuOpen && (
          <div className="photon-panel absolute right-0 top-full z-50 mt-1.5 w-96 shadow-2xl">
            <div className="photon-header flex items-center justify-between px-3 py-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider">
                ESI Endpoint Health
              </span>
              <span className="num-mono text-[10px] text-eve-muted">
                Active: {esiStatus?.activeRequests ?? 0}
                {esiStatus?.errorLimitRemain !== null && esiStatus?.errorLimitRemain !== undefined
                  ? ` • Limit: ${esiStatus.errorLimitRemain}`
                  : ''}
                {esiStatus?.lastSyncedAt
                  ? ` • Synced: ${new Date(esiStatus.lastSyncedAt).toLocaleTimeString()}`
                  : ''}
              </span>
            </div>
            <div className="max-h-80 divide-y divide-eve-border/50 overflow-y-auto p-1.5 text-[11px]">
              {!esiStatus?.endpoints || esiStatus.endpoints.length === 0 ? (
                <div className="px-3 py-4 text-center text-eve-muted">
                  No ESI requests recorded yet in this session.
                </div>
              ) : (
                esiStatus.endpoints.map((ep) => (
                  <div key={ep.endpoint} className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[11px] text-eve-text" title={ep.endpoint}>
                        {ep.endpoint}
                      </div>
                      {ep.lastError && (
                        <div className="truncate text-[10px] text-eve-danger" title={ep.lastError}>
                          {ep.lastError}
                        </div>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {ep.lastLatencyMs !== null && (
                        <span className="num-mono text-[10px] text-eve-muted">
                          {ep.lastLatencyMs}ms
                        </span>
                      )}
                      <span
                        className={`border px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          ep.status === 'ok'
                            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                            : ep.status === 'degraded'
                              ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                              : 'border-rose-500/50 bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {ep.lastStatus ?? (ep.status === 'ok' ? 'OK' : 'ERR')}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
