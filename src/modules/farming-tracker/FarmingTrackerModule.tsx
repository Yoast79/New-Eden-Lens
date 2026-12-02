import { useEffect, useMemo, useState } from 'react';
import { Clock, Flame, FolderOpen, Pencil, Play, Square, Trash2, TrendingUp } from 'lucide-react';
import { ConfirmModal } from '@/core/components/ConfirmModal';

type FarmingMode = 'ratting' | 'missions' | 'abyssal' | 'incursions';

interface IncomePoint {
  elapsedSec: number;
  totalIsk: number;
}

interface FarmingSession {
  id: string;
  mode: FarmingMode;
  name: string;
  note: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  bountyIsk: number;
  lootIsk: number;
  filamentCostIsk: number;
  runsCount: number;
  highestHitDealt: number;
  highestHitReceived: number;
  shipsKilled: number;
  totalJumps?: number;
  history: IncomePoint[];
  topLootItems?: Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }>;
}

const STORAGE_KEY = 'eveLens:farmingSessions';
const PLEX_TYPE_ID = 44992;
const JITA_REGION_ID = 10000002;

function formatIsk(v: number): string {
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(1)} K`;
  return `${Math.round(v)}`;
}

function formatDuration(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function FarmingTrackerModule({ activeCharacterId }: { activeCharacterId: number | null }) {
  const [mode, setMode] = useState<FarmingMode>('ratting');
  const [sessions, setSessions] = useState<FarmingSession[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as FarmingSession[]) : [];
    } catch {
      return [];
    }
  });

  const [running, setRunning] = useState(false);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sessionName, setSessionName] = useState('');
  const [sessionNote, setSessionNote] = useState('');
  const [esiBountyIsk, setEsiBountyIsk] = useState(0);
  const [lootIsk, setLootIsk] = useState(0);
  const [filamentCostIsk, setFilamentCostIsk] = useState(0);
  const [filamentInput, setFilamentInput] = useState('');
  const [runsCount, setRunsCount] = useState(0);
  const [history, setHistory] = useState<IncomePoint[]>([]);

  const [highestHitDealt, setHighestHitDealt] = useState(0);
  const [highestHitReceived, setHighestHitReceived] = useState(0);
  const [shipsKilled, setShipsKilled] = useState(0);
  const [totalJumps, setTotalJumps] = useState(0);

  const [lootPaste, setLootPaste] = useState('');
  const [lootPreviewIsk, setLootPreviewIsk] = useState<number | null>(null);
  const [lootPreviewItems, setLootPreviewItems] = useState<
    Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }>
  >([]);
  const [lootItems, setLootItems] = useState<
    Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }>
  >([]);
  const [lootAppraising, setLootAppraising] = useState(false);

  const [plexPrice, setPlexPrice] = useState<number>(5_500_000);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingSession, setEditingSession] = useState<FarmingSession | null>(null);
  const [editExtraLoot, setEditExtraLoot] = useState('');
  const [viewingSession, setViewingSession] = useState<FarmingSession | null>(null);
  const [namePromptOpen, setNamePromptOpen] = useState(false);
  const [gamelogsFolder, setGamelogsFolder] = useState(() => {
    const root = localStorage.getItem('eveLens:eveLogsRoot');
    if (root) return `${root.replace(/[\\/]$/, '')}\\Gamelogs`;
    return localStorage.getItem('eveLens:gamelogsFolder') ?? 'Documents\\EVE\\logs\\Gamelogs';
  });

  useEffect(() => {
    const syncRoot = () => {
      const root = localStorage.getItem('eveLens:eveLogsRoot');
      if (root) setGamelogsFolder(`${root.replace(/[\\/]$/, '')}\\Gamelogs`);
    };
    window.addEventListener('nel:eve-logs-root', syncRoot);
    return () => window.removeEventListener('nel:eve-logs-root', syncRoot);
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    void window.eveLens.market
      .getQuotesForTypes(JITA_REGION_ID, [PLEX_TYPE_ID])
      .then((quotes) => {
        const q = quotes[PLEX_TYPE_ID];
        if (q?.sellMin && q.sellMin > 0) setPlexPrice(q.sellMin);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!running || !startedAt) return;
    const t = window.setInterval(() => {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(t);
  }, [running, startedAt]);

  // Auto-pull Gamelogs (bounties, combat stats) & track jumps while session is running
  useEffect(() => {
    if (!running || !startedAt || !activeCharacterId) return;
    let lastSysId: number | null = null;
    const pollLoc = async () => {
      try {
        const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
          `/characters/${activeCharacterId}/location`,
          { characterId: activeCharacterId }
        );
        if (loc?.solar_system_id) {
          if (lastSysId !== null && lastSysId !== loc.solar_system_id) {
            setTotalJumps((j) => j + 1);
          }
          lastSysId = loc.solar_system_id;
        }
      } catch {
        // ignore
      }
    };
    const pollGamelogs = async () => {
      try {
        const res = await window.eveLens.intelTracker.readGamelogStats(gamelogsFolder, startedAt);
        if (res.maxDealt > 0) setHighestHitDealt((p) => Math.max(p, res.maxDealt));
        if (res.maxTaken > 0) setHighestHitReceived((p) => Math.max(p, res.maxTaken));
        if (res.kills > 0) setShipsKilled(res.kills);
        if (res.bountyIsk > 0) {
          setEsiBountyIsk((prev) => {
            if (res.bountyIsk > prev) {
              const elapsed = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
              const newNet = res.bountyIsk + lootIsk - (mode === 'abyssal' ? filamentCostIsk : 0);
              setHistory((h) => [...h, { elapsedSec: elapsed, totalIsk: newNet }]);
            }
            return res.bountyIsk;
          });
        }
      } catch {
        // ignore
      }
    };
    void pollLoc();
    void pollGamelogs();
    const locTimer = window.setInterval(() => void pollLoc(), 10_000);
    const gamelogTimer = window.setInterval(() => void pollGamelogs(), 15_000);
    return () => {
      window.clearInterval(locTimer);
      window.clearInterval(gamelogTimer);
    };
  }, [running, startedAt, activeCharacterId, gamelogsFolder]);

  useEffect(() => {
    const onAddRun = () => setRunsCount((r) => r + 1);
    const onSubRun = () => setRunsCount((r) => Math.max(0, r - 1));
    const onStartSession = () => handleStart();
    const onSetMode = (e: Event) => {
      const m = (e as CustomEvent<'ratting' | 'missions' | 'abyssal' | 'incursions'>).detail;
      if (m) setMode(m);
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:farmingAddRunNonce') setRunsCount((r) => r + 1);
      if (e.key === 'eveLens:farmingSubRunNonce') setRunsCount((r) => Math.max(0, r - 1));
      if (e.key === 'eveLens:farmingStartNonce') handleStart();
      if (e.key === 'eveLens:farmingSetModeNonce') {
        const m = localStorage.getItem('eveLens:farmingSetMode') as
          | 'ratting'
          | 'missions'
          | 'abyssal'
          | 'incursions'
          | null;
        if (m) setMode(m);
      }
    };
    window.addEventListener('nel:farming-add-run', onAddRun);
    window.addEventListener('nel:farming-sub-run', onSubRun);
    window.addEventListener('nel:farming-start-session', onStartSession);
    window.addEventListener('nel:farming-set-mode', onSetMode);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('nel:farming-add-run', onAddRun);
      window.removeEventListener('nel:farming-sub-run', onSubRun);
      window.removeEventListener('nel:farming-start-session', onStartSession);
      window.removeEventListener('nel:farming-set-mode', onSetMode);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const netIsk = esiBountyIsk + lootIsk - (mode === 'abyssal' ? filamentCostIsk : 0);
  const iskPerHour = elapsedSec > 0 ? (netIsk / elapsedSec) * 3600 : 0;
  const plex500Cost = plexPrice * 500;
  const hoursTo500Plex = iskPerHour > 0 ? plex500Cost / iskPerHour : null;

  useEffect(() => {
    try {
      localStorage.setItem(
        'eveLens:farmingLive',
        JSON.stringify({
          running,
          mode,
          elapsedSec,
          bountyIsk: esiBountyIsk,
          netIsk,
          iskPerHour,
          runsCount,
          highestHitDealt,
          highestHitReceived,
          shipsKilled,
          totalJumps,
          history
        })
      );
      window.dispatchEvent(new Event('nel:farming-live'));
    } catch {
      // ignore
    }
  }, [running, mode, elapsedSec, esiBountyIsk, netIsk, iskPerHour, runsCount, highestHitDealt, highestHitReceived, shipsKilled, totalJumps, history]);

  const appraiseLoot = async (text: string) => {
    setLootPaste(text);
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setLootPreviewIsk(null);
      setLootPreviewItems([]);
      return;
    }
    setLootAppraising(true);
    try {
      const parsed: Array<{ name: string; qty: number }> = [];
      for (const line of lines) {
        const cols = line.split('\t');
        const name = cols[0].trim();
        const qtyRaw = cols[1]?.replace(/[,.\s]/g, '') ?? '1';
        const qty = Math.max(1, parseInt(qtyRaw, 10) || 1);
        if (name) parsed.push({ name, qty });
      }
      const uniqueNames = Array.from(new Set(parsed.map((p) => p.name)));
      const sdeMap = await window.eveLens.sde.lookupTypesByNames(uniqueNames);
      const typeIds = Object.values(sdeMap).map((t) => t.typeId);
      const quotes = typeIds.length > 0 ? await window.eveLens.market.getQuotesForTypes(JITA_REGION_ID, typeIds) : {};
      let total = 0;
      const itemMap = new Map<string, { typeId?: number; name: string; quantity: number; totalIsk: number }>();
      for (const p of parsed) {
        const t = sdeMap[p.name.toLowerCase()] ?? Object.values(sdeMap).find((x) => x.typeName.toLowerCase() === p.name.toLowerCase());
        const q = t ? quotes[t.typeId] : undefined;
        const unit = q?.buyMax || q?.sellMin || 0;
        const lineIsk = unit * p.qty;
        total += lineIsk;
        const key = (t?.typeName ?? p.name).toLowerCase();
        const existing = itemMap.get(key);
        if (existing) {
          existing.quantity += p.qty;
          existing.totalIsk += lineIsk;
        } else {
          itemMap.set(key, {
            typeId: t?.typeId,
            name: t?.typeName ?? p.name,
            quantity: p.qty,
            totalIsk: lineIsk
          });
        }
      }
      setLootPreviewIsk(total);
      setLootPreviewItems(Array.from(itemMap.values()));
    } finally {
      setLootAppraising(false);
    }
  };

  const handleStart = () => {
    const now = Date.now();
    setStartedAt(now);
    setElapsedSec(1);
    setEsiBountyIsk(0);
    setLootIsk(0);
    setLootItems([]);
    setLootPreviewItems([]);
    setFilamentCostIsk(0);
    setRunsCount(0);
    setHighestHitDealt(0);
    setHighestHitReceived(0);
    setShipsKilled(0);
    setTotalJumps(0);
    setHistory([{ elapsedSec: 0, totalIsk: 0 }]);
    setRunning(true);
  };

  const finalizeSave = (finalName: string, finalNote: string) => {
    if (!startedAt) return;
    const endedAt = Date.now();
    const dur = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
    const finalHistory = [...history, { elapsedSec: dur, totalIsk: netIsk }];
    const saved: FarmingSession = {
      id: `${startedAt}`,
      mode,
      name: finalName.trim() || `${mode.toUpperCase()} Session`,
      note: finalNote.trim(),
      startedAt,
      endedAt,
      durationSec: dur,
      bountyIsk: esiBountyIsk,
      lootIsk,
      filamentCostIsk: mode === 'abyssal' ? filamentCostIsk : 0,
      runsCount,
      highestHitDealt,
      highestHitReceived,
      shipsKilled,
      totalJumps,
      history: finalHistory,
      topLootItems: [...lootItems].sort((a, b) => b.totalIsk - a.totalIsk).slice(0, 5)
    };
    setSessions((prev) => [saved, ...prev]);
    setRunning(false);
    setStartedAt(null);
    setNamePromptOpen(false);
  };

  const handleStopAndSave = () => {
    if (!startedAt) return;
    if (!sessionName.trim()) {
      setNamePromptOpen(true);
      return;
    }
    finalizeSave(sessionName, sessionNote);
  };

  const addHistoryPoint = (newNet: number) => {
    setHistory((prev) => [...prev, { elapsedSec, totalIsk: newNet }]);
  };

  const filteredSessions = useMemo(
    () => sessions.filter((s) => s.mode === mode),
    [sessions, mode]
  );

  const chartPoints = useMemo(() => {
    if (history.length < 2) return '';
    const maxT = Math.max(...history.map((p) => p.elapsedSec), 1);
    const maxIsk = Math.max(...history.map((p) => p.totalIsk), 1);
    return history
      .map((p) => {
        const x = (p.elapsedSec / maxT) * 280 + 10;
        const y = 90 - (Math.max(0, p.totalIsk) / maxIsk) * 75;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [history]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3">
      {/* Mode Tabs */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-1.5">
          {(
            [
              ['ratting', 'Ratting'],
              ['missions', 'Missions'],
              ['abyssal', 'Abyssal Deadspace'],
              ['incursions', 'Incursions']
            ] as Array<[FarmingMode, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setMode(id)}
              className={`border px-3 py-1 text-xs font-semibold ${
                mode === id
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="num-mono inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text">
            <Clock className="h-3.5 w-3.5 text-eve-accent" />
            {formatDuration(elapsedSec)}
          </span>
          {!running ? (
            <button
              type="button"
              onClick={handleStart}
              className="inline-flex items-center gap-1.5 border border-emerald-500/60 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              <Play className="h-3.5 w-3.5" />
              Start Session
            </button>
          ) : (
            <button
              type="button"
              onClick={handleStopAndSave}
              className="inline-flex items-center gap-1.5 border border-eve-danger/60 bg-eve-danger/15 px-3 py-1 text-xs font-semibold text-eve-danger hover:bg-eve-danger/25"
            >
              <Square className="h-3.5 w-3.5" />
              Stop &amp; Save
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-6">
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Net Session ISK</div>
          <div className="num-mono mt-0.5 text-base font-bold text-eve-accent">{formatIsk(netIsk)}</div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Est. ISK / Hour</div>
          <div className="num-mono mt-0.5 text-base font-bold text-emerald-300">{formatIsk(iskPerHour)}/hr</div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Hours to 500 PLEX</div>
          <div className="num-mono mt-0.5 text-base font-bold text-amber-300">
            {hoursTo500Plex !== null ? `${hoursTo500Plex.toFixed(1)} hrs` : '-'}
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Bounties</div>
          <div className="num-mono mt-0.5 text-base font-bold text-emerald-300">{formatIsk(esiBountyIsk)}</div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Loot Box Total</div>
          <div className="num-mono mt-0.5 text-base font-bold text-sky-300">{formatIsk(lootIsk)}</div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] uppercase text-eve-muted">Runs / Sites</div>
              <div className="num-mono mt-0.5 text-base font-bold text-eve-text">{runsCount}</div>
            </div>
            {mode === 'ratting' && (
              <div className="flex flex-col gap-0.5">
                <button
                  type="button"
                  onClick={() => setRunsCount((r) => r + 1)}
                  title="Add completed anomaly / ratting site"
                  className="w-6 border border-eve-accent/60 bg-eve-accent-muted py-0.2 text-center text-[10px] font-bold text-eve-accent hover:bg-eve-accent/25"
                >
                  +
                </button>
                <button
                  type="button"
                  onClick={() => setRunsCount((r) => Math.max(0, r - 1))}
                  title="Remove 1 site"
                  className="w-6 border border-eve-danger/60 bg-eve-danger/15 py-0.2 text-center text-[10px] font-bold text-eve-danger hover:bg-eve-danger/25"
                >
                  -
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="photon-panel space-y-2.5 p-3 lg:col-span-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
            Session Details
          </div>
          <input
            type="text"
            value={sessionName}
            onChange={(e) => setSessionName(e.target.value)}
            placeholder="Session Name"
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
          <input
            type="text"
            value={sessionNote}
            onChange={(e) => setSessionNote(e.target.value)}
            placeholder={mode === 'abyssal' ? 'Notes (ship, tier, weather)...' : 'Notes (ship, system)...'}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />

          <div className="text-[10px] text-eve-muted">
            Gamelog Bounties: <strong className="num-mono text-emerald-300">{formatIsk(esiBountyIsk)}</strong> (read live from Gamelogs)
          </div>

          {mode === 'abyssal' && (
            <div className="flex gap-1.5">
              <input
                type="number"
                value={filamentInput}
                onChange={(e) => setFilamentInput(e.target.value)}
                placeholder="Filament Cost ISK"
                className="flex-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
              <button
                type="button"
                onClick={() => {
                  const v = Number(filamentInput);
                  if (!Number.isFinite(v) || v <= 0) return;
                  const nextFil = filamentCostIsk + v;
                  setFilamentCostIsk(nextFil);
                  setFilamentInput('');
                  addHistoryPoint(esiBountyIsk + lootIsk - nextFil);
                }}
                className="border border-eve-danger/50 bg-eve-danger/10 px-2.5 py-1 text-xs text-eve-danger"
              >
                Deduct
              </button>
            </div>
          )}

          <div className="space-y-1 border-t border-eve-border pt-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] text-eve-muted" title={gamelogsFolder}>
                Gamelogs: {gamelogsFolder}
              </span>
              <button
                type="button"
                onClick={async () => {
                  const chosen = await window.eveLens.intelTracker.selectLogDir();
                  if (chosen) {
                    setGamelogsFolder(chosen);
                    localStorage.setItem('eveLens:gamelogsFolder', chosen);
                  }
                }}
                className="inline-flex shrink-0 items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-text hover:border-eve-accent"
              >
                <FolderOpen className="h-3 w-3" />
                Set Log Folder
              </button>
            </div>
            <p className="text-[10px] text-eve-muted">
              EVE writes combat damage logs to your Gamelogs folder automatically.
            </p>
          </div>
        </div>

        {/* Loot Box */}
        <div className="photon-panel flex flex-col gap-2 p-3 lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
              Loot Box (Paste Cargo)
            </span>
            {lootAppraising && <span className="text-[10px] text-eve-muted">Appraising...</span>}
          </div>
          <textarea
            rows={4}
            value={lootPaste}
            onChange={(e) => void appraiseLoot(e.target.value)}
            placeholder="Paste cargo items here (Ctrl+C from EVE)..."
            className="w-full flex-1 border border-eve-border bg-eve-bg p-2 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
          <div className="flex items-center justify-between">
            <span className="num-mono text-xs text-eve-muted">
              Est. Value:{' '}
              <strong className="text-sky-300">
                {lootPreviewIsk !== null ? `${formatIsk(lootPreviewIsk)} ISK` : '-'}
              </strong>
            </span>
            <button
              type="button"
              disabled={!lootPreviewIsk}
              onClick={() => {
                if (!lootPreviewIsk) return;
                const nextLoot = lootIsk + lootPreviewIsk;
                setLootIsk(nextLoot);
                if (lootPreviewItems.length > 0) {
                  setLootItems((prev) => {
                    const map = new Map(prev.map((it) => [it.name.toLowerCase(), { ...it }]));
                    for (const it of lootPreviewItems) {
                      const k = it.name.toLowerCase();
                      const ex = map.get(k);
                      if (ex) {
                        ex.quantity += it.quantity;
                        ex.totalIsk += it.totalIsk;
                      } else {
                        map.set(k, { ...it });
                      }
                    }
                    return Array.from(map.values());
                  });
                }
                setRunsCount((r) => r + 1);
                setLootPaste('');
                setLootPreviewIsk(null);
                setLootPreviewItems([]);
                addHistoryPoint(esiBountyIsk + nextLoot - (mode === 'abyssal' ? filamentCostIsk : 0));
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent disabled:opacity-40"
            >
              Add to Totals
            </button>
          </div>
        </div>

        {/* Income Progression Graph & Fun Facts */}
        <div className="photon-panel flex flex-col gap-2 p-3 lg:col-span-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
            <TrendingUp className="h-3.5 w-3.5" />
            Income Progression
          </div>
          <div className="h-24 w-full border border-eve-border bg-eve-bg p-1">
            {chartPoints ? (
              <svg viewBox="0 0 300 100" className="h-full w-full">
                <polyline fill="none" stroke="#38bdf8" strokeWidth="2" points={chartPoints} />
              </svg>
            ) : (
              <div className="flex h-full items-center justify-center text-[11px] text-eve-muted">
                Add bounties or loot to plot progression
              </div>
            )}
          </div>
          <div className="flex items-center gap-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-amber-300">
            <Flame className="h-3.5 w-3.5" />
            Fun Facts (Session)
          </div>
          <div className="grid grid-cols-4 gap-1.5 text-center text-[11px]">
            <div className="border border-eve-border bg-eve-bg p-1.5">
              <div className="num-mono font-bold text-emerald-300">{highestHitDealt}</div>
              <div className="text-[9px] text-eve-muted">Max Hit Dealt</div>
            </div>
            <div className="border border-eve-border bg-eve-bg p-1.5">
              <div className="num-mono font-bold text-rose-300">{highestHitReceived}</div>
              <div className="text-[9px] text-eve-muted">Max Hit Taken</div>
            </div>
            <div className="border border-eve-border bg-eve-bg p-1.5">
              <div className="num-mono font-bold text-eve-accent">{shipsKilled}</div>
              <div className="text-[9px] text-eve-muted">Ships Killed</div>
            </div>
            <div className="border border-eve-border bg-eve-bg p-1.5">
              <div className="num-mono font-bold text-sky-300">{totalJumps}</div>
              <div className="text-[9px] text-eve-muted">Total Jumps</div>
            </div>
          </div>
        </div>
      </div>

      {/* Saved Sessions History */}
      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
          <span>Saved Sessions ({filteredSessions.length})</span>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
              <tr className="border-b border-eve-border">
                <th className="px-3 py-1.5">Session</th>
                <th className="px-3 py-1.5">Recorded</th>
                <th className="px-3 py-1.5">Duration</th>
                <th className="px-3 py-1.5 text-right">Net ISK</th>
                <th className="px-3 py-1.5 text-right">ISK / Hr</th>
                <th className="px-3 py-1.5">Note</th>
                <th className="w-16 px-3 py-1.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-eve-border/50">
              {filteredSessions.map((s) => {
                const net = s.bountyIsk + s.lootIsk - s.filamentCostIsk;
                const hr = s.durationSec > 0 ? (net / s.durationSec) * 3600 : 0;
                return (
                  <tr
                    key={s.id}
                    onClick={() => setViewingSession(s)}
                    className="cursor-pointer hover:bg-eve-elevated/60"
                  >
                    <td className="px-3 py-1.5 font-medium text-eve-text">{s.name}</td>
                    <td className="num-mono px-3 py-1.5 text-[11px] text-eve-muted">
                      {new Date(s.startedAt).toLocaleString()}
                    </td>
                    <td className="num-mono px-3 py-1.5 text-eve-muted">{formatDuration(s.durationSec)}</td>
                    <td className="num-mono px-3 py-1.5 text-right text-eve-accent">{formatIsk(net)}</td>
                    <td className="num-mono px-3 py-1.5 text-right text-emerald-300">{formatIsk(hr)}/hr</td>
                    <td className="px-3 py-1.5 text-eve-muted">{s.note || '-'}</td>
                    <td className="px-3 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSession({ ...s });
                            setEditExtraLoot('');
                          }}
                          title="Edit session"
                          className="text-eve-muted hover:text-eve-accent"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(s.id)}
                          title="Delete session"
                          className="text-eve-muted hover:text-eve-danger"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={confirmDeleteId !== null}
        title="Delete Saved Session"
        message="Are you sure you want to delete this saved farming session?"
        confirmLabel="Delete"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={() => {
          if (confirmDeleteId) {
            setSessions((prev) => prev.filter((x) => x.id !== confirmDeleteId));
          }
          setConfirmDeleteId(null);
        }}
      />

      {editingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
              Edit Saved Session
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Session Name</span>
              <input
                type="text"
                value={editingSession.name}
                onChange={(e) => setEditingSession({ ...editingSession, name: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Note</span>
              <input
                type="text"
                value={editingSession.note}
                onChange={(e) => setEditingSession({ ...editingSession, note: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Add Extra Loot (ISK)</span>
              <input
                type="number"
                value={editExtraLoot}
                onChange={(e) => setEditExtraLoot(e.target.value)}
                placeholder="0"
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const extra = Math.max(0, Number(editExtraLoot) || 0);
                  const updated: FarmingSession = {
                    ...editingSession,
                    lootIsk: editingSession.lootIsk + extra
                  };
                  setSessions((prev) => prev.map((x) => (x.id === updated.id ? updated : x)));
                  setEditingSession(null);
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save Changes
              </button>
            </div>
          </div>
        </div>
      )}

      {namePromptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
              Name Your Farming Session
            </div>
            <input
              type="text"
              autoFocus
              value={sessionName}
              onChange={(e) => setSessionName(e.target.value)}
              placeholder="Session Name"
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <input
              type="text"
              value={sessionNote}
              onChange={(e) => setSessionNote(e.target.value)}
              placeholder="Optional note..."
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setNamePromptOpen(false)}
                className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => finalizeSave(sessionName, sessionNote)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save Session
              </button>
            </div>
          </div>
        </div>
      )}

      {viewingSession && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
          <div className="photon-panel w-full max-w-lg space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-sm font-bold text-eve-accent">{viewingSession.name}</span>
              <span className="num-mono text-[11px] text-eve-muted">
                {new Date(viewingSession.startedAt).toLocaleString()}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-text">{formatDuration(viewingSession.durationSec)}</div>
                <div className="text-[10px] text-eve-muted">Duration</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-accent">
                  {formatIsk(viewingSession.bountyIsk + viewingSession.lootIsk - viewingSession.filamentCostIsk)}
                </div>
                <div className="text-[10px] text-eve-muted">Net ISK</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">
                  {formatIsk(
                    viewingSession.durationSec > 0
                      ? ((viewingSession.bountyIsk + viewingSession.lootIsk - viewingSession.filamentCostIsk) /
                          viewingSession.durationSec) *
                          3600
                      : 0
                  )}
                  /hr
                </div>
                <div className="text-[10px] text-eve-muted">ISK / Hour</div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">{formatIsk(viewingSession.bountyIsk)}</div>
                <div className="text-[10px] text-eve-muted">Bounties ISK</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-sky-300">{formatIsk(viewingSession.lootIsk)}</div>
                <div className="text-[10px] text-eve-muted">Loot ISK</div>
              </div>
            </div>
            {viewingSession.topLootItems && viewingSession.topLootItems.length > 0 && (
              <div className="border border-eve-border bg-eve-bg p-2 text-xs">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                  Top 5 Loot Items
                </div>
                <div className="space-y-1">
                  {viewingSession.topLootItems.map((it, idx) => (
                    <div key={`${it.name}-${idx}`} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-eve-text">
                        {idx + 1}. {it.name} <span className="text-eve-muted">x{it.quantity}</span>
                      </span>
                      <span className="num-mono shrink-0 text-sky-300">{formatIsk(it.totalIsk)} ISK</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">{viewingSession.highestHitDealt}</div>
                <div className="text-[10px] text-eve-muted">Max Hit Dealt</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-rose-300">{viewingSession.highestHitReceived}</div>
                <div className="text-[10px] text-eve-muted">Max Hit Taken</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-accent">{viewingSession.shipsKilled}</div>
                <div className="text-[10px] text-eve-muted">Ships Killed</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-sky-300">{viewingSession.totalJumps ?? 0}</div>
                <div className="text-[10px] text-eve-muted">Total Jumps</div>
              </div>
            </div>
            {viewingSession.history && viewingSession.history.length >= 2 && (
              <div className="h-24 w-full border border-eve-border bg-eve-bg p-1">
                <svg viewBox="0 0 300 100" className="h-full w-full">
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2"
                    points={(() => {
                      const maxT = Math.max(...viewingSession.history.map((p) => p.elapsedSec), 1);
                      const maxIsk = Math.max(...viewingSession.history.map((p) => p.totalIsk), 1);
                      return viewingSession.history
                        .map((p) => {
                          const x = (p.elapsedSec / maxT) * 280 + 10;
                          const y = 90 - (Math.max(0, p.totalIsk) / maxIsk) * 75;
                          return `${x.toFixed(1)},${y.toFixed(1)}`;
                        })
                        .join(' ');
                    })()}
                  />
                </svg>
              </div>
            )}
            {viewingSession.note && (
              <div className="border border-eve-border bg-eve-bg p-2 text-xs text-eve-muted">
                Note: <span className="text-eve-text">{viewingSession.note}</span>
              </div>
            )}
            <div className="flex justify-end border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setViewingSession(null)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
