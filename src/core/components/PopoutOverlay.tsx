import { Clock, Swords, Timer } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KILLBOARD_DISMISS_EVENT,
  clearAllKillboardKills,
  dismissSingleKillboardKill,
  filterVisibleKills,
  loadKillboardDismissed,
  type KillboardDismissState
} from '@/modules/killboard/killboardDismiss';
import { renderHighlightedIntelMessage } from '../../utils/intelHighlight';
import {
  BellRing,
  ClipboardPaste,
  Crosshair,
  Orbit,
  Pickaxe,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Settings,
  ShieldAlert,
  Square,
  Trash2,
  X
} from 'lucide-react';
import type {
  AlertSoundId,
  DScanGroupSummary,
  KillTrackerGroupDto,
  KillmailRow,
  LocalPilotIntelDto,
  IntelTrackerAlertEvent,
  WhEdgeDto,
  WhNodeDto
} from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { parseEveClipboard } from '@/core/parsers/eveClipboard';
import { formatIsk, getSecurityColorClass } from '@/core/utils/format';
import { playAlertSound } from '@/core/utils/alertSounds';
import { EveIcon } from './EveIcon';
import { ConfirmModal } from './ConfirmModal';
import { NewEdenLensLogo } from './NewEdenLensLogo';
import { FARMING_ACTIVITY_TYPES, type FarmingActivityType } from '@/modules/farming-tracker/FarmingTrackerModule';
import { IncomeGraph } from '@/modules/farming-tracker/IncomeGraph';
import { getGamelogsDir } from '@/core/utils/eveLogs';
import {
  AUTO_PROMOTE_KEY,
  ClientPreviewCanvas,
  DEFAULT_PREVIEW_CONFIG,
  DISABLED_KEY,
  loadAutoPromote,
  loadDisabledIds,
  loadPinnedIds,
  loadPreviewConfigs,
  loadPreviewMutedIds,
  MAX_LIVE_PREVIEWS,
  PINNED_KEY,
  PREVIEW_CFG_KEY,
  PREVIEW_MUTED_KEY,
  useCharacterSystems,
  type PreviewCropConfig
} from '@/modules/intel-hub/HitDetectorTab';
import {
  clearWhChain,
  loadWhChain,
  WH_CHAIN_EVENT,
  type WhChainState,
  type WhNode
} from '@/modules/wormhole-mapper/whChainStore';

type PopoutTab = 'local' | 'killboard' | 'chatlog' | 'hits' | 'wormhole' | 'farming' | 'mining' | 'timer';

const NAV_ITEMS: Array<{ id: PopoutTab; label: string; icon: typeof Radar }> = [
  { id: 'local', label: 'Scan', icon: Radar },
  { id: 'killboard', label: 'Kills', icon: Crosshair },
  { id: 'chatlog', label: 'Alert', icon: Radio },
  { id: 'hits', label: 'MBOX', icon: ShieldAlert },
  { id: 'wormhole', label: 'WH', icon: Orbit },
  { id: 'farming', label: 'Farm', icon: Swords },
  { id: 'mining', label: 'Mine', icon: Pickaxe },
  { id: 'timer', label: 'Timer', icon: Timer }
];

export function PopoutOverlay() {
  const { activeCharacterId } = useAccounts();
  const [activeTab, setActiveTab] = useState<PopoutTab>('local');
  const [clockMode, setClockMode] = useState<'eve' | 'local'>(() =>
    localStorage.getItem('eveLens:overlayClockMode') === 'local' ? 'local' : 'eve'
  );
  const [showReset, setShowReset] = useState<boolean>(
    () => localStorage.getItem('eveLens:overlayShowReset') === 'true'
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [previewByChar, setPreviewByChar] = useState<Record<number, PreviewCropConfig>>(() =>
    loadPreviewConfigs()
  );
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => loadPinnedIds());
  const [autoPromote, setAutoPromote] = useState<boolean>(() => loadAutoPromote());
  const [disabledIds, setDisabledIds] = useState<number[]>(() => loadDisabledIds());
  const [previewMutedIds, setPreviewMutedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('eveLens:hitDetectorOverlayPreviewMuted');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [promotedIds, setPromotedIds] = useState<number[]>([]);

  useEffect(() => {
    const syncPreview = () => setPreviewByChar(loadPreviewConfigs());
    const syncPinned = () => setPinnedIds(loadPinnedIds());
    const syncAutoPromote = () => setAutoPromote(loadAutoPromote());
    const syncDisabled = () => setDisabledIds(loadDisabledIds());
    const onStoragePreview = (e: StorageEvent) => {
      if (e.key === PREVIEW_CFG_KEY) syncPreview();
      if (e.key === PINNED_KEY) syncPinned();
      if (e.key === AUTO_PROMOTE_KEY) syncAutoPromote();
      if (e.key === DISABLED_KEY) syncDisabled();
    };
    window.addEventListener('nel:hit-detector-preview', syncPreview);
    window.addEventListener('nel:hit-detector-pinned', syncPinned);
    window.addEventListener('nel:hit-detector-autopromote', syncAutoPromote);
    window.addEventListener('nel:hit-detector-disabled', syncDisabled);
    window.addEventListener('storage', onStoragePreview);
    return () => {
      window.removeEventListener('nel:hit-detector-preview', syncPreview);
      window.removeEventListener('nel:hit-detector-pinned', syncPinned);
      window.removeEventListener('nel:hit-detector-autopromote', syncAutoPromote);
      window.removeEventListener('nel:hit-detector-disabled', syncDisabled);
      window.removeEventListener('storage', onStoragePreview);
    };
  }, []);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const clockStr = (() => {
    const d = new Date(nowMs);
    if (clockMode === 'eve') {
      return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')} EVE`;
    }
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} LOC`;
  })();

  const resetStr = (() => {
    if (!showReset) return null;
    const d = new Date(nowMs);
    const target = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 11, 0, 0);
    const nextReset = nowMs < target ? target : target + 86_400_000;
    const diffSec = Math.max(0, Math.floor((nextReset - nowMs) / 1000));
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    return `DT ${h}h ${m}m`;
  })();
  const activeTabRef = useRef<PopoutTab>('local');
  const [unreadKills, setUnreadKills] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState(false);
  const [unreadHits, setUnreadHits] = useState(false);
  const [unreadTimer, setUnreadTimer] = useState(false);
  const [farmingActive, setFarmingActive] = useState(() => {
    try {
      const raw = localStorage.getItem('eveLens:farmingLive');
      return raw ? Boolean((JSON.parse(raw) as { running?: boolean }).running) : false;
    } catch {
      return false;
    }
  });
  const [miningActive, setMiningActive] = useState(false);
  const [hitsActive, setHitsActive] = useState(false);
  const [timerActive, setTimerActive] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [attachToEve, setAttachToEve] = useState(true);
  const [opacity, setOpacity] = useState(95);
  const [compactFontPx, setCompactFontPx] = useState(12);

  useEffect(() => {
    activeTabRef.current = activeTab;
    if (activeTab === 'killboard') setUnreadKills(false);
    if (activeTab === 'chatlog') setUnreadAlerts(false);
    if (activeTab === 'hits') setUnreadHits(false);
    if (activeTab === 'timer') setUnreadTimer(false);
  }, [activeTab]);

  useEffect(() => {
    const syncFarm = () => {
      try {
        const raw = localStorage.getItem('eveLens:farmingLive');
        setFarmingActive(raw ? Boolean((JSON.parse(raw) as { running?: boolean }).running) : false);
      } catch {
        setFarmingActive(false);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:farmingLive') syncFarm();
    };
    const onTimerState = (e: Event) => setTimerActive(Boolean((e as CustomEvent<boolean>).detail));
    const onTimerAlert = () => {
      if (activeTabRef.current !== 'timer') setUnreadTimer(true);
    };
    window.addEventListener('nel:farming-live', syncFarm);
    window.addEventListener('storage', onStorage);
    window.addEventListener('nel:overlay-timer-state', onTimerState);
    window.addEventListener('nel:overlay-timer-alert', onTimerAlert);

    const pollMining = () => {
      void window.eveLens.mining
        .getLiveStatus()
        .then((s) => setMiningActive(Boolean(s?.running)))
        .catch(() => {});
      void window.eveLens.hitDetector
        .getStatus()
        .then((s) => setHitsActive(Boolean(s?.running)))
        .catch(() => {});
    };
    const unsubHit = window.eveLens.hitDetector.onHit(() => {
      if (activeTabRef.current !== 'hits') setUnreadHits(true);
    });
    pollMining();
    const mTimer = window.setInterval(pollMining, 2000);
    return () => {
      unsubHit();
      window.removeEventListener('nel:farming-live', syncFarm);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('nel:overlay-timer-state', onTimerState);
      window.removeEventListener('nel:overlay-timer-alert', onTimerAlert);
      window.clearInterval(mTimer);
    };
  }, []);

  useEffect(() => {
    const unsubKill = window.eveLens.killboard.onNewKill(() => {
      if (activeTabRef.current !== 'killboard') {
        setUnreadKills(true);
      }
    });
    const unsubAlert = window.eveLens.intelTracker.onEvent((ev) => {
      if (ev.showInOverlay !== false && activeTabRef.current !== 'chatlog') {
        setUnreadAlerts(true);
      }
    });
    return () => {
      unsubKill();
      unsubAlert();
    };
  }, []);

  const handleToggleTop = (next: boolean) => {
    setAlwaysOnTop(next);
    void window.eveLens.app.setPopoutOptions({ alwaysOnTop: next });
  };

  const handleToggleAttach = (next: boolean) => {
    setAttachToEve(next);
    void window.eveLens.app.setPopoutOptions({ attachToEve: next });
  };

  const handleOpacity = (pct: number) => {
    setOpacity(pct);
    void window.eveLens.app.setPopoutOptions({ opacity: pct / 100 });
  };

  const activeLabel =
    activeTab === 'local'
      ? 'Local & D-Scan'
      : activeTab === 'killboard'
        ? 'Live Killboard'
        : activeTab === 'chatlog'
          ? 'Live Alerts'
          : activeTab === 'wormhole'
            ? 'Wormhole Mapper'
            : activeTab === 'hits'
              ? 'Multibox Monitor'
              : activeTab === 'farming'
              ? 'Farming Session'
              : activeTab === 'mining'
                ? 'Mining Tracker'
                : 'Stopwatch & Timer';

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden border border-eve-border-strong bg-eve-bg text-eve-text select-none"
      style={{ fontSize: `${compactFontPx}px` }}
    >
      {/* Draggable Title Bar */}
      <header
        className="flex h-8 shrink-0 items-center justify-between border-b border-eve-border bg-eve-panel px-2.5"
        style={{ WebkitAppRegion: 'drag' } as React.CSSProperties}
      >
        <div className="flex items-center gap-2">
          <NewEdenLensLogo size={14} />
          <span className="text-[10px] font-bold uppercase tracking-wider text-eve-accent">
            {activeLabel}
          </span>
        </div>

        <div
          className="flex items-center gap-1.5"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <span className="num-mono inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text">
            <Clock className="h-2.5 w-2.5 text-eve-accent" />
            {clockStr}
            {resetStr && <span className="text-amber-300">· {resetStr}</span>}
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen((v) => !v)}
            title="Overlay Settings"
            className={`p-1 hover:text-eve-accent ${settingsOpen ? 'text-eve-accent' : 'text-eve-muted'}`}
          >
            <Settings className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void window.eveLens.app.closePopout()}
            title="Close Overlay"
            className="p-1 text-eve-muted hover:text-eve-danger"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {/* Popout Settings Drawer */}
      {settingsOpen && (
        <div className="space-y-2 border-b border-eve-border bg-eve-panel/95 px-3 py-2 text-[11px]">
          <div className="flex items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-1.5 text-eve-text">
              <span>Clock:</span>
              <select
                value={clockMode}
                onChange={(e) => {
                  const v = e.target.value === 'local' ? 'local' : 'eve';
                  setClockMode(v);
                  localStorage.setItem('eveLens:overlayClockMode', v);
                }}
                className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text"
              >
                <option value="eve">EVE Time (UTC)</option>
                <option value="local">Local Time</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5 text-eve-text">
              <input
                type="checkbox"
                checked={showReset}
                onChange={(e) => {
                  setShowReset(e.target.checked);
                  localStorage.setItem('eveLens:overlayShowReset', String(e.target.checked));
                }}
              />
              <span>Server Reset</span>
            </label>
          </div>
          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-1.5 text-eve-text">
              <input
                type="checkbox"
                checked={alwaysOnTop}
                onChange={(e) => handleToggleTop(e.target.checked)}
                className="accent-[var(--eve-accent)]"
              />
              Always on Top
            </label>
            <label className="inline-flex items-center gap-1.5 text-eve-text">
              <input
                type="checkbox"
                checked={attachToEve}
                onChange={(e) => handleToggleAttach(e.target.checked)}
                className="accent-[var(--eve-accent)]"
              />
              Attach to EVE Client
            </label>
            <label className="inline-flex items-center gap-1.5 text-eve-muted">
              <span>Text</span>
              <select
                value={compactFontPx}
                onChange={(e) => setCompactFontPx(Number(e.target.value))}
                className="border border-eve-border bg-eve-bg px-1 py-0.5 text-[10px] text-eve-text"
              >
                <option value={11}>11px</option>
                <option value={12}>12px</option>
                <option value={13}>13px</option>
                <option value={14}>14px</option>
              </select>
            </label>
          </div>
          <label className="flex items-center justify-between gap-2 text-eve-muted">
            <span>Opacity</span>
            <input
              type="range"
              min={50}
              max={100}
              value={opacity}
              onChange={(e) => handleOpacity(Number(e.target.value))}
              className="flex-1 accent-[var(--eve-accent)]"
            />
            <span className="num-mono w-8 text-right text-[10px] text-eve-text">{opacity}%</span>
          </label>
        </div>
      )}

      {/* Body: Mini Sidebar + Compact Module */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside className="flex w-11 shrink-0 flex-col items-center gap-1 border-r border-eve-border bg-eve-panel/80 py-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const hasUnread =
              (item.id === 'killboard' && unreadKills) ||
              (item.id === 'chatlog' && unreadAlerts) ||
              (item.id === 'hits' && unreadHits) ||
              (item.id === 'timer' && unreadTimer);
            const isRunning =
              (item.id === 'farming' && farmingActive) ||
              (item.id === 'mining' && miningActive) ||
              (item.id === 'hits' && hitsActive) ||
              (item.id === 'timer' && timerActive);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                title={item.label}
                className={`relative flex w-9 flex-col items-center gap-0.5 border py-1 text-[8px] uppercase ${
                  active
                    ? 'border-eve-accent/60 bg-eve-accent-muted text-eve-accent'
                    : 'border-transparent text-eve-muted hover:text-eve-text'
                }`}
              >
                {hasUnread && (
                  <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]" />
                )}
                <Icon
                  className={`h-3.5 w-3.5 ${
                    isRunning
                      ? 'animate-pulse text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                      : ''
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </aside>

        <main className="min-w-0 flex-1 overflow-hidden">
          <div className={activeTab === 'local' ? 'h-full' : 'hidden'}>
            <CompactLocalDScan activeCharacterId={activeCharacterId} isActive={activeTab === 'local'} />
          </div>
          <div className={activeTab === 'killboard' ? 'h-full' : 'hidden'}>
            <CompactKillboard />
          </div>
          <div className={activeTab === 'chatlog' ? 'h-full' : 'hidden'}>
            <CompactChatlog />
          </div>
          <div className={activeTab === 'hits' ? 'h-full' : 'hidden'}>
            <CompactHitDetector />
          </div>
          <div className={activeTab === 'wormhole' ? 'h-full' : 'hidden'}>
            <CompactWormhole activeCharacterId={activeCharacterId} />
          </div>
          <div className={activeTab === 'farming' ? 'h-full' : 'hidden'}>
            <CompactFarming />
          </div>
          <div className={activeTab === 'mining' ? 'h-full' : 'hidden'}>
            <CompactMining />
          </div>
          <div className={activeTab === 'timer' ? 'h-full' : 'hidden'}>
            <CompactTimer />
          </div>
        </main>
      </div>
    </div>
  );
}
function CompactLocalDScan({
  activeCharacterId,
  isActive
}: {
  activeCharacterId: number | null;
  isActive: boolean;
}) {
  const [mode, setMode] = useState<'dscan' | 'local'>('dscan');
  const [dscanGroups, setDscanGroups] = useState<DScanGroupSummary[]>([]);
  const [localPilots, setLocalPilots] = useState<LocalPilotIntelDto[]>([]);

  useEffect(() => {
    return window.eveLens.intel.onPilotStatsUpdated((u) => {
      setLocalPilots((prev) =>
        prev.map((p) =>
          p.characterId === u.characterId
            ? { ...p, dangerRatio: u.dangerRatio, shipsDestroyed: u.shipsDestroyed }
            : p
        )
      );
    });
  }, []);
  const [loading, setLoading] = useState(false);
  const [zkillTarget, setZkillTarget] = useState<LocalPilotIntelDto | null>(null);
  const [zkillDontShow, setZkillDontShow] = useState(false);

  const openPilotZkill = (p: LocalPilotIntelDto) => {
    if (!p.characterId) return;
    if (localStorage.getItem('nel:zkillConfirmSkip') === '1') {
      void window.eveLens.app.openExternal(`https://zkillboard.com/character/${p.characterId}/`);
      return;
    }
    setZkillDontShow(false);
    setZkillTarget(p);
  };

  const [copiedSummary, setCopiedSummary] = useState(false);

  const runScanFromText = async (text: string) => {
    const parsed = parseEveClipboard(text);
    if (parsed.format !== 'dscan' && parsed.format !== 'local') return;
    setLoading(true);
    try {
      if (parsed.format === 'dscan') {
        setMode('dscan');
        setDscanGroups(await window.eveLens.intel.analyzeDScan(parsed.entries));
      } else {
        setMode('local');
        setLocalPilots(await window.eveLens.intel.analyzeLocalPilots(parsed.pilotNames, activeCharacterId));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isActive) return;
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const text = e.clipboardData?.getData('text/plain');
      if (text) void runScanFromText(text);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [activeCharacterId, isActive]);

  const pasteAndScan = async () => {
    const text = await window.eveLens.clipboard.readText();
    await runScanFromText(text);
  };

  const flattenedShips = (() => {
    const stacked = new Map<
      string,
      {
        key: string;
        typeId: number | null;
        typeName: string;
        groupName: string;
        threatTag: DScanGroupSummary['threatTag'];
        count: number;
      }
    >();
    for (const g of dscanGroups) {
      for (const item of g.items) {
        const mapKey = `${g.groupName}::${item.typeName}`;
        const existing = stacked.get(mapKey);
        if (existing) {
          existing.count += item.count;
        } else {
          stacked.set(mapKey, {
            key: mapKey,
            typeId: item.typeId,
            typeName: item.typeName,
            groupName: g.groupName,
            threatTag: g.threatTag,
            count: item.count
          });
        }
      }
    }
    return Array.from(stacked.values());
  })();

  const copyDscanSummary = () => {
    if (flattenedShips.length === 0) return;
    const total = flattenedShips.reduce((s, x) => s + x.count, 0);
    let summary: string;
    if (total <= 50) {
      summary = `D-Scan (${total}): ${flattenedShips.map((s) => `${s.count}x ${s.typeName}`).join(', ')}`;
    } else {
      let large = 0;
      let medium = 0;
      let small = 0;
      for (const s of flattenedShips) {
        const g = s.groupName.toLowerCase();
        if (/titan|supercarrier|carrier|dreadnought|force auxiliary|rorqual|freighter|battleship|marauder|black ops|battlecruiser|industrial/.test(g)) {
          large += s.count;
        } else if (/cruiser|barge|exhumer/.test(g)) {
          medium += s.count;
        } else {
          small += s.count;
        }
      }
      const parts: string[] = [];
      if (large > 0) parts.push(`${large} Large`);
      if (medium > 0) parts.push(`${medium} Medium`);
      if (small > 0) parts.push(`${small} Small`);
      summary = `D-Scan (${total} ships): ${parts.join(', ')}`;
    }
    navigator.clipboard.writeText(summary);
    setCopiedSummary(true);
    setTimeout(() => setCopiedSummary(false), 1500);
  };

  return (
    <div className="relative flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-eve-border bg-eve-panel/40 px-2.5 py-1.5">
        <span className="text-[10px] font-semibold uppercase text-eve-muted">
          {mode === 'dscan'
            ? `D-Scan (${dscanGroups.reduce((s, g) => s + g.count, 0)} hulls)`
            : `Local (${localPilots.length} pilots)`}
        </span>
        <div className="flex items-center gap-1">
          {mode === 'dscan' && flattenedShips.length > 0 && (
            <button
              type="button"
              onClick={copyDscanSummary}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] font-semibold text-eve-muted hover:text-eve-text"
              title="Copy D-Scan summary for chat"
            >
              {copiedSummary ? 'Copied' : 'Copy'}
            </button>
          )}
          <button
            type="button"
            disabled={loading}
            onClick={() => void pasteAndScan()}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent"
        >
          <ClipboardPaste className="h-3 w-3" />
          {loading ? 'Scanning...' : 'Paste Scan'}
        </button>
        </div>
      </div>

      {/* Column Labels */}
      <div className="flex items-center justify-between border-b border-eve-border/70 bg-eve-panel/70 px-3 py-1 text-[9px] font-semibold uppercase tracking-wider text-eve-muted">
        <span>{mode === 'dscan' ? 'Ship Type' : 'Name'}</span>
        <span>{mode === 'dscan' ? 'Count' : 'Standing / Danger'}</span>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {mode === 'dscan' ? (
          flattenedShips.length === 0 ? (
            <div className="p-4 text-center text-[11px] text-eve-muted">
              Copy D-Scan or Local in EVE and click Paste Scan.
            </div>
          ) : (
            flattenedShips.map((ship) => (
              <div
                key={ship.key}
                className="flex items-center justify-between gap-2 border border-eve-border bg-eve-panel/60 px-2 py-1"
              >
                <div className="flex min-w-0 items-center gap-1.5">
                  {ship.typeId && (
                    <EveIcon path={`types/${ship.typeId}/icon?size=64`} size={18} alt={ship.typeName} />
                  )}
                  <span className="truncate font-medium text-eve-text">{ship.typeName}</span>
                  <span className="shrink-0 border border-eve-border px-1 text-[9px] uppercase text-eve-accent">
                    [{ship.groupName}]
                  </span>
                </div>
                <span className="num-mono shrink-0 font-bold text-eve-accent">x{ship.count}</span>
              </div>
            ))
          )
        ) : (
          localPilots.map((p) => {
            const st = p.standing;
            const rowBg =
              st === null
                ? 'bg-eve-panel/50'
                : st >= 5
                  ? 'bg-sky-500/20'
                  : st > 0
                    ? 'bg-cyan-500/15'
                    : st <= -5
                      ? 'bg-red-500/20'
                      : st < 0
                        ? 'bg-amber-500/15'
                        : 'bg-eve-panel/50';
            return (
              <div
                key={p.name}
                className={`flex items-center justify-between gap-2 border border-eve-border px-2 py-1 ${rowBg}`}
              >
                <button
                  type="button"
                  onClick={() => openPilotZkill(p)}
                  title={p.characterId ? 'Open zKillboard in default browser' : undefined}
                  className="min-w-0 flex-1 text-left hover:text-eve-accent"
                >
                  <div className="truncate font-medium text-eve-text underline-offset-2 hover:underline">
                    {p.name}
                  </div>
                  <div className="truncate text-[10px] text-eve-muted">
                    {p.allianceName ?? p.corporationName ?? '-'}
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-1.5 text-[10px]">
                  {st !== null && (
                    <span
                      className={`num-mono border px-1 py-0.2 font-bold ${
                        st > 0
                          ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                          : st < 0
                            ? 'border-red-400/50 bg-red-500/15 text-red-300'
                            : 'border-eve-border text-eve-muted'
                      }`}
                    >
                      {st > 0 ? `+${st}` : st}
                    </span>
                  )}
                  <span
                    className={`num-mono w-9 text-right font-semibold ${
                      (p.dangerRatio ?? 0) >= 75 ? 'text-eve-danger' : 'text-eve-muted'
                    }`}
                  >
                    {p.dangerRatio !== null ? `${p.dangerRatio}%` : '-'}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>

      {zkillTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3">
          <div className="photon-panel w-full max-w-xs space-y-2.5 p-3 shadow-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-text">
              Open zKillboard
            </div>
            <p className="text-[11px] text-eve-text">
              This will open zKill in your default browser for{' '}
              <strong className="text-eve-accent">{zkillTarget.name}</strong>. Okay?
            </p>
            <label className="flex items-center gap-1.5 text-[11px] text-eve-muted">
              <input
                type="checkbox"
                checked={zkillDontShow}
                onChange={(e) => setZkillDontShow(e.target.checked)}
              />
              Don&apos;t show again
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setZkillTarget(null)}
                className="border border-eve-border bg-eve-panel px-2.5 py-1 text-[11px] text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (zkillDontShow) localStorage.setItem('nel:zkillConfirmSkip', '1');
                  if (zkillTarget.characterId) {
                    void window.eveLens.app.openExternal(
                      `https://zkillboard.com/character/${zkillTarget.characterId}/`
                    );
                  }
                  setZkillTarget(null);
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent"
              >
                Okay
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CompactKillboard() {
  const [overlayGroups, setOverlayGroups] = useState<KillTrackerGroupDto[]>([]);
  const [kills, setKills] = useState<KillmailRow[]>([]);
  const [dismissedState, setDismissedState] = useState<KillboardDismissState>(() =>
    loadKillboardDismissed()
  );

  useEffect(() => {
    const sync = () => setDismissedState(loadKillboardDismissed());
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:killboardDismissed') sync();
    };
    window.addEventListener(KILLBOARD_DISMISS_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(KILLBOARD_DISMISS_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const visibleKills = useMemo(
    () => filterVisibleKills(kills, dismissedState),
    [kills, dismissedState]
  );

  const loadPopoutData = useCallback(async () => {
    const groups = await window.eveLens.killboard.listGroups();
    const active = groups.filter((g) => g.isPopoutActive);
    setOverlayGroups(active);
    if (active.length > 0) {
      const lists = await Promise.all(
        active.map((g) => window.eveLens.killboard.getRecent(50, '', g.id))
      );
      const merged = new Map<number, KillmailRow>();
      for (const list of lists) {
        for (const k of list) {
          if (!merged.has(k.killmailId)) merged.set(k.killmailId, k);
        }
      }
      setKills(
        Array.from(merged.values())
          .sort((a, b) => b.killmailTime - a.killmailTime)
          .slice(0, 60)
      );
    } else {
      setKills([]);
    }
  }, []);

  useEffect(() => {
    void loadPopoutData();
    const u1 = window.eveLens.killboard.onNewKill((k) => {
      setOverlayGroups((curr) => {
        const activeIds = new Set(curr.map((g) => g.id));
        if (k.matchedGroupIds?.some((gid) => activeIds.has(gid))) {
          setKills((prev) =>
            prev.some((x) => x.killmailId === k.killmailId) ? prev : [k, ...prev].slice(0, 60)
          );
        }
        return curr;
      });
    });
    const u2 = window.eveLens.killboard.onPopoutGroupChanged(() => {
      void loadPopoutData();
    });
    return () => {
      u1();
      u2();
    };
  }, [loadPopoutData]);

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-eve-border bg-eve-panel/40 px-2.5 py-1.5">
        <div className="min-w-0">
          <div className="truncate text-[10px] font-semibold uppercase text-eve-accent">
            {overlayGroups.length === 0
              ? 'No Tracker Groups Selected'
              : overlayGroups.length === 1
                ? overlayGroups[0].name
                : `${overlayGroups.length} Trackers in Overlay`}
          </div>
          {overlayGroups.length === 1 && (
            <div className="truncate text-[9px] text-eve-muted">
              {overlayGroups[0].originSystemName
                ? `${overlayGroups[0].maxJumps ?? 0}j ${overlayGroups[0].originSystemName}`
                : overlayGroups[0].secFilter.toUpperCase()}
              {' · '}
              {overlayGroups[0].activityFilter.replace('_', ' ')}
            </div>
          )}
          {overlayGroups.length > 1 && (
            <div className="truncate text-[9px] text-eve-muted">
              {overlayGroups.map((g) => g.name).join(', ')}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {visibleKills.length > 0 && (
            <button
              type="button"
              onClick={() => clearAllKillboardKills()}
              className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[9px] font-semibold text-eve-muted hover:border-eve-danger/60 hover:text-eve-danger"
            >
              Clear
            </button>
          )}
          <span className="inline-flex shrink-0 items-center gap-1 text-[9px] font-semibold uppercase text-eve-success">
            <span className="h-1.5 w-1.5 rounded-full bg-eve-success animate-pulse" />
            Live
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {overlayGroups.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-eve-muted">
            In the main Kill Tracker, check <strong>Show in Overlay</strong> on any Tracker Group.
          </div>
        ) : visibleKills.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-eve-muted">
            Waiting for kills matching selected overlay trackers...
          </div>
        ) : (
          visibleKills.map((k) => (
            <div
              key={k.killmailId}
              onClick={() =>
                void window.eveLens.app.openExternal(`https://zkillboard.com/kill/${k.killmailId}/`)
              }
              className="flex w-full cursor-pointer items-center justify-between gap-2 border border-eve-border bg-eve-panel/60 px-2 py-1 text-left hover:border-eve-accent/60"
            >
              <div className="flex min-w-0 items-center gap-2">
                <EveIcon path={`types/${k.victimShipTypeId}/icon?size=64`} size={20} alt={k.victimShipName} />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-medium text-eve-text">{k.victimShipName}</span>
                    {k.classification && (
                      <span className="shrink-0 border border-eve-border px-1 text-[8px] uppercase text-eve-warning">
                        {k.classification}
                      </span>
                    )}
                  </div>
                  <div className="truncate text-[10px]">
                    <span className={getSecurityColorClass(k.security)}>
                      {k.solarSystemName} ({k.security.toFixed(1)})
                    </span>
                    <span className="text-eve-muted"> · {k.attackerCount} pilots</span>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-right">
                <div>
                  <div className="num-mono font-semibold text-eve-accent">
                    {formatIsk(k.totalValue, true)}
                  </div>
                  <div className="num-mono text-[9px] text-eve-muted">
                    {new Date(k.killmailTime).toLocaleTimeString()}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    dismissSingleKillboardKill(k.killmailId);
                  }}
                  title="Clear this kill"
                  className="px-1 text-xs font-bold text-eve-muted hover:text-eve-danger"
                >
                  ×
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
function CompactChatlog() {
  const [events, setEvents] = useState<IntelTrackerAlertEvent[]>([]);
  const [volumePct, setVolumePct] = useState(70);

  useEffect(() => {
    void window.eveLens.intelTracker.start();
    void window.eveLens.intelTracker.getRecentEvents().then(setEvents);
    void window.eveLens.app.getSettings().then((s) => {
      if (typeof s.intelTrackerVolumePct === 'number') setVolumePct(s.intelTrackerVolumePct);
    });
  }, []);

  useEffect(() => {
    const unsubEvent = window.eveLens.intelTracker.onEvent((ev) => {
      setEvents((prev) => [ev, ...prev].slice(0, 60));
      if (ev.showInOverlay !== false) {
        playAlertSound(ev.soundId, volumePct);
      }
    });
    const unsubSync = window.eveLens.intelTracker.onEventsSync((synced) => {
      setEvents(synced);
    });
    return () => {
      unsubEvent();
      unsubSync();
    };
  }, [volumePct]);

  const visibleEvents = events.filter((ev) => ev.showInOverlay !== false);

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center justify-between gap-1 border-b border-eve-border bg-eve-panel/40 px-2.5 py-1.5">
        <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-eve-muted">
          <BellRing className="h-3 w-3 text-eve-warning" />
          Intel ({visibleEvents.length})
        </span>
        <div className="flex items-center gap-1.5">
          {visibleEvents.length > 0 && (
            <button
              type="button"
              onClick={() => void window.eveLens.intelTracker.clearEvents()}
              title="Clear all alerts"
              className="inline-flex items-center gap-0.5 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[9px] text-eve-muted hover:border-eve-danger/60 hover:text-eve-danger"
            >
              <Trash2 className="h-2.5 w-2.5" />
              Clear
            </button>
          )}
          <span className="inline-flex items-center gap-1 border border-eve-success/50 bg-eve-success/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-eve-success">
            Live
          </span>
        </div>
      </div>

      <div className="flex-1 space-y-1 overflow-y-auto p-2">
        {visibleEvents.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-eve-muted">
            Listening for active trackers with &ldquo;Show in Overlay&rdquo; enabled.
          </div>
        ) : (
          visibleEvents.map((ev) => (
            <div
              key={ev.id}
              className={`border px-2 py-1 ${
                ev.nameCalled
                  ? 'border-eve-danger/60 bg-eve-danger/10'
                  : 'border-eve-border bg-eve-panel/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px]">
                <span className={`truncate font-semibold ${ev.systemName ? 'text-yellow-300' : 'text-eve-accent'}`}>
                  {ev.systemName
                    ? `${ev.systemName}${ev.jumpsAway !== null ? ` (${ev.jumpsAway} ${ev.jumpsAway === 1 ? 'jump' : 'jumps'})` : ''}`
                    : ev.channel}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="num-mono text-eve-muted">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => void window.eveLens.intelTracker.dismissEvent(ev.id)}
                    title="Dismiss alert"
                    className="text-eve-muted hover:text-eve-danger"
                  >
                    <X className="h-2.5 w-2.5" />
                  </button>
                </div>
              </div>
              <div className="break-words whitespace-normal text-eve-text">
                <span
                  className={`font-semibold ${
                    ev.channel === 'Convo Invite' ? 'text-fuchsia-300' : 'text-cyan-300'
                  }`}
                >
                  {ev.sender}:{' '}
                </span>
                {renderHighlightedIntelMessage(ev.message, ev.systemName, ev.jumpsAway, ev.matchedWatches, ev.detectedSystems)}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
function CompactWormhole({ activeCharacterId: _activeCharacterId }: { activeCharacterId: number | null }) {
  const [chain, setChain] = useState<WhChainState>(() => loadWhChain());
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);

  useEffect(() => {
    const sync = () => setChain(loadWhChain());
    window.addEventListener(WH_CHAIN_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WH_CHAIN_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  // Build columns: main chain (children[0]) in column 0; any branch (children[1+]) starts a column to the right
  const columns: WhNode[][] = [];
  if (chain.rootId && chain.nodes[chain.rootId]) {
    const walk = (startId: string, colIdx: number) => {
      if (!columns[colIdx]) columns[colIdx] = [];
      let curr: WhNode | undefined = chain.nodes[startId];
      while (curr) {
        columns[colIdx].push(curr);
        if (curr.children.length > 1) {
          for (let i = 1; i < curr.children.length; i++) {
            walk(curr.children[i], columns.length);
          }
        }
        curr = curr.children[0] ? chain.nodes[curr.children[0]] : undefined;
      }
    };
    walk(chain.rootId, 0);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/40 px-2.5 py-1.5">
        <span className="text-[10px] font-semibold uppercase text-eve-muted">
          WH Chain ({Object.keys(chain.nodes).length})
        </span>
        <button
          type="button"
          onClick={() => setConfirmClearOpen(true)}
          className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:border-eve-danger/60 hover:text-eve-danger"
        >
          <Trash2 className="h-2.5 w-2.5" />
          Clear
        </button>
      </div>

      <div className="flex-1 overflow-auto p-2">
        {columns.length === 0 ? (
          <div className="p-4 text-center text-[11px] text-eve-muted">
            No wormhole chain mapped yet. Enter a J-space wormhole from K-space to start.
          </div>
        ) : (
          <div className="flex items-start gap-2">
            {columns.map((col, cIdx) => (
              <div key={cIdx} className="flex min-w-[140px] flex-col gap-1">
                {cIdx > 0 && (
                  <div className="text-[9px] font-semibold uppercase tracking-wider text-eve-accent">
                    Branch {cIdx}
                  </div>
                )}
                {col.map((n, idx) => {
                  const isCurrent = chain.currentSystemId === n.solarSystemId;
                  return (
                    <div key={n.id}>
                      <div
                        className={`flex items-center justify-between gap-1.5 border px-2 py-1 text-[11px] ${
                          isCurrent
                            ? 'border-emerald-400/80 bg-emerald-500/15 text-emerald-200 font-semibold'
                            : 'border-eve-border bg-eve-panel/70 text-eve-text'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span className="shrink-0 text-[10px] font-bold text-eve-accent">
                            {n.whClass}
                          </span>
                          <span className="truncate">{n.solarSystemName}</span>
                        </div>
                        {n.shipKills24h > 0 && (
                          <span className="num-mono shrink-0 text-[10px] text-rose-300">
                            ☠ {n.shipKills24h}
                          </span>
                        )}
                      </div>
                      {idx < col.length - 1 && (
                        <div className="text-center text-[10px] text-eve-muted">↓</div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear Wormhole Chain"
        message="Are you sure? This will clear all mapped wormholes and branches in this chain."
        confirmLabel="Clear"
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setChain(clearWhChain());
          setConfirmClearOpen(false);
        }}
      />
    </div>
  );
}

function CompactMining() {
  const { characters } = useAccounts();
  const [multiboxCharId, setMultiboxCharId] = useState<number | ''>('');
  const [multiboxSlots, setMultiboxSlots] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('eveLens:miningMultibox');
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean; slots?: Array<number | null> };
        if (parsed.enabled && Array.isArray(parsed.slots)) {
          return parsed.slots.filter((id): id is number => typeof id === 'number');
        }
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [liveMining, setLiveMining] = useState<{
    running: boolean;
    logDir: string;
    startedAt: number | null;
    totalUnits: number;
    totalVolumeM3: number;
    totalRawIsk: number;
    totalCompressedIsk: number;
    ores: Array<{
      typeName: string;
      quantity: number;
      volumeM3: number;
      rawValueIsk: number;
      compressedValueIsk: number;
    }>;
  } | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    void window.eveLens.mining.getLiveStatus().then(setLiveMining);
    return window.eveLens.mining.onLiveUpdate(setLiveMining);
  }, []);

  useEffect(() => {
    if (!liveMining?.running) return;
    const t = window.setInterval(() => {
      void window.eveLens.mining.getLiveStatus().then(setLiveMining);
    }, 1500);
    return () => window.clearInterval(t);
  }, [liveMining?.running]);

  useEffect(() => {
    if (!liveMining?.running || !liveMining.startedAt) {
      setElapsedSec(0);
      return;
    }
    const tick = () => setElapsedSec(Math.max(0, Math.floor((Date.now() - liveMining.startedAt!) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [liveMining?.running, liveMining?.startedAt]);

  const iskPerHr =
    elapsedSec > 0 && (liveMining?.totalRawIsk ?? 0) > 0
      ? Math.round((liveMining!.totalRawIsk * 3600) / elapsedSec)
      : 0;
  const m3PerHr =
    elapsedSec > 0 && (liveMining?.totalVolumeM3 ?? 0) > 0
      ? Math.round((liveMining!.totalVolumeM3 * 3600) / elapsedSec)
      : 0;

  const formatDur = (sec: number) => {
    const hh = Math.floor(sec / 3600);
    const mm = Math.floor((sec % 3600) / 60);
    const ss = sec % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto p-2.5 text-xs">
      <div className="flex shrink-0 items-center justify-between gap-1.5 border border-eve-border bg-eve-panel px-2.5 py-1.5">
        <span className="text-[10px] font-semibold uppercase text-eve-accent">Live Mining</span>
        {liveMining?.running && multiboxSlots.length > 0 && (
          <select
            value={multiboxCharId ? String(multiboxCharId) : ''}
            onChange={(e) => setMultiboxCharId(e.target.value ? Number(e.target.value) : '')}
            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text outline-none focus:border-eve-accent"
          >
            <option value="">All Characters</option>
            {multiboxSlots.map((id) => {
              const c = characters.find((ch) => ch.characterId === id);
              return (
                <option key={id} value={id}>
                  {c?.characterName ?? `Pilot #${id}`}
                </option>
              );
            })}
          </select>
        )}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              if (liveMining?.running) {
                const st = await window.eveLens.mining.stopLogWatcher();
                const endedAt = Date.now();
                const startedAt = st.startedAt ?? endedAt - elapsedSec * 1000;
                const durationSec = Math.max(1, Math.round((endedAt - startedAt) / 1000));
                const mbSlots = (() => {
                  try {
                    const raw = localStorage.getItem('eveLens:miningMultibox');
                    if (!raw) return [];
                    const parsed = JSON.parse(raw) as { enabled?: boolean; slots?: Array<number | null> };
                    if (!parsed.enabled || !Array.isArray(parsed.slots)) return [];
                    return parsed.slots.filter((id): id is number => typeof id === 'number');
                  } catch {
                    return [];
                  }
                })();
                const multiboxPilots =
                  mbSlots.length > 0
                    ? mbSlots.map((id) => {
                        const c = characters.find((ch) => ch.characterId === id);
                        const cname = c?.characterName ?? `Pilot #${id}`;
                        const cs = st.byCharacter?.[cname];
                        return {
                          characterId: id,
                          characterName: cname,
                          shipName: 'Mining Ship',
                          boostName: 'No Boost',
                          durationSec,
                          totalUnits: cs?.totalUnits ?? 0,
                          totalVolumeM3: cs?.totalVolumeM3 ?? 0,
                          rawIsk: cs?.totalRawIsk ?? 0,
                          compressedIsk: cs?.totalCompressedIsk ?? 0,
                          ores: cs?.ores ?? []
                        };
                      })
                    : undefined;
                const entry = {
                  id: `${endedAt}-${Math.random().toString(36).slice(2, 7)}`,
                  name: `Mining Session (${new Date(endedAt).toLocaleTimeString()})`,
                  description: 'Saved from Overlay',
                  shipName: multiboxPilots ? 'Multibox' : 'Mining Ship',
                  hubName: 'Jita',
                  startedAt,
                  endedAt,
                  durationSec,
                  totalUnits: st.totalUnits,
                  totalVolumeM3: st.totalVolumeM3,
                  totalRawIsk: st.totalRawIsk,
                  totalCompressedIsk: st.totalCompressedIsk,
                  oresSummary: st.ores
                    .map((o: { typeName: string; volumeM3: number }) => `${o.typeName}: ${o.volumeM3.toLocaleString()} m³`)
                    .join(', '),
                  ores: st.ores,
                  multiboxPilots
                };
                try {
                  const prev = JSON.parse(localStorage.getItem('eveLens:miningSessions') || '[]') as unknown[];
                  localStorage.setItem('eveLens:miningSessions', JSON.stringify([entry, ...prev].slice(0, 50)));
                } catch {
                  localStorage.setItem('eveLens:miningSessions', JSON.stringify([entry]));
                }
                setLiveMining(await window.eveLens.mining.clearLive());
              } else {
                await window.eveLens.mining.clearLive();
                const dir = getGamelogsDir();
                setLiveMining(await window.eveLens.mining.startLogWatcher(dir));
              }
            }}
            className={`border px-2 py-0.5 text-[10px] font-semibold ${
              liveMining?.running
                ? 'border-rose-500/60 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
            }`}
          >
            {liveMining?.running ? 'Stop' : 'Start'}
          </button>
          <span className="num-mono font-bold text-eve-text">{formatDur(elapsedSec)}</span>
        </div>
      </div>

      <div className="grid shrink-0 grid-cols-2 gap-1.5 text-center">
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-eve-accent">{formatIsk(liveMining?.totalRawIsk ?? 0)}</div>
          <div className="text-[9px] text-eve-muted">Worth ({formatIsk(iskPerHr)}/h)</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-emerald-300">{formatIsk(liveMining?.totalCompressedIsk ?? 0)}</div>
          <div className="text-[9px] text-eve-muted">Compressed</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-eve-text">{(liveMining?.totalVolumeM3 ?? 0).toLocaleString()} m³</div>
          <div className="text-[9px] text-eve-muted">Mined ({m3PerHr.toLocaleString()} m³/h)</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-eve-text">{(liveMining?.totalUnits ?? 0).toLocaleString()}</div>
          <div className="text-[9px] text-eve-muted">Units</div>
        </div>
      </div>

      <div className="space-y-1">
        {!liveMining || liveMining.ores.length === 0 ? (
          <div className="border border-eve-border/60 bg-eve-bg/50 p-3 text-center text-[10px] text-eve-muted">
            Click Start to track live mining yields from Gamelogs.
          </div>
        ) : (
          liveMining.ores.map((o) => (
            <div
              key={o.typeName}
              className="flex items-center justify-between border border-eve-border/60 bg-eve-bg/50 px-2.5 py-1 text-[11px]"
            >
              <span className="truncate font-medium text-eve-text">{o.typeName}</span>
              <span className="num-mono shrink-0 text-emerald-300">
                {o.volumeM3.toLocaleString()} m³ · {formatIsk(o.rawValueIsk)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
function CompactFarming() {
  const { characters } = useAccounts();
  const [multiboxCharId, setMultiboxCharId] = useState<number | ''>('');
  const [multiboxSlots, setMultiboxSlots] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('eveLens:farmingMultibox');
      if (raw) {
        const parsed = JSON.parse(raw) as { enabled?: boolean; slots?: Array<number | null> };
        if (parsed.enabled && Array.isArray(parsed.slots)) {
          return parsed.slots.filter((id): id is number => typeof id === 'number');
        }
      }
    } catch {
      // ignore
    }
    return [];
  });
  const [live, setLive] = useState<{
    running: boolean;
    activityType?: FarmingActivityType;
    elapsedSec: number;
    bountyIsk?: number;
    missionRewardIsk?: number;
    lpEarned?: number;
    netIsk: number;
    iskPerHour: number;
    runsCount: number;
    highestHitDealt: number;
    highestHitReceived: number;
    shipsKilled: number;
    totalJumps: number;
    history?: Array<{ elapsedSec: number; totalIsk: number }>;
  }>(() => {
    try {
      const raw = localStorage.getItem('eveLens:farmingLive');
      if (raw) return JSON.parse(raw);
    } catch {
      // ignore
    }
    return {
      running: false,
      elapsedSec: 0,
      netIsk: 0,
      iskPerHour: 0,
      runsCount: 0,
      highestHitDealt: 0,
      highestHitReceived: 0,
      shipsKilled: 0,
      totalJumps: 0
    };
  });

  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualPasteText, setManualPasteText] = useState('');

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem('eveLens:farmingLive');
        if (raw) setLive(JSON.parse(raw));
      } catch {
        // ignore
      }
    };
    const onPasteResult = () => {
      try {
        const raw = localStorage.getItem('eveLens:farmingPasteResult');
        if (!raw) return;
        const parsed = JSON.parse(raw) as { ok: boolean; addedIsk?: number; error?: string };
        setPasteNotice(parsed.ok && parsed.addedIsk ? `+${formatIsk(parsed.addedIsk)}` : parsed.error || 'Failed');
        window.setTimeout(() => setPasteNotice(null), 3000);
      } catch {
        // ignore
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:farmingLive') sync();
      if (e.key === 'eveLens:farmingPasteResult') onPasteResult();
      if (e.key === 'eveLens:farmingMultibox') {
        try {
          const parsed = e.newValue ? (JSON.parse(e.newValue) as { enabled?: boolean; slots?: Array<number | null> }) : null;
          setMultiboxSlots(parsed?.enabled && Array.isArray(parsed.slots) ? parsed.slots.filter((id): id is number => typeof id === 'number') : []);
        } catch {
          setMultiboxSlots([]);
        }
      }
      if (e.key === 'eveLens:farmingPasteResultNonce') onPasteResult();
    };
    window.addEventListener('nel:farming-live', sync);
    window.addEventListener('nel:farming-paste-result', onPasteResult);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('nel:farming-live', sync);
      window.removeEventListener('nel:farming-paste-result', onPasteResult);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const fmtIsk = (v: number) =>
    v >= 1_000_000_000
      ? `${(v / 1_000_000_000).toFixed(2)} B`
      : v >= 1_000_000
        ? `${(v / 1_000_000).toFixed(2)} M`
        : `${Math.round(v).toLocaleString()}`;
  const safeElapsed = Number.isFinite(live.elapsedSec) ? live.elapsedSec : 0;
  const h = Math.floor(safeElapsed / 3600);
  const m = Math.floor((safeElapsed % 3600) / 60);
  const s = safeElapsed % 60;
  const dur = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  const dispatchPasteLoot = (text: string) => {
    setPasteNotice('Appraising...');
    localStorage.setItem('eveLens:farmingPasteLoot', text);
    localStorage.setItem('eveLens:farmingPasteLootNonce', String(Date.now()));
    window.dispatchEvent(new CustomEvent('nel:farming-paste-loot', { detail: text }));
  };

  const handlePasteLootClick = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        dispatchPasteLoot(clip);
        return;
      }
    } catch {
      // fallback to manual paste box
    }
    setManualPasteOpen((v) => !v);
  };

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto p-2.5 text-xs">
      <div className="flex shrink-0 items-center justify-between gap-1.5 border border-eve-border bg-eve-panel px-2.5 py-1.5">
        <select
          value={live.activityType ?? 'Combat Sites'}
          disabled={live.running}
          onChange={(e) => {
            const nextActivity = e.target.value as FarmingActivityType;
            setLive((prev) => ({ ...prev, activityType: nextActivity }));
            localStorage.setItem('eveLens:farmingSetActivity', nextActivity);
            localStorage.setItem('eveLens:farmingSetActivityNonce', String(Date.now()));
            window.dispatchEvent(new CustomEvent('nel:farming-set-activity', { detail: nextActivity }));
          }}
          className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] font-semibold uppercase text-eve-accent outline-none disabled:opacity-60"
        >
          {FARMING_ACTIVITY_TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        {live.running && multiboxSlots.length > 0 && (
          <select
            value={multiboxCharId ? String(multiboxCharId) : ''}
            onChange={(e) => setMultiboxCharId(e.target.value ? Number(e.target.value) : '')}
            className="border border-eve-border bg-eve-panel px-1.5 py-1 text-[10px] text-eve-text outline-none focus:border-eve-accent"
          >
            <option value="">All Pilots</option>
            {multiboxSlots.map((id) => {
              const c = characters.find((ch) => ch.characterId === id);
              return (
                <option key={id} value={id}>
                  {c?.characterName ?? `Pilot #${id}`}
                </option>
              );
            })}
          </select>
        )}
        <div className="flex items-center gap-1.5">
          {!live.running ? (
            <button
              type="button"
              onClick={() => {
                localStorage.setItem(
                  'eveLens:farmingLive',
                  JSON.stringify({
                    running: true,
                    startedAt: Date.now(),
                    elapsedSec: 0,
                    activityType: live.activityType ?? 'Combat Sites',
                    netIsk: 0,
                    bountyIsk: 0,
                    missionRewardIsk: 0,
                    lpEarned: 0,
                    iskPerHour: 0,
                    runsCount: 0,
                    highestHitDealt: 0,
                    highestHitReceived: 0,
                    shipsKilled: 0,
                    totalJumps: 0,
                    history: []
                  })
                );
                window.dispatchEvent(new Event('nel:farming-live'));
                localStorage.setItem('eveLens:farmingStartNonce', String(Date.now()));
                window.dispatchEvent(new Event('nel:farming-start-session'));
              }}
              className="inline-flex items-center gap-1 border border-emerald-500/60 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              <Play className="h-2.5 w-2.5" />
              Start Session
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void handlePasteLootClick()}
                title="Paste loot from clipboard and add to totals"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
              >
                <ClipboardPaste className="h-2.5 w-2.5 shrink-0" />
                {pasteNotice ?? 'Paste Loot'}
              </button>
              <button
                type="button"
                onClick={() => {
                  localStorage.setItem('eveLens:farmingStopNonce', String(Date.now()));
                  window.dispatchEvent(new Event('nel:farming-stop-session'));
                }}
                title="Stop and save farming session"
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap border border-rose-500/60 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25"
              >
                <Square className="h-2.5 w-2.5 shrink-0" />
                Stop
              </button>
            </>
          )}
          <span className="num-mono font-bold text-eve-text">{dur}</span>
        </div>
      </div>
      {live.running && manualPasteOpen && (
        <div className="flex shrink-0 gap-1 border border-eve-border bg-eve-panel p-1.5">
          <textarea
            rows={2}
            value={manualPasteText}
            onChange={(e) => setManualPasteText(e.target.value)}
            placeholder="Paste cargo items here (Ctrl+V)..."
            className="min-w-0 flex-1 border border-eve-border bg-eve-bg p-1 text-[10px] text-eve-text outline-none focus:border-eve-accent"
          />
          <button
            type="button"
            disabled={!manualPasteText.trim()}
            onClick={() => {
              if (!manualPasteText.trim()) return;
              dispatchPasteLoot(manualPasteText);
              setManualPasteText('');
              setManualPasteOpen(false);
            }}
            className="shrink-0 border border-eve-accent/60 bg-eve-accent-muted px-2 py-1 text-[10px] font-semibold text-eve-accent disabled:opacity-40"
          >
            Add
          </button>
        </div>
      )}
      <div className="grid shrink-0 grid-cols-3 gap-1.5 text-center">
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-eve-accent">{fmtIsk(live.netIsk)}</div>
          <div className="text-[9px] text-eve-muted">Net ISK</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-emerald-300">{fmtIsk(live.iskPerHour)}/h</div>
          <div className="text-[9px] text-eve-muted">ISK / Hour</div>
        </div>
        <div className="relative flex flex-col items-center justify-center border border-eve-border bg-eve-panel p-1.5">
          <span className="num-mono font-bold text-eve-text">{live.runsCount}</span>
          <div className="text-[9px] text-eve-muted">Sites</div>
          <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 flex-col gap-1">
            <button
              type="button"
              onClick={() => {
                const nextCount = live.runsCount + 1;
                setLive({ ...live, runsCount: nextCount });
                localStorage.setItem('eveLens:farmingAddRunNonce', String(Date.now()));
                window.dispatchEvent(new Event('nel:farming-add-run'));
              }}
              title="Add completed site / run"
              className="w-6 border border-eve-accent/60 bg-eve-accent-muted py-0.5 text-center text-[10px] font-bold leading-tight text-eve-accent hover:bg-eve-accent/25"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => {
                const nextCount = Math.max(0, live.runsCount - 1);
                setLive({ ...live, runsCount: nextCount });
                localStorage.setItem('eveLens:farmingSubRunNonce', String(Date.now()));
                window.dispatchEvent(new Event('nel:farming-sub-run'));
              }}
              title="Remove 1 site / run"
              className="w-6 border border-eve-danger/60 bg-eve-danger/15 py-0.5 text-center text-[10px] font-bold leading-tight text-eve-danger hover:bg-eve-danger/25"
            >
              -
            </button>
          </div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-emerald-300">{fmtIsk(live.missionRewardIsk ?? 0)}</div>
          <div className="text-[9px] text-eve-muted">Missions</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-emerald-300">{fmtIsk(live.bountyIsk ?? 0)}</div>
          <div className="text-[9px] text-eve-muted">Bounties</div>
        </div>
        <div className="border border-eve-border bg-eve-panel p-1.5">
          <div className="num-mono font-bold text-amber-300">{(live.lpEarned ?? 0).toLocaleString()}</div>
          <div className="text-[9px] text-eve-muted">LP Earned</div>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-4 gap-1 text-center text-[10px]">
        <div className="border border-eve-border bg-eve-bg p-1">
          <div className="num-mono font-bold text-emerald-300">{live.highestHitDealt}</div>
          <div className="text-[8px] text-eve-muted">Max Dealt</div>
        </div>
        <div className="border border-eve-border bg-eve-bg p-1">
          <div className="num-mono font-bold text-rose-300">{live.highestHitReceived}</div>
          <div className="text-[8px] text-eve-muted">Max Taken</div>
        </div>
        <div className="border border-eve-border bg-eve-bg p-1">
          <div className="num-mono font-bold text-eve-accent">{live.shipsKilled}</div>
          <div className="text-[8px] text-eve-muted">Kills</div>
        </div>
        <div className="border border-eve-border bg-eve-bg p-1">
          <div className="num-mono font-bold text-sky-300">{live.totalJumps}</div>
          <div className="text-[8px] text-eve-muted">Jumps</div>
        </div>
      </div>
      <div className="min-h-[96px] w-full flex-1">
        <IncomeGraph history={live.history ?? []} compact />
      </div>
    </div>
  );
}
function CompactTimer() {
  const [mode, setMode] = useState<'stopwatch' | 'countdown'>('stopwatch');
  const [running, setRunning] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [countdownMin, setCountdownMin] = useState('15');
  const [soundId, setSoundId] = useState<AlertSoundId>(() => {
    const saved = localStorage.getItem('eveLens:overlayTimerSound');
    return (saved as AlertSoundId) || 'alarm';
  });
  const [volumePct, setVolumePct] = useState<number>(() => {
    const saved = Number(localStorage.getItem('eveLens:overlayTimerVolume'));
    return Number.isFinite(saved) && saved >= 0 ? saved : 75;
  });
  const [alarmRinging, setAlarmRinging] = useState(false);

  useEffect(() => {
    if (!alarmRinging || soundId === 'none') return;
    playAlertSound(soundId, volumePct);
    const t = window.setInterval(() => {
      playAlertSound(soundId, volumePct);
    }, 2500);
    return () => window.clearInterval(t);
  }, [alarmRinging, soundId, volumePct]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent('nel:overlay-timer-state', { detail: running }));
  }, [running]);

  useEffect(() => {
    if (!running) return;
    const t = window.setInterval(() => {
      setSeconds((prev) => {
        if (mode === 'countdown') {
          if (prev <= 1) {
            setRunning(false);
            setAlarmRinging(true);
            window.dispatchEvent(new Event('nel:overlay-timer-alert'));
            return 0;
          }
          return prev - 1;
        }
        return prev + 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [running, mode]);

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const display = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;

  return (
    <div className="space-y-3 p-3 text-xs">
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setMode('stopwatch');
            setSeconds(0);
          }}
          className={`flex-1 border py-1 text-[11px] font-semibold ${
            mode === 'stopwatch'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted'
          }`}
        >
          Stopwatch
        </button>
        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setMode('countdown');
            setSeconds((Number(countdownMin) || 15) * 60);
          }}
          className={`flex-1 border py-1 text-[11px] font-semibold ${
            mode === 'countdown'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted'
          }`}
        >
          Countdown
        </button>
      </div>

      {mode === 'countdown' && !running && (
        <div className="flex items-center justify-center gap-2">
          <span className="text-[11px] text-eve-muted">Minutes:</span>
          <input
            type="number"
            min={1}
            value={countdownMin}
            onChange={(e) => {
              setCountdownMin(e.target.value);
              setSeconds(Math.max(0, (Number(e.target.value) || 0) * 60));
            }}
            className="w-16 border border-eve-border bg-eve-bg px-2 py-0.5 text-center text-xs text-eve-text"
          />
        </div>
      )}

      <div className="num-mono border border-eve-border bg-eve-panel py-4 text-center text-2xl font-bold text-eve-accent">
        {display}
      </div>

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setRunning((r) => !r)}
          className="flex-1 border border-eve-accent/60 bg-eve-accent-muted py-1.5 text-xs font-semibold text-eve-accent"
        >
          {running ? 'Pause' : 'Start'}
        </button>
        <button
          type="button"
          onClick={() => {
            setRunning(false);
            setSeconds(mode === 'countdown' ? (Number(countdownMin) || 15) * 60 : 0);
          }}
          className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
        >
          Reset
        </button>
      </div>

      {alarmRinging && (
        <div className="flex items-center justify-between gap-2 border border-rose-500/60 bg-rose-500/15 px-2.5 py-2 text-[11px]">
          <span className="animate-pulse font-semibold text-rose-300">Timer Finished!</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAlarmRinging(false);
                setSeconds(5 * 60);
                setRunning(true);
              }}
              className="border border-amber-500/60 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/25"
            >
              Snooze 5m
            </button>
            <button
              type="button"
              onClick={() => setAlarmRinging(false)}
              className="border border-rose-500/60 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/30"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-2 border-t border-eve-border pt-2.5 text-[11px]">
        <select
          value={soundId}
          onChange={(e) => {
            const next = e.target.value as AlertSoundId;
            setSoundId(next);
            localStorage.setItem('eveLens:overlayTimerSound', next);
          }}
          className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text"
        >
          <option value="none">No Sound</option>
          <option value="alarm">Red Alarm</option>
          <option value="klaxon">Klaxon</option>
          <option value="siren">Siren</option>
          <option value="horn">Fleet Horn</option>
          <option value="alert-pulse">Alert Pulse</option>
          <option value="double-beep">Double Beep</option>
        </select>
        <input
          type="range"
          min={0}
          max={100}
          value={volumePct}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolumePct(v);
            localStorage.setItem('eveLens:overlayTimerVolume', String(v));
          }}
          className="w-20 accent-[var(--eve-accent)]"
          title={`Volume: ${volumePct}%`}
        />
        <button
          type="button"
          disabled={soundId === 'none'}
          onClick={() => playAlertSound(soundId, volumePct)}
          className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:text-eve-text disabled:opacity-40"
        >
          Test
        </button>
      </div>
    </div>
  );
}



function CompactHitDetector() {
  const { characters } = useAccounts();
  const [selectedIds, setSelectedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('eveLens:hitDetectorSlots');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [running, setRunning] = useState(false);
  const [hitsByChar, setHitsByChar] = useState<
    Record<string, { characterName: string; damage: number; attacker: string; quality: string; timestamp: number }>
  >({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [previewByChar, setPreviewByChar] = useState<Record<number, PreviewCropConfig>>(() =>
    loadPreviewConfigs()
  );
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => loadPinnedIds());
  const [autoPromote, setAutoPromote] = useState<boolean>(() => loadAutoPromote());
  const [disabledIds, setDisabledIds] = useState<number[]>(() => loadDisabledIds());
  const [previewMutedIds, setPreviewMutedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem('eveLens:hitDetectorOverlayPreviewMuted');
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [promotedIds, setPromotedIds] = useState<number[]>([]);

  useEffect(() => {
    const syncPreview = () => setPreviewByChar(loadPreviewConfigs());
    const syncPinned = () => setPinnedIds(loadPinnedIds());
    const syncAutoPromote = () => setAutoPromote(loadAutoPromote());
    const syncDisabled = () => setDisabledIds(loadDisabledIds());
    const onStoragePreview = (e: StorageEvent) => {
      if (e.key === PREVIEW_CFG_KEY) syncPreview();
      if (e.key === PINNED_KEY) syncPinned();
      if (e.key === AUTO_PROMOTE_KEY) syncAutoPromote();
      if (e.key === DISABLED_KEY) syncDisabled();
    };
    window.addEventListener('nel:hit-detector-preview', syncPreview);
    window.addEventListener('nel:hit-detector-pinned', syncPinned);
    window.addEventListener('nel:hit-detector-autopromote', syncAutoPromote);
    window.addEventListener('nel:hit-detector-disabled', syncDisabled);
    window.addEventListener('storage', onStoragePreview);
    return () => {
      window.removeEventListener('nel:hit-detector-preview', syncPreview);
      window.removeEventListener('nel:hit-detector-pinned', syncPinned);
      window.removeEventListener('nel:hit-detector-autopromote', syncAutoPromote);
      window.removeEventListener('nel:hit-detector-disabled', syncDisabled);
      window.removeEventListener('storage', onStoragePreview);
    };
  }, []);

  useEffect(() => {
    const syncSlots = () => {
      try {
        const raw = localStorage.getItem('eveLens:hitDetectorSlots');
        setSelectedIds(raw ? (JSON.parse(raw) as number[]) : []);
      } catch {
        setSelectedIds([]);
      }
    };
    const syncRunning = (e: Event) => {
      setRunning((e as CustomEvent<boolean>).detail);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:hitDetectorSlots') syncSlots();
      if (e.key === 'eveLens:hitDetectorRunning' && e.newValue !== null) {
        setRunning(e.newValue === 'true');
      }
    };
    window.addEventListener('nel:hit-detector-slots', syncSlots);
    window.addEventListener('nel:hit-detector-running', syncRunning);
    window.addEventListener('storage', onStorage);
    void window.eveLens.hitDetector.getStatus().then((st) => {
      setRunning(st.running);
      setHitsByChar(st.hits ?? {});
    });
    const unsub = window.eveLens.hitDetector.onHit((evt) => {
      setHitsByChar((prev) => ({ ...prev, [evt.characterName.toLowerCase()]: evt }));
      const hitChar = characters.find(
        (c) => c.characterName.toLowerCase() === evt.characterName.toLowerCase()
      );
      if (hitChar) {
        setPromotedIds((prev) => [hitChar.characterId, ...prev.filter((id) => id !== hitChar.characterId)]);
      }
    });
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => {
      window.removeEventListener('nel:hit-detector-slots', syncSlots);
      window.removeEventListener('nel:hit-detector-running', syncRunning);
      window.removeEventListener('storage', onStorage);
      unsub();
      window.clearInterval(t);
    };
  }, []);

  const selectedChars = selectedIds
    .filter((id) => !disabledIds.includes(id))
    .map((id) => characters.find((c) => c.characterId === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));
  const systemByChar = useCharacterSystems(
    selectedChars.map((c) => c.characterId),
    selectedChars.length > 0
  );

  const hasPreviewEnabled = (charId: number) =>
    (previewByChar[charId] ?? DEFAULT_PREVIEW_CONFIG).mode !== 'off' &&
    !previewMutedIds.includes(charId);

  const livePreviewChars: typeof selectedChars = [];
  for (const c of selectedChars) {
    if (livePreviewChars.length >= MAX_LIVE_PREVIEWS) break;
    if (pinnedIds.includes(c.characterId) && hasPreviewEnabled(c.characterId)) {
      livePreviewChars.push(c);
    }
  }
  if (autoPromote) {
    for (const id of promotedIds) {
      if (livePreviewChars.length >= MAX_LIVE_PREVIEWS) break;
      const c = selectedChars.find((sc) => sc.characterId === id);
      if (c && hasPreviewEnabled(c.characterId) && !livePreviewChars.some((lc) => lc.characterId === id)) {
        livePreviewChars.push(c);
      }
    }
  }
  for (const c of selectedChars) {
    if (livePreviewChars.length >= MAX_LIVE_PREVIEWS) break;
    if (hasPreviewEnabled(c.characterId) && !livePreviewChars.some((lc) => lc.characterId === c.characterId)) {
      livePreviewChars.push(c);
    }
  }

  const compactTileChars = selectedChars.filter(
    (c) => !livePreviewChars.some((lc) => lc.characterId === c.characterId)
  );

  return (
    <div className="flex h-full flex-col gap-2 overflow-y-auto p-2.5 text-xs">
      <div className="flex shrink-0 items-center justify-between border border-eve-border bg-eve-panel px-2.5 py-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
          {selectedChars.length} Pilot{selectedChars.length === 1 ? '' : 's'} Monitored
        </span>
        <button
          type="button"
          onClick={async () => {
            const res = running
              ? await window.eveLens.hitDetector.stop()
              : await window.eveLens.hitDetector.start(getGamelogsDir());
            setRunning(res.running);
            localStorage.setItem('eveLens:hitDetectorRunning', String(res.running));
            window.dispatchEvent(new CustomEvent('nel:hit-detector-running', { detail: res.running }));
          }}
          className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[10px] font-semibold ${
            running
              ? 'border-rose-500/60 bg-rose-500/15 text-rose-300'
              : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
          }`}
        >
          {running ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
          {running ? 'Stop' : 'Start Detecting'}
        </button>
      </div>

      {selectedChars.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-4 text-center text-[11px] text-eve-muted">
          Add characters in Intel → Multibox Monitor to monitor them here.
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2">
          {livePreviewChars.length > 0 && (() => {
            const portraitCount = selectedChars.filter((c) => {
              const cfg = previewByChar[c.characterId];
              if (!cfg || cfg.mode !== 'custom' || cfg.h <= 0) return false;
              const aspect = (cfg.w / cfg.h) * (cfg.sourceAspect ?? 16 / 9);
              return aspect < 1.15;
            }).length;
            const mostlyPortrait =
              portraitCount > 0 && portraitCount >= Math.ceil(selectedChars.length / 2);
            const gridCls =
              livePreviewChars.length === 1
                ? 'grid-cols-1 grid-rows-1'
                : mostlyPortrait
                  ? livePreviewChars.length === 2
                    ? 'grid-cols-2 grid-rows-1'
                    : livePreviewChars.length === 3
                      ? 'grid-cols-3 grid-rows-1'
                      : 'grid-cols-2 grid-rows-2'
                  : livePreviewChars.length === 2
                    ? 'grid-cols-2 grid-rows-1'
                    : 'grid-cols-2 grid-rows-2';
            return (
              <div className={`grid min-h-0 flex-1 gap-1.5 ${gridCls}`}>
              {livePreviewChars.map((c) => {
                const hit = hitsByChar[c.characterName.toLowerCase()];
                const isFlashing = Boolean(hit && nowMs - hit.timestamp < 5000);
                return (
                  <div
                    key={c.characterId}
                    role="button"
                    tabIndex={0}
                    onClick={() => void window.eveLens.hitDetector.focusClient(c.characterName)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        void window.eveLens.hitDetector.focusClient(c.characterName);
                      }
                    }}
                    title={`Click to switch to EVE - ${c.characterName}`}
                    className={`flex min-h-0 cursor-pointer flex-col border p-1.5 text-left transition-all ${
                      isFlashing
                        ? 'animate-pulse border-rose-500 bg-rose-500/30 shadow-[0_0_12px_rgba(244,63,94,0.7)]'
                        : 'border-eve-border bg-eve-panel hover:border-eve-accent'
                    }`}
                  >
                    <div className="flex shrink-0 items-center gap-2">
                      <EveIcon
                        path={`characters/${c.characterId}/portrait?size=64`}
                        size={24}
                        alt={c.characterName}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold text-eve-text">
                          {c.characterName}
                        </div>
                        {systemByChar[c.characterId] && (
                          <div className="truncate text-[9px] text-eve-accent">
                            {systemByChar[c.characterId]}
                          </div>
                        )}
                        <div className="truncate text-[9px] text-rose-300">
                          {isFlashing && hit ? `-${hit.damage} (${hit.attacker})` : running ? 'Watching...' : 'Idle'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const next = previewMutedIds.includes(c.characterId)
                            ? previewMutedIds.filter((id) => id !== c.characterId)
                            : [...previewMutedIds, c.characterId];
                          setPreviewMutedIds(next);
                          localStorage.setItem('eveLens:hitDetectorOverlayPreviewMuted', JSON.stringify(next));
                        }}
                        title="Toggle this pilot's live preview ON/OFF"
                        className={`shrink-0 border px-1 py-0.5 text-[9px] font-semibold ${
                          !previewMutedIds.includes(c.characterId)
                            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                            : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                        }`}
                      >
                        {!previewMutedIds.includes(c.characterId) ? 'Prev: ON' : 'Prev: OFF'}
                      </button>
                    </div>
                    <ClientPreviewCanvas
                      characterName={c.characterName}
                      config={previewByChar[c.characterId] ?? DEFAULT_PREVIEW_CONFIG}
                      enabled={running && !previewMutedIds.includes(c.characterId)}
                      fillHeight
                    />
                  </div>
                );
              })}
            </div>
            );
          })()}

          {compactTileChars.length > 0 && (
            <div className="grid shrink-0 grid-cols-3 gap-1">
              {compactTileChars.map((c) => {
                const hit = hitsByChar[c.characterName.toLowerCase()];
                const isFlashing = Boolean(hit && nowMs - hit.timestamp < 5000);
                return (
                  <button
                    key={c.characterId}
                    type="button"
                    onClick={() => void window.eveLens.hitDetector.focusClient(c.characterName)}
                    title={`Click to switch to EVE - ${c.characterName}`}
                    className={`flex items-center gap-1.5 border px-1.5 py-1 text-left transition-all ${
                      isFlashing
                        ? 'animate-pulse border-rose-500 bg-rose-500/30 shadow-[0_0_10px_rgba(244,63,94,0.7)]'
                        : 'border-eve-border bg-eve-panel hover:border-eve-accent'
                    }`}
                  >
                    <EveIcon
                      path={`characters/${c.characterId}/portrait?size=64`}
                      size={18}
                      alt={c.characterName}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-semibold text-eve-text">
                        {c.characterName}
                      </div>
                      {isFlashing && hit ? (
                        <div className="truncate text-[8px] text-rose-300">-{hit.damage}</div>
                      ) : systemByChar[c.characterId] ? (
                        <div className="truncate text-[8px] text-eve-accent">
                          {systemByChar[c.characterId]}
                        </div>
                      ) : null}
                    </div>
                    {(previewByChar[c.characterId] ?? DEFAULT_PREVIEW_CONFIG).mode !== 'off' &&
                      previewMutedIds.includes(c.characterId) && (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => {
                            e.stopPropagation();
                            const next = previewMutedIds.filter((id) => id !== c.characterId);
                            setPreviewMutedIds(next);
                            localStorage.setItem('eveLens:hitDetectorOverlayPreviewMuted', JSON.stringify(next));
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.stopPropagation();
                              const next = previewMutedIds.filter((id) => id !== c.characterId);
                              setPreviewMutedIds(next);
                              localStorage.setItem('eveLens:hitDetectorOverlayPreviewMuted', JSON.stringify(next));
                            }
                          }}
                          title="Turn this pilot's live preview back ON"
                          className="shrink-0 border border-eve-border bg-eve-bg px-1 py-0.5 text-[8px] font-semibold text-eve-muted hover:border-emerald-500/60 hover:text-emerald-300"
                        >
                          Prev: OFF
                        </span>
                      )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
