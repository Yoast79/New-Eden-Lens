import { useCallback, useEffect, useMemo, useState } from 'react';
import { getGamelogsDir, setGlobalEveLogsFolder, subscribeEveLogsRoot } from '@/core/utils/eveLogs';
import {
  Check,
  Coins,
  Copy,
  Factory,
  Gauge,
  Pause,
  Pencil,
  Pickaxe,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  Users
} from 'lucide-react';
import { TRADE_HUBS } from '@shared/constants/eve';
import type { ModuleProps } from '@shared/types/module';
import type { MiningLedgerSummaryDto } from '@shared/types/modules-data';
import { formatIsk } from '@/core/utils/format';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { MultiboxGridBar } from '@/core/components/MultiboxGridBar';
import { useAccounts } from '@/core/contexts/AccountContext';

type MiningTab = 'ledger' | 'rates' | 'fleet';

interface HullPreset {
  id: string;
  name: string;
  role: string;
  baseM3PerMin: number; // baseline fitted m³/min unboosted
  oreHoldM3: number;
}

const HULL_PRESETS: HullPreset[] = [
  { id: 'venture', name: 'Venture', role: 'Mining Frigate', baseM3PerMin: 320, oreHoldM3: 5000 },
  { id: 'venture_ci', name: 'Venture Consortium Issue', role: 'Faction Mining Frigate', baseM3PerMin: 380, oreHoldM3: 6000 },
  { id: 'endurance', name: 'Endurance', role: 'Expedition Frigate', baseM3PerMin: 420, oreHoldM3: 15000 },
  { id: 'prospect', name: 'Prospect', role: 'Expedition Frigate', baseM3PerMin: 410, oreHoldM3: 10000 },
  { id: 'pioneer', name: 'Pioneer', role: 'Mining Destroyer', baseM3PerMin: 560, oreHoldM3: 10000 },
  { id: 'pioneer_ci', name: 'Pioneer Consortium Issue', role: 'Faction Mining Destroyer', baseM3PerMin: 640, oreHoldM3: 12000 },
  { id: 'outrider', name: 'Outrider', role: 'Command Mining Destroyer', baseM3PerMin: 720, oreHoldM3: 16000 },
  { id: 'perseverance', name: 'Perseverance', role: 'Faction Mining Destroyer', baseM3PerMin: 820, oreHoldM3: 28000 },
  { id: 'procurer', name: 'Procurer', role: 'Tank Barge', baseM3PerMin: 980, oreHoldM3: 15000 },
  { id: 'retriever', name: 'Retriever', role: 'Ore Hold Barge', baseM3PerMin: 1080, oreHoldM3: 27500 },
  { id: 'covetor', name: 'Covetor', role: 'Max Yield Barge', baseM3PerMin: 1320, oreHoldM3: 9000 },
  { id: 'skiff', name: 'Skiff', role: 'Tank Exhumer', baseM3PerMin: 1380, oreHoldM3: 18500 },
  { id: 'mackinaw', name: 'Mackinaw', role: 'Ore Hold Exhumer', baseM3PerMin: 1540, oreHoldM3: 35000 },
  { id: 'hulk', name: 'Hulk', role: 'Max Yield Exhumer', baseM3PerMin: 1920, oreHoldM3: 11500 },
  { id: 'porpoise', name: 'Porpoise', role: 'Industrial Command', baseM3PerMin: 900, oreHoldM3: 62500 },
  { id: 'orca', name: 'Orca', role: 'Industrial Command', baseM3PerMin: 1450, oreHoldM3: 187500 },
  { id: 'rorqual', name: 'Rorqual', role: 'Capital Industrial', baseM3PerMin: 5200, oreHoldM3: 300000 },
  { id: 'odysseus', name: 'Odysseus', role: 'Command / Exploration', baseM3PerMin: 1100, oreHoldM3: 45000 }
];

const YIELD_PRESETS = [
  { label: '50.0% (NPC Station)', pct: 50 },
  { label: '54.0% (Highsec Athanor)', pct: 54 },
  { label: '72.4% (Highsec Tatara T2)', pct: 72.4 },
  { label: '78.5% (Null/WH Athanor T2)', pct: 78.5 },
  { label: '89.3% (Null/WH Tatara Max)', pct: 89.3 }
];

const BOOST_PRESETS = [
  { label: 'Unboosted (0%)', pct: 0 },
  { label: 'Porpoise T1/T2 (+25%)', pct: 25 },
  { label: 'Orca Max Links (+38%)', pct: 38 },
  { label: 'Rorqual Industrial Core (+47%)', pct: 47 }
];

const IMPLANT_PRESETS = [
  { label: 'None (0%)', pct: 0 },
  { label: "Highwall MX-1001 (+1%)", pct: 1 },
  { label: "Highwall MX-1003 (+3%)", pct: 3 },
  { label: "Highwall MX-1005 (+5%)", pct: 5 },
  { label: "Michi's Excavation (+5%)", pct: 5 }
];

interface FleetMemberSplit {
  id: string;
  name: string;
  role: string;
  shipName?: string;
  weight: number;
}

interface PayoutSessionMember {
  id: string;
  name: string;
  role: string;
  shipName: string;
  weight: number;
  payoutIsk: number;
  paid: boolean;
}

interface PayoutSession {
  id: string;
  name: string;
  description: string;
  createdAt: number;
  poolIsk: number;
  corpTaxPct: number;
  members: PayoutSessionMember[];
}

export function MiningTrackerModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [miningTab, setMiningTab] = useState<'solo' | 'multibox' | 'saved'>(() => {
    try {
      const s = localStorage.getItem('eveLens:miningTab');
      if (s === 'solo' || s === 'multibox' || s === 'saved') return s;
    } catch {
      // ignore
    }
    return 'solo';
  });
  useEffect(() => {
    try {
      localStorage.setItem('eveLens:miningTab', miningTab);
    } catch {
      // ignore
    }
  }, [miningTab]);
  const savedSettings = (() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningSettings') || '{}');
    } catch {
      return {};
    }
  })();

  const [activeTab, setActiveTab] = useState<MiningTab>(savedSettings.activeTab ?? 'ledger');
  const [hubRegionId, setHubRegionId] = useState<number>(savedSettings.hubRegionId ?? TRADE_HUBS[0].regionId);
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7d' | '30d'>(savedSettings.dateFilter ?? '30d');
  const [yieldPct, setYieldPct] = useState<number>(savedSettings.yieldPct ?? 72.4);

  const [ledger, setLedger] = useState<MiningLedgerSummaryDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Rates / Barge Calculator & Live Session Timer
  const [selectedHullId, setSelectedHullId] = useState<string>(savedSettings.selectedHullId ?? 'hulk');
  const [customM3PerMin, setCustomM3PerMin] = useState<number>(savedSettings.customM3PerMin ?? 1920);
  const [boostPct, setBoostPct] = useState<number>(savedSettings.boostPct ?? 38);
  const [implantPct, setImplantPct] = useState<number>(savedSettings.implantPct ?? 0);
  const [selectedOreTypeId, setSelectedOreTypeId] = useState<number>(savedSettings.selectedOreTypeId ?? 0);
  const [sessionRunning, setSessionRunning] = useState(false);
  const [sessionSeconds, setSessionSeconds] = useState(0);
  const [sessionM3Override, setSessionM3Override] = useState<number>(0);

  // Fleet Payout Splits
  const [corpTaxPct, setCorpTaxPct] = useState<number>(savedSettings.corpTaxPct ?? 5);
  const [customPoolIsk, setCustomPoolIsk] = useState<string>(savedSettings.customPoolIsk ?? '');
  const [newMemberShip, setNewMemberShip] = useState<string>('Hulk');
  const [fleetImportError, setFleetImportError] = useState<string | null>(null);
  const [editingFleetMember, setEditingFleetMember] = useState<FleetMemberSplit | null>(null);
  const [payoutSessions, setPayoutSessions] = useState<PayoutSession[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningPayoutSessions') || '[]');
    } catch {
      return [];
    }
  });
  const [editingPayoutSession, setEditingPayoutSession] = useState<PayoutSession | null>(null);
  const [copiedPayoutId, setCopiedPayoutId] = useState<string | null>(null);
  const [shipWeights, setShipWeights] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningShipWeights') || '{}');
    } catch {
      return {};
    }
  });
  const [shipWeightsOpen, setShipWeightsOpen] = useState(false);
  const [confirmDeleteTarget, setConfirmDeleteTarget] = useState<{
    kind: 'mining' | 'payout';
    id: string;
    name: string;
  } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      localStorage.setItem(
        'eveLens:miningSettings',
        JSON.stringify({
          activeTab,
          hubRegionId,
          dateFilter,
          yieldPct,
          selectedHullId,
          customM3PerMin,
          boostPct,
          selectedOreTypeId,
          corpTaxPct,
          customPoolIsk
        })
      );
    }, 350);
    return () => window.clearTimeout(t);
  }, [activeTab, hubRegionId, dateFilter, yieldPct, selectedHullId, customM3PerMin, boostPct, selectedOreTypeId, corpTaxPct, customPoolIsk]);
  const [fleetMembers, setFleetMembers] = useState<FleetMemberSplit[]>([]);
  const [newMemberName, setNewMemberName] = useState('');
  const [newMemberRole, setNewMemberRole] = useState('Miner');
  const [newMemberWeight, setNewMemberWeight] = useState(1.0);
  const [copiedSplit, setCopiedSplit] = useState(false);

  const sync = useCallback(async () => {
    if (!activeCharacterId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await window.eveLens.mining.syncLedger(activeCharacterId, hubRegionId);
      setLedger(res);
      if (res.entries.length > 0 && selectedOreTypeId === 0) {
        setSelectedOreTypeId(res.entries[0].typeId);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync mining ledger');
    } finally {
      setLoading(false);
    }
  }, [activeCharacterId, hubRegionId, selectedOreTypeId]);

  useEffect(() => {
    if (activeCharacterId) void sync();
  }, [activeCharacterId, hubRegionId]);

  useEffect(() => {
    if (!sessionRunning) return;
    const t = window.setInterval(() => setSessionSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [sessionRunning]);

  const filteredEntries = useMemo(() => {
    const all = ledger?.entries ?? [];
    if (dateFilter === 'all') return all;
    const now = Date.now();
    const days = dateFilter === 'today' ? 1 : dateFilter === '7d' ? 7 : 30;
    const cutoff = now - days * 86400 * 1000;
    return all.filter((e) => Date.parse(e.date) >= cutoff);
  }, [ledger, dateFilter]);

  const totals = useMemo(() => {
    let volumeM3 = 0;
    let rawIsk = 0;
    let compressedIsk = 0;
    let reprocessedIsk = 0;
    const yieldFactor = yieldPct / 100;
    for (const e of filteredEntries) {
      volumeM3 += e.volumeM3;
      rawIsk += e.rawTotalIsk;
      compressedIsk += e.compressedTotalIsk;
      reprocessedIsk += e.reprocessedBaseTotalIsk * yieldFactor;
    }
    return {
      volumeM3,
      rawIsk,
      compressedIsk,
      reprocessedIsk,
      bestIsk: Math.max(compressedIsk, reprocessedIsk),
      recommend: reprocessedIsk > compressedIsk ? 'Reprocess' : 'Compress'
    };
  }, [filteredEntries, yieldPct]);

  // Unique ore types from ledger for the ISK/hr calculator
  const uniqueOres = useMemo(() => {
    const map = new Map<
      number,
      {
        typeId: number;
        typeName: string;
        unitVol: number;
        compressedUnitPrice: number;
        reprocessedUnitValue: number;
      }
    >();
    for (const e of ledger?.entries ?? []) {
      if (!map.has(e.typeId)) {
        map.set(e.typeId, {
          typeId: e.typeId,
          typeName: e.typeName,
          unitVol: e.quantity > 0 ? e.volumeM3 / e.quantity : 1,
          compressedUnitPrice: e.compressedUnitPrice > 0 ? e.compressedUnitPrice : e.rawUnitPrice,
          reprocessedUnitValue: e.reprocessedUnitValue
        });
      }
    }
    return Array.from(map.values());
  }, [ledger]);

  const activeOre = uniqueOres.find((o) => o.typeId === selectedOreTypeId) ?? uniqueOres[0] ?? null;
  const activeHull = HULL_PRESETS.find((h) => h.id === selectedHullId) ?? HULL_PRESETS[6];
  const effectiveM3PerHour = customM3PerMin * 60 * (1 + boostPct / 100);
  const unitsPerHour = activeOre && activeOre.unitVol > 0 ? effectiveM3PerHour / activeOre.unitVol : 0;
  const compressedIskPerHour = activeOre ? unitsPerHour * activeOre.compressedUnitPrice : 0;
  const reprocessedIskPerHour = activeOre
    ? unitsPerHour * activeOre.reprocessedUnitValue * (yieldPct / 100)
    : 0;

  const sessionHours = sessionSeconds > 0 ? sessionSeconds / 3600 : 0;
  const liveSessionM3 =
    sessionM3Override > 0 ? sessionM3Override : (effectiveM3PerHour / 3600) * sessionSeconds;

  const [liveMining, setLiveMining] = useState<{
    running: boolean;
    logDir: string;
    startedAt: number | null;
    regionId: number;
    totalUnits: number;
    totalVolumeM3: number;
    totalRawIsk: number;
    totalCompressedIsk: number;
    ores: Array<{
      typeId: number | null;
      typeName: string;
      quantity: number;
      volumeM3: number;
      rawValueIsk: number;
      compressedValueIsk: number;
      lastUpdatedAt: number;
    }>;
  } | null>(null);
  const [liveSessionName, setLiveSessionName] = useState('');
  const [liveSessionDesc, setLiveSessionDesc] = useState('');
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [gamelogsDirDisplay, setGamelogsDirDisplay] = useState(() => getGamelogsDir());

  useEffect(() => {
    return subscribeEveLogsRoot(() => setGamelogsDirDisplay(getGamelogsDir()));
  }, []);
  const [miningSessions, setMiningSessions] = useState<
    Array<{
      id: string;
      name: string;
      description: string;
      shipName?: string;
      hubName?: string;
      startedAt: number;
      endedAt: number;
      durationSec: number;
      totalUnits: number;
      totalVolumeM3: number;
      totalRawIsk?: number;
      totalCompressedIsk?: number;
      oresSummary: string;
      ores?: Array<{
        typeName: string;
        quantity: number;
        volumeM3: number;
        rawValueIsk: number;
        compressedValueIsk: number;
      }>;
      multiboxPilots?: Array<{
        characterId: number;
        characterName: string;
        shipName: string;
        durationSec: number;
        totalVolumeM3: number;
        totalUnits: number;
        rawIsk: number;
        compressedIsk: number;
        ores: Array<{ typeName: string; quantity: number; volumeM3: number }>;
      }>;
    }>
  >(() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningSessions') || '[]');
    } catch {
      return [];
    }
  });
  const [selectedSession, setSelectedSession] = useState<(typeof miningSessions)[number] | null>(null);
  const [stopPromptOpen, setStopPromptOpen] = useState(false);
  const [pendingStopState, setPendingStopState] = useState<typeof liveMining | null>(null);
  const [editingSession, setEditingSession] = useState<{ id: string; name: string; description: string } | null>(null);

  useEffect(() => {
    void window.eveLens.mining.getLiveStatus().then(setLiveMining);
    const unsub = window.eveLens.mining.onLiveUpdate(setLiveMining);
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:miningSessions') {
        try {
          setMiningSessions(JSON.parse(e.newValue || '[]'));
        } catch {
          // ignore
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => {
      unsub();
      window.removeEventListener('storage', onStorage);
    };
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
      setLiveElapsedSec(0);
      return;
    }
    const tick = () => setLiveElapsedSec(Math.max(0, Math.floor((Date.now() - liveMining.startedAt!) / 1000)));
    tick();
    const t = window.setInterval(tick, 1000);
    return () => window.clearInterval(t);
  }, [liveMining?.running, liveMining?.startedAt]);

  const handleStartLiveSession = async () => {
    await window.eveLens.mining.clearLive();
    const dir = getGamelogsDir();
    const st = await window.eveLens.mining.startLogWatcher(dir, hubRegionId);
    setLiveMining(st);
    setLiveElapsedSec(0);
  };

  const finalizeMiningSave = (finalName: string, finalDesc: string, st: NonNullable<typeof liveMining>) => {
    const endedAt = Date.now();
    const startedAt = st.startedAt ?? endedAt;
    const durationSec = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
    const hubName = TRADE_HUBS.find((h) => h.regionId === hubRegionId)?.shortName ?? 'Jita';
    let multiboxPilots: (typeof miningSessions)[number]['multiboxPilots'] | undefined;
    try {
      const mbRaw = localStorage.getItem('eveLens:miningMultibox');
      const mb = mbRaw ? (JSON.parse(mbRaw) as { enabled?: boolean; slots?: Array<number | null> }) : null;
      if ((mb?.enabled || miningTab === 'multibox') && Array.isArray(mb?.slots)) {
        const ids = mb.slots.filter((id): id is number => typeof id === 'number');
        if (ids.length > 0) {
          const hulls = JSON.parse(localStorage.getItem('eveLens:miningPilotHulls') || '{}') as Record<string, string>;
          const byChar = (st as { byCharacter?: Record<string, { totalUnits: number; totalVolumeM3: number; totalRawIsk: number; totalCompressedIsk: number; ores: Array<{ typeName: string; quantity: number; volumeM3: number }> }> }).byCharacter;
          multiboxPilots = ids.map((id) => {
            const ch = characters.find((c) => c.characterId === id);
            const cName = ch?.characterName ?? `Pilot #${id}`;
            const cs = byChar?.[cName];
            return {
              characterId: id,
              characterName: cName,
              shipName: hulls[`char:${id}`] ?? activeHull.name,
              durationSec,
              totalVolumeM3: cs?.totalVolumeM3 ?? 0,
              totalUnits: cs?.totalUnits ?? 0,
              rawIsk: cs?.totalRawIsk ?? 0,
              compressedIsk: cs?.totalCompressedIsk ?? 0,
              ores: (cs?.ores ?? []).map((o) => ({ typeName: o.typeName, quantity: o.quantity, volumeM3: o.volumeM3 }))
            };
          });
        }
      }
    } catch {
      // ignore
    }

    const entry = {
      id: `${endedAt}-${Math.random().toString(36).slice(2, 7)}`,
      name: finalName.trim() || 'Mining Session',
      description: finalDesc.trim(),
      shipName: activeHull.name,
      hubName,
      startedAt,
      endedAt,
      durationSec,
      totalUnits: st.totalUnits,
      totalVolumeM3: st.totalVolumeM3,
      totalRawIsk: st.totalRawIsk,
      totalCompressedIsk: st.totalCompressedIsk,
      oresSummary: st.ores.map((o: { typeName: string; volumeM3: number }) => `${o.typeName}: ${o.volumeM3.toLocaleString()} m³`).join(', '),
      ores: st.ores,
      multiboxPilots
    };
    const next = [entry, ...miningSessions].slice(0, 50);
    setMiningSessions(next);
    localStorage.setItem('eveLens:miningSessions', JSON.stringify(next));
    setLiveSessionName('');
    setLiveSessionDesc('');
    setStopPromptOpen(false);
    setPendingStopState(null);
  };

  const handleStopLiveSession = async () => {
    const st = await window.eveLens.mining.stopLogWatcher();
    setLiveMining(st);
    setPendingStopState(st);
    setStopPromptOpen(true);
  };
  const liveSessionM3PerHour = sessionHours > 0 ? liveSessionM3 / sessionHours : effectiveM3PerHour;
  const liveSessionIskPerHour =
    activeOre && activeOre.unitVol > 0
      ? (liveSessionM3PerHour / activeOre.unitVol) *
        Math.max(activeOre.compressedUnitPrice, activeOre.reprocessedUnitValue * (yieldPct / 100))
      : 0;

  // Fleet Payout Math
  const grossPoolIsk = Number(customPoolIsk) || 0;
  const netPoolIsk = grossPoolIsk * (1 - Math.max(0, Math.min(100, corpTaxPct)) / 100);
  const totalWeight = fleetMembers.reduce((sum, m) => sum + Math.max(0, m.weight), 0);

  const handleCopySplit = () => {
    const lines = [
      `Mining Fleet Payout - Net Pool: ${formatIsk(netPoolIsk)} (Corp Tax: ${corpTaxPct}%)`,
      ...fleetMembers.map((m) => {
        const share = totalWeight > 0 ? (netPoolIsk * m.weight) / totalWeight : 0;
        return `- ${m.name} (${m.role}, ${m.weight}x): ${formatIsk(share)}`;
      })
    ];
    void navigator.clipboard.writeText(lines.join('\n'));
    setCopiedSplit(true);
    setTimeout(() => setCopiedSplit(false), 1800);
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      {/* Header Bar */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Pickaxe className="h-4 w-4 text-eve-accent" />
            Mining Tracker
          </div>
          <div className="flex items-center gap-1">
            {[
              { id: 'ledger', label: 'Ledger & Reprocessing' },
              { id: 'rates', label: 'Mining Tracker' },
              { id: 'fleet', label: 'Fleet Payout Splits' }
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as MiningTab)}
                className={`border px-2.5 py-1 text-xs font-semibold ${
                  activeTab === t.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={hubRegionId}
            onChange={(e) => setHubRegionId(Number(e.target.value))}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            {TRADE_HUBS.map((h) => (
              <option key={h.regionId} value={h.regionId}>
                Hub: {h.shortName}
              </option>
            ))}
          </select>

          <select
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value as typeof dateFilter)}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
            <option value="all">All Ledger</option>
          </select>

          <button
            type="button"
            disabled={loading || !activeCharacterId}
            onClick={() => void sync()}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Mining
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="border border-eve-danger/60 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {errorMsg}
        </div>
      )}

      {/* KPI Cards */}
      {activeTab === 'ledger' && (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="photon-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-eve-muted">Mined Volume</div>
          <div className="num-mono mt-1 text-lg font-bold text-eve-accent">
            {totals.volumeM3.toLocaleString(undefined, { maximumFractionDigits: 1 })} m³
          </div>
        </div>
        <div className="photon-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-eve-muted">Compressed Ore Value</div>
          <div className="num-mono mt-1 text-lg font-bold text-eve-text">
            {formatIsk(totals.compressedIsk)}
          </div>
        </div>
        <div className="photon-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-eve-muted">
            Reprocessed ({yieldPct.toFixed(1)}% Yield)
          </div>
          <div className="num-mono mt-1 text-lg font-bold text-eve-warning">
            {formatIsk(totals.reprocessedIsk)}
          </div>
        </div>
        <div className="photon-panel p-3">
          <div className="text-[10px] uppercase tracking-wider text-eve-muted">Best Strategy</div>
          <div className="mt-1 text-lg font-bold text-eve-success">
            {totals.recommend} (+{formatIsk(Math.abs(totals.reprocessedIsk - totals.compressedIsk))})
          </div>
        </div>
      </div>
      )}

      {/* Tab Content */}
      {activeTab === 'ledger' && (
        <>
        <div className="photon-panel flex min-h-0 flex-1 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-3 py-2 text-xs">
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider">
              <Factory className="h-3.5 w-3.5 text-eve-accent" />
              Mining Ledger &amp; Reprocessing Comparison ({filteredEntries.length} entries)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] uppercase text-eve-muted">Reprocessing Yield:</span>
              <select
                value={
                  YIELD_PRESETS.some((p) => p.pct === yieldPct) ? String(yieldPct) : 'custom'
                }
                onChange={(e) => {
                  if (e.target.value !== 'custom') setYieldPct(Number(e.target.value));
                }}
                className="border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
              >
                {YIELD_PRESETS.map((p) => (
                  <option key={p.label} value={p.pct}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">Custom ({yieldPct.toFixed(1)}%)</option>
              </select>
              <input
                type="number"
                min={30}
                max={95}
                step={0.1}
                value={yieldPct}
                onChange={(e) => setYieldPct(Math.max(30, Math.min(95, Number(e.target.value) || 50)))}
                className="num-mono w-16 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-center text-xs"
              />
            </div>
          </div>

          <div className="flex-1 overflow-auto">
            {!activeCharacterId ? (
              <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
                Select a character in the top bar to sync their EVE mining ledger.
              </div>
            ) : filteredEntries.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
                No mining ledger entries found for this period. Click Sync Ledger to fetch from ESI.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                  <tr className="border-b border-eve-border">
                    <th className="px-3 py-2">Date</th>
                    <th className="px-3 py-2">System</th>
                    <th className="px-3 py-2">Ore / Ice</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Volume</th>
                    <th className="px-3 py-2 text-right">Compressed ISK</th>
                    <th className="px-3 py-2 text-right">Reprocessed ISK</th>
                    <th className="px-3 py-2 text-right">Better Option</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border/40">
                  {filteredEntries.map((e, idx) => {
                    const reproc = e.reprocessedBaseTotalIsk * (yieldPct / 100);
                    const compBetter = e.compressedTotalIsk >= reproc;
                    return (
                      <tr key={`${e.date}-${e.solarSystemId}-${e.typeId}-${idx}`} className="hover:bg-eve-elevated/40">
                        <td className="num-mono px-3 py-2 text-eve-muted">{e.date}</td>
                        <td className="px-3 py-2 text-eve-text">{e.solarSystemName}</td>
                        <td className="px-3 py-2 font-semibold text-eve-text">{e.typeName}</td>
                        <td className="num-mono px-3 py-2 text-right">{e.quantity.toLocaleString()}</td>
                        <td className="num-mono px-3 py-2 text-right text-eve-muted">
                          {e.volumeM3.toLocaleString(undefined, { maximumFractionDigits: 1 })} m³
                        </td>
                        <td className="num-mono px-3 py-2 text-right text-eve-accent">
                          {formatIsk(e.compressedTotalIsk)}
                        </td>
                        <td className="num-mono px-3 py-2 text-right text-eve-warning">
                          {formatIsk(reproc)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span
                            className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                              compBetter
                                ? 'border-eve-accent/50 bg-eve-accent-muted text-eve-accent'
                                : 'border-eve-warning/50 bg-eve-warning/10 text-eve-warning'
                            }`}
                          >
                            {compBetter ? 'Compress' : 'Reprocess'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        <hr className="border-eve-border" />

        <div className="photon-panel p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-muted">
              Saved Fleet Payout Sessions ({payoutSessions.length})
            </span>
            <button
              type="button"
              disabled={fleetMembers.length === 0}
              onClick={() => {
                const pool = Number(customPoolIsk) || 0;
                const netPool = pool * (1 - corpTaxPct / 100);
                const totalW = fleetMembers.reduce((s, m) => s + m.weight, 0);
                const session: PayoutSession = {
                  id: `ps-${Date.now()}`,
                  name: `Fleet Payout ${new Date().toLocaleTimeString()}`,
                  description: '',
                  createdAt: Date.now(),
                  poolIsk: Math.round(pool),
                  corpTaxPct,
                  members: fleetMembers.map((m) => ({
                    id: m.id,
                    name: m.name,
                    role: m.role,
                    shipName: m.shipName || 'Unknown',
                    weight: m.weight,
                    payoutIsk: totalW > 0 ? Math.round((netPool * m.weight) / totalW) : 0,
                    paid: false
                  }))
                };
                const next = [session, ...payoutSessions].slice(0, 50);
                setPayoutSessions(next);
                localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent disabled:opacity-40"
            >
              Record Payout Session
            </button>
          </div>
          {payoutSessions.length === 0 ? (
            <div className="py-4 text-center text-eve-muted">
              No recorded payout sessions yet. Add pilots above and click Record Payout Session.
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {payoutSessions.map((ps) => {
                const paidCount = ps.members.filter((m) => m.paid).length;
                return (
                  <div key={ps.id} className="space-y-1.5 border border-eve-border/60 bg-eve-bg/50 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-eve-text">{ps.name}</span>
                        {ps.description && <span className="ml-2 text-eve-muted">— {ps.description}</span>}
                        <span className="ml-2 text-[10px] text-eve-muted">
                          ({paidCount}/{ps.members.length} paid · Pool: {formatIsk(ps.poolIsk)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const txt = ps.members
                              .map((m) => `${m.name}: ${m.payoutIsk.toLocaleString()} ISK (${m.role})`)
                              .join('\n');
                            navigator.clipboard.writeText(txt);
                            setCopiedPayoutId(ps.id);
                            setTimeout(() => setCopiedPayoutId(null), 1500);
                          }}
                          className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:text-eve-text"
                        >
                          {copiedPayoutId === ps.id ? 'Copied' : 'Copy Payout'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPayoutSession(ps)}
                          className="p-1 text-eve-muted hover:text-eve-accent"
                          title="Edit payout session"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTarget({ kind: 'payout', id: ps.id, name: ps.name })}
                          className="p-1 text-eve-muted hover:text-eve-danger"
                          title="Delete payout session"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                      {ps.members.map((m) => (
                        <label
                          key={m.id}
                          className={`flex cursor-pointer items-center justify-between gap-2 border px-2 py-1 text-[11px] ${
                            m.paid
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                              : 'border-eve-border/40 bg-eve-panel/40 text-eve-text'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={m.paid}
                              onChange={() => {
                                const next = payoutSessions.map((x) =>
                                  x.id === ps.id
                                    ? {
                                        ...x,
                                        members: x.members.map((mm) => (mm.id === m.id ? { ...mm, paid: !mm.paid } : mm))
                                      }
                                    : x
                                );
                                setPayoutSessions(next);
                                localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
                              }}
                            />
                            <span className="truncate font-medium">{m.name}</span>
                            <span className="text-[10px] text-eve-muted">({m.shipName})</span>
                          </div>
                          <span className="num-mono shrink-0 text-eve-accent">{formatIsk(m.payoutIsk)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </>
      )}

      {activeTab === 'rates' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
          <div className="flex items-center gap-1.5 border-b border-eve-border pb-2">
            {(
              [
                { id: 'solo', label: 'Solo Tracker' },
                { id: 'multibox', label: 'Multibox Tracker' },
                { id: 'saved', label: `Saved Sessions (${miningSessions.length})` }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setMiningTab(t.id)}
                className={`border px-3 py-1.5 text-xs font-semibold ${
                  miningTab === t.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {miningTab === 'multibox' ? (
            <div className="space-y-3 overflow-y-auto">
              <div className="photon-panel flex items-center justify-between gap-2 px-3 py-2">
                <span className="text-xs font-semibold text-eve-text">Multibox Mining Session</span>
                {!liveMining?.running ? (
                  <button
                    type="button"
                    onClick={() => void handleStartLiveSession()}
                    className="inline-flex items-center gap-1.5 border border-eve-success/60 bg-eve-success/10 px-3 py-1.5 text-xs font-semibold text-eve-success"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start Session
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleStopLiveSession()}
                    className="inline-flex items-center gap-1.5 border border-rose-500/60 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-300"
                  >
                    Stop Session
                  </button>
                )}
              </div>
              <MultiboxGridBar
                storageKey="eveLens:miningMultibox"
                activeCharacterId={activeCharacterId}
                modeLabel="Miner"
                isRunning={Boolean(liveMining?.running)}
                slotStats={(() => {
                  try {
                    const raw = localStorage.getItem('eveLens:miningMultibox');
                    const parsed = raw ? (JSON.parse(raw) as { slots?: Array<number | null> }) : null;
                    const ids = (parsed?.slots ?? []).filter((id): id is number => typeof id === 'number');
                    if (ids.length === 0 || !liveMining) return undefined;
                    const durHrs = liveMining.startedAt ? Math.max(1 / 3600, (Date.now() - liveMining.startedAt) / 3600000) : 1 / 3600;
                    const m3Hr = Math.round(liveMining.totalVolumeM3 / durHrs);
                    const iskHr = Math.round((liveMining.totalCompressedIsk || liveMining.totalRawIsk) / durHrs);
                    return Object.fromEntries(
                      ids.map((id) => {
                        const ch = characters.find((c) => c.characterId === id);
                        const charStats = ch?.characterName
                          ? (liveMining as { byCharacter?: Record<string, { totalUnits: number; totalVolumeM3: number; totalRawIsk: number; totalCompressedIsk: number; ores: Array<{ typeName: string; volumeM3: number; quantity: number }> }> }).byCharacter?.[ch.characterName]
                          : undefined;
                        const vol = charStats?.totalVolumeM3 ?? 0;
                        const units = charStats?.totalUnits ?? 0;
                        const rawIsk = charStats?.totalRawIsk ?? 0;
                        const compIsk = charStats?.totalCompressedIsk ?? 0;
                        const cM3Hr = Math.round(vol / durHrs);
                        const cRawHr = Math.round(rawIsk / durHrs);
                        const cCompHr = Math.round(compIsk / durHrs);
                        return [
                          id,
                          {
                            rate: `${cM3Hr.toLocaleString()} m³/hr`,
                            bounties: `${vol.toLocaleString()} m³`,
                            runs: units.toLocaleString(),
                            loot: formatIsk(rawIsk),
                            missions: formatIsk(compIsk),
                            rawIskHr: `${formatIsk(cRawHr)}/hr`,
                            compIskHr: `${formatIsk(cCompHr)}/hr`,
                            ores: (charStats?.ores ?? []).map((o) => ({
                              typeName: o.typeName,
                              volumeM3: o.volumeM3,
                              quantity: o.quantity
                            }))
                          }
                        ];
                      })
                    );
                  } catch {
                    return undefined;
                  }
                })()}
              />
            </div>
          ) : miningTab === 'solo' ? (
        <>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto lg:grid-cols-12">
          <div className="photon-panel space-y-3 p-4 text-xs lg:col-span-6">
            <div className="flex items-center gap-2 font-semibold uppercase tracking-wider text-eve-accent">
              <Gauge className="h-4 w-4" />
              Mining Ship Setup
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Hull Preset</span>
                <select
                  value={selectedHullId}
                  onChange={(e) => {
                    const h = HULL_PRESETS.find((x) => x.id === e.target.value);
                    setSelectedHullId(e.target.value);
                    if (h) setCustomM3PerMin(h.baseM3PerMin);
                  }}
                  className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs"
                >
                  {HULL_PRESETS.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.role})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Foreman Burst Boost</span>
                <select
                  value={boostPct}
                  onChange={(e) => setBoostPct(Number(e.target.value))}
                  className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs"
                >
                  {BOOST_PRESETS.map((b) => (
                    <option key={b.label} value={b.pct}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-eve-border pt-3">
              <div className="border border-eve-border bg-eve-bg/60 p-2.5">
                <div className="text-[10px] uppercase text-eve-muted">Effective Rate</div>
                <div className="num-mono text-base font-bold text-eve-accent">
                  {effectiveM3PerHour.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³/hr
                </div>
                <div className="text-[10px] text-eve-muted">
                  Fills {activeHull.name} hold ({activeHull.oreHoldM3.toLocaleString()} m³) every{' '}
                  {((activeHull.oreHoldM3 / Math.max(1, effectiveM3PerHour)) * 60).toFixed(1)} min
                </div>
              </div>

            </div>
          </div>

          {/* Live Session Timer */}
          <div className="photon-panel space-y-3 p-4 text-xs lg:col-span-6">
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-eve-accent">
                Live Mining Session Timer
              </span>
              <span className="num-mono text-sm font-bold text-eve-text">
                {Math.floor(liveElapsedSec / 3600)
                  .toString()
                  .padStart(2, '0')}
                :
                {Math.floor((liveElapsedSec % 3600) / 60)
                  .toString()
                  .padStart(2, '0')}
                :{(liveElapsedSec % 60).toString().padStart(2, '0')}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!liveMining?.running ? (
                <button
                  type="button"
                  onClick={() => void handleStartLiveSession()}
                  className="inline-flex items-center gap-1.5 border border-eve-success/60 bg-eve-success/10 px-3 py-1.5 font-semibold text-eve-success"
                >
                  <Play className="h-3.5 w-3.5" />
                  Start Session
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStopLiveSession()}
                  className="inline-flex items-center gap-1.5 border border-rose-500/60 bg-rose-500/10 px-3 py-1.5 font-semibold text-rose-300"
                >
                  Stop Session
                </button>
              )}
              <button
                type="button"
                onClick={async () => {
                  const dir = await window.eveLens.mining.pickLogDir();
                  if (dir) {
                    setGlobalEveLogsFolder(dir);
                    const st = await window.eveLens.mining.startLogWatcher(getGamelogsDir(), hubRegionId);
                    setLiveMining(st);
                  }
                }}
                className="border border-eve-border bg-eve-bg px-3 py-1.5 text-eve-muted hover:text-eve-text"
                title={liveMining?.logDir || 'Choose Gamelogs folder'}
              >
                Select Folder
              </button>
              <span
                className="max-w-[220px] truncate text-[10px] text-eve-muted"
                title={gamelogsDirDisplay}
              >
                {gamelogsDirDisplay}
              </span>
            </div>
            <div className="text-[10px] text-eve-muted">
              Select your EVE <code className="text-eve-text">Gamelogs</code> folder (or <code className="text-eve-text">EVE\logs</code>).
            </div>

            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={liveSessionName}
                onChange={(e) => setLiveSessionName(e.target.value)}
                placeholder="Session name..."
                className="border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
              <input
                type="text"
                value={liveSessionDesc}
                onChange={(e) => setLiveSessionDesc(e.target.value)}
                placeholder="Description..."
                className="border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
            </div>

            <div className="grid grid-cols-2 gap-2 border-t border-eve-border pt-3">
              <div className="border border-eve-border bg-eve-bg/60 p-2.5">
                <div className="text-[10px] uppercase text-eve-muted">Session Pace</div>
                <div className="num-mono text-base font-bold text-eve-accent">
                  {(liveElapsedSec > 0 && (liveMining?.totalVolumeM3 ?? 0) > 0
                    ? Math.round(((liveMining!.totalVolumeM3) * 3600) / liveElapsedSec)
                    : 0
                  ).toLocaleString()}{' '}
                  m³/hr
                </div>
                <div className="text-[10px] text-eve-muted">
                  Mined: {(liveMining?.totalVolumeM3 ?? 0).toLocaleString()} m³ ({(liveMining?.totalUnits ?? 0).toLocaleString()} units)
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/60 p-2.5">
                <div className="text-[10px] uppercase text-eve-muted">Session ISK/hr</div>
                <div className="num-mono text-base font-bold text-eve-success">
                  {liveElapsedSec > 0 && (liveMining?.totalRawIsk ?? 0) > 0
                    ? `${formatIsk(((liveMining!.totalRawIsk) * 3600) / liveElapsedSec)}/hr`
                    : '0 ISK/hr'}
                </div>
                <div className="text-[10px] text-eve-muted">
                  Worth: {formatIsk(liveMining?.totalRawIsk ?? 0)} · Comp: {formatIsk(liveMining?.totalCompressedIsk ?? 0)}
                </div>
              </div>
            </div>

            {liveMining && liveMining.ores.length > 0 && (
              <div className="max-h-36 overflow-y-auto border-t border-eve-border pt-2">
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[10px] uppercase text-eve-muted">
                    <tr>
                      <th className="py-1 pr-2">Ore / Gas / Ice</th>
                      <th className="py-1 px-2 text-right">m³</th>
                      <th className="py-1 px-2 text-right">Worth</th>
                      <th className="py-1 pl-2 text-right">Compressed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-eve-border/30">
                    {liveMining.ores.map((o) => (
                      <tr key={o.typeName}>
                        <td className="py-1 pr-2 font-medium text-eve-text">{o.typeName}</td>
                        <td className="num-mono py-1 px-2 text-right text-emerald-300">{o.volumeM3.toLocaleString()} m³</td>
                        <td className="num-mono py-1 px-2 text-right text-eve-accent">{formatIsk(o.rawValueIsk)}</td>
                        <td className="num-mono py-1 pl-2 text-right text-emerald-300">{formatIsk(o.compressedValueIsk)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
        </>
          ) : (
        <div className="photon-panel p-3 text-xs">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-muted">
            Saved Mining Sessions ({miningSessions.length})
          </div>
          {miningSessions.length === 0 ? (
            <div className="py-4 text-center text-eve-muted">
              No saved sessions yet. Click Start Session and Stop Session to record a run.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="border-b border-eve-border text-[10px] uppercase text-eve-muted">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Save name</th>
                    <th className="px-2 py-1.5 font-medium">Mode</th>
                    <th className="px-2 py-1.5 font-medium">Duration</th>
                    <th className="px-2 py-1.5 font-medium">M3 mined (m3/h)</th>
                    <th className="px-2 py-1.5 font-medium">est ISK unprocessed</th>
                    <th className="px-2 py-1.5 font-medium">est ISK processed</th>
                    <th className="px-2 py-1.5 text-right font-medium">Edit / Delete</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border/40">
                  {miningSessions.map((s) => {
                    const m3PerHr = s.durationSec > 0 ? Math.round((s.totalVolumeM3 / s.durationSec) * 3600) : 0;
                    const isMb = Boolean(s.multiboxPilots && s.multiboxPilots.length > 0);
                    return (
                      <tr key={s.id} className="hover:bg-eve-elevated/40">
                        <td className="px-2 py-1.5">
                          <button type="button" onClick={() => setSelectedSession(s)} className="text-left font-semibold text-eve-text hover:text-eve-accent">
                            {s.name}
                          </button>
                        </td>
                        <td className="px-2 py-1.5">
                          <span
                            className={`border px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                              isMb
                                ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                                : 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                            }`}
                          >
                            {isMb ? 'Multibox' : 'Solo'}
                          </span>
                        </td>
                        <td className="num-mono px-2 py-1.5 text-eve-muted">
                          {Math.floor(s.durationSec / 60)}m {s.durationSec % 60}s
                        </td>
                        <td className="num-mono px-2 py-1.5 font-semibold text-emerald-300">
                          {s.totalVolumeM3.toLocaleString()} m³ ({m3PerHr.toLocaleString()} m³/h)
                        </td>
                        <td className="num-mono px-2 py-1.5 text-eve-text">
                          {formatIsk(s.totalRawIsk ?? 0)}
                        </td>
                        <td className="num-mono px-2 py-1.5 text-eve-accent">
                          {formatIsk(s.totalCompressedIsk ?? 0)}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setEditingSession({ id: s.id, name: s.name, description: s.description })}
                              className="p-1 text-eve-muted hover:text-eve-accent"
                              title="Edit session"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTarget({ kind: 'mining', id: s.id, name: s.name })}
                              className="p-1 text-eve-muted hover:text-eve-danger"
                              title="Delete session"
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
          )}
        </div>

          )}
        </div>
      )}

      {activeTab === 'fleet' && (
        <>
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto lg:grid-cols-12">
          <div className="photon-panel space-y-3 p-4 text-xs lg:col-span-5">
            <div className="flex items-center gap-2 font-semibold uppercase tracking-wider text-eve-accent">
              <Coins className="h-4 w-4" />
              Payout Pool &amp; Add Fleet Member
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Fleet ISK Pool</span>
                <input
                  type="number"
                  min={0}
                  value={customPoolIsk}
                  onChange={(e) => setCustomPoolIsk(e.target.value)}
                  placeholder="Enter ISK to split..."
                  className="num-mono w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Corp Tax / Buyback %</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={corpTaxPct}
                  onChange={(e) => setCorpTaxPct(Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                  className="num-mono w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs"
                />
              </label>
            </div>

            <div className="space-y-2 border-t border-eve-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase text-eve-muted">Add Pilot to Split</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShipWeightsOpen(true)}
                    className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:text-eve-text"
                    title="Configure default share weights per ship"
                  >
                    Ship Weights Settings
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setFleetImportError(null);
                      if (activeCharacterId === null) {
                        setFleetImportError('Select a character first to read your fleet.');
                        return;
                      }
                      const res = await window.eveLens.nav.getFleetLocations(activeCharacterId);
                      if (res.error) {
                        setFleetImportError(res.error);
                        return;
                      }
                      if (res.members.length === 0) {
                        setFleetImportError('No fleet members found.');
                        return;
                      }
                      setFleetMembers(
                        res.members.map((m) => ({
                          id: `fm-${m.characterId}-${Date.now()}`,
                          name: m.characterName,
                          role:
                            m.role === 'fleet_commander' || m.role === 'wing_commander' || m.role === 'squad_commander'
                              ? 'FC'
                              : 'Miner',
                          shipName: m.shipName,
                          weight: shipWeights[m.shipName] ?? 1.0
                        }))
                      );
                    }}
                    className="border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                  >
                    Import current fleet
                  </button>
                </div>
              </div>
              {fleetImportError && (
                <div className="border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-300">
                  {fleetImportError}
                </div>
              )}
              <div className="grid grid-cols-2 gap-1.5">
                <input
                  type="text"
                  value={newMemberName}
                  onChange={(e) => setNewMemberName(e.target.value)}
                  placeholder="Pilot name..."
                  className="border border-eve-border bg-eve-bg px-2 py-1 text-xs"
                />
                <select
                  value={newMemberRole}
                  onChange={(e) => setNewMemberRole(e.target.value)}
                  className="border border-eve-border bg-eve-bg px-2 py-1 text-xs"
                >
                  {['Miner', 'Booster', 'FC', 'Hauler', 'Scout', 'Cyno', 'Security'].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  value={newMemberShip}
                  onChange={(e) => {
                    const ship = e.target.value;
                    setNewMemberShip(ship);
                    setNewMemberWeight(shipWeights[ship] ?? 1.0);
                  }}
                  className="border border-eve-border bg-eve-bg px-2 py-1 text-xs"
                >
                  {HULL_PRESETS.map((h) => (
                    <option key={h.id} value={h.name}>
                      {h.name}
                    </option>
                  ))}
                  <option value="Hauling Ship">Hauling Ship</option>
                  <option value="Security Ship">Security Ship</option>
                  <option value="Cyno Ship">Cyno Ship</option>
                  <option value="Scout Ship">Scout Ship</option>
                </select>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] uppercase text-eve-muted">Share Weight</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={5}
                      value={newMemberWeight}
                      onChange={(e) => setNewMemberWeight(Number(e.target.value) || 1)}
                      className="num-mono w-20 border border-eve-border bg-eve-bg px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (!newMemberName.trim()) return;
                        setFleetMembers((prev) => [
                          ...prev,
                          {
                            id: `fm-${Date.now()}`,
                            name: newMemberName.trim(),
                            role: newMemberRole || 'Miner',
                            shipName: newMemberShip,
                            weight: newMemberWeight || 1
                          }
                        ]);
                        setNewMemberName('');
                      }}
                      className="flex-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-1 text-xs font-semibold text-eve-accent"
                    >
                      Add Pilot
                    </button>
                  </div>
                </label>
              </div>
            </div>
          </div>

          <div className="photon-panel flex flex-col p-4 text-xs lg:col-span-7">
            <div className="mb-3 flex items-center justify-between border-b border-eve-border pb-2">
              <div className="flex items-center gap-2 font-semibold uppercase tracking-wider">
                <Users className="h-4 w-4 text-eve-accent" />
                Fleet Splits - Net Pool: {formatIsk(netPoolIsk)}
              </div>
              <div className="flex items-center gap-1.5">
                {fleetMembers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setFleetMembers([]);
                      setFleetImportError(null);
                    }}
                    className="border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-muted hover:text-eve-text"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCopySplit}
                  className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent"
                >
                  {copiedSplit ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  {copiedSplit ? 'Copied' : 'Copy Payout'}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {fleetMembers.map((m) => {
                const payout = totalWeight > 0 ? (netPoolIsk * m.weight) / totalWeight : 0;
                const pct = totalWeight > 0 ? (m.weight / totalWeight) * 100 : 0;
                return (
                  <div
                    key={m.id}
                    className="flex items-center justify-between gap-2 border border-eve-border bg-eve-bg/60 px-3 py-2"
                  >
                    <div>
                      <span className="font-semibold text-eve-text">{m.name}</span>
                      <span className="ml-2 text-[11px] text-eve-muted">
                        {m.role}
                        {m.shipName ? ` • ${m.shipName}` : ''} • {m.weight}x ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="num-mono font-bold text-eve-success">{formatIsk(payout)}</span>
                      <button
                        type="button"
                        onClick={() => setEditingFleetMember(m)}
                        className="text-[11px] text-eve-muted hover:text-eve-accent"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setFleetMembers((prev) => prev.filter((x) => x.id !== m.id))}
                        className="text-eve-muted hover:text-eve-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <hr className="border-eve-border" />

        <div className="photon-panel p-3 text-xs">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-muted">
              Saved Fleet Payout Sessions ({payoutSessions.length})
            </span>
            <button
              type="button"
              disabled={fleetMembers.length === 0}
              onClick={() => {
                const pool = Number(customPoolIsk) || 0;
                const netPool = pool * (1 - corpTaxPct / 100);
                const totalW = fleetMembers.reduce((s, m) => s + m.weight, 0);
                const session: PayoutSession = {
                  id: `ps-${Date.now()}`,
                  name: `Fleet Payout ${new Date().toLocaleTimeString()}`,
                  description: '',
                  createdAt: Date.now(),
                  poolIsk: Math.round(pool),
                  corpTaxPct,
                  members: fleetMembers.map((m) => ({
                    id: m.id,
                    name: m.name,
                    role: m.role,
                    shipName: m.shipName || 'Unknown',
                    weight: m.weight,
                    payoutIsk: totalW > 0 ? Math.round((netPool * m.weight) / totalW) : 0,
                    paid: false
                  }))
                };
                const next = [session, ...payoutSessions].slice(0, 50);
                setPayoutSessions(next);
                localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent disabled:opacity-40"
            >
              Record Payout Session
            </button>
          </div>
          {payoutSessions.length === 0 ? (
            <div className="py-4 text-center text-eve-muted">
              No recorded payout sessions yet. Add pilots above and click Record Payout Session.
            </div>
          ) : (
            <div className="max-h-72 space-y-2 overflow-y-auto">
              {payoutSessions.map((ps) => {
                const paidCount = ps.members.filter((m) => m.paid).length;
                return (
                  <div key={ps.id} className="space-y-1.5 border border-eve-border/60 bg-eve-bg/50 p-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold text-eve-text">{ps.name}</span>
                        {ps.description && <span className="ml-2 text-eve-muted">— {ps.description}</span>}
                        <span className="ml-2 text-[10px] text-eve-muted">
                          ({paidCount}/{ps.members.length} paid · Pool: {formatIsk(ps.poolIsk)})
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            const txt = ps.members
                              .map((m) => `${m.name}: ${m.payoutIsk.toLocaleString()} ISK (${m.role})`)
                              .join('\n');
                            navigator.clipboard.writeText(txt);
                            setCopiedPayoutId(ps.id);
                            setTimeout(() => setCopiedPayoutId(null), 1500);
                          }}
                          className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:text-eve-text"
                        >
                          {copiedPayoutId === ps.id ? 'Copied' : 'Copy Payout'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPayoutSession(ps)}
                          className="p-1 text-eve-muted hover:text-eve-accent"
                          title="Edit payout session"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTarget({ kind: 'payout', id: ps.id, name: ps.name })}
                          className="p-1 text-eve-muted hover:text-eve-danger"
                          title="Delete payout session"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                      {ps.members.map((m) => (
                        <label
                          key={m.id}
                          className={`flex cursor-pointer items-center justify-between gap-2 border px-2 py-1 text-[11px] ${
                            m.paid
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-200'
                              : 'border-eve-border/40 bg-eve-panel/40 text-eve-text'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={m.paid}
                              onChange={() => {
                                const next = payoutSessions.map((x) =>
                                  x.id === ps.id
                                    ? {
                                        ...x,
                                        members: x.members.map((mm) => (mm.id === m.id ? { ...mm, paid: !mm.paid } : mm))
                                      }
                                    : x
                                );
                                setPayoutSessions(next);
                                localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
                              }}
                            />
                            <span className="truncate font-medium">{m.name}</span>
                            <span className="text-[10px] text-eve-muted">({m.shipName})</span>
                          </div>
                          <span className="num-mono shrink-0 text-eve-accent">{formatIsk(m.payoutIsk)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        </>
      )}
      {selectedSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setSelectedSession(null)}
        >
          <div
            className={`photon-panel w-full space-y-3 p-4 shadow-2xl ${
              selectedSession.multiboxPilots && selectedSession.multiboxPilots.length > 0
                ? 'max-h-[85vh] max-w-4xl overflow-y-auto'
                : 'max-w-md'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                {selectedSession.name}
              </span>
              <button
                type="button"
                onClick={() => setSelectedSession(null)}
                className="text-eve-muted hover:text-eve-text"
              >
                ×
              </button>
            </div>
            {selectedSession.multiboxPilots && selectedSession.multiboxPilots.length > 0 && (() => {
              const pilots = selectedSession.multiboxPilots!;
              const totVol = pilots.reduce((s, p) => s + p.totalVolumeM3, 0);
              const totUnits = pilots.reduce((s, p) => s + p.totalUnits, 0);
              const totRaw = pilots.reduce((s, p) => s + p.rawIsk, 0);
              const totComp = pilots.reduce((s, p) => s + p.compressedIsk, 0);
              const durHrs = Math.max(1 / 3600, selectedSession.durationSec / 3600);
              return (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {pilots.map((p) => {
                      const pHrs = Math.max(1 / 3600, p.durationSec / 3600);
                      const pM3Hr = Math.round(p.totalVolumeM3 / pHrs);
                      const pRawHr = Math.round(p.rawIsk / pHrs);
                      const pCompHr = Math.round(p.compressedIsk / pHrs);
                      return (
                        <div key={p.characterId} className="space-y-1.5 border border-eve-border bg-eve-bg p-2.5 text-[11px]">
                          <div className="flex items-center justify-between border-b border-eve-border/50 pb-1">
                            <span className="font-semibold text-eve-text">{p.characterName}</span>
                            <span className="num-mono text-eve-muted">{Math.floor(p.durationSec / 60)}m {p.durationSec % 60}s</span>
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Ship Used</div>
                              <div className="font-semibold text-eve-text">{p.shipName}</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Boost Received</div>
                              <div className="font-semibold text-eve-text">-</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Mined</div>
                              <div className="whitespace-nowrap font-mono font-bold text-eve-text">{p.totalVolumeM3.toLocaleString()} m³ ({p.totalUnits.toLocaleString()} units)</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Mined / HR</div>
                              <div className="whitespace-nowrap font-mono font-bold text-emerald-300">{pM3Hr.toLocaleString()} m³/hr</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Est ISK (Uncompressed)</div>
                              <div className="whitespace-nowrap font-mono font-bold text-eve-text">{formatIsk(p.rawIsk)}</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Est ISK (Compressed)</div>
                              <div className="whitespace-nowrap font-mono font-bold text-eve-accent">{formatIsk(p.compressedIsk)}</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Est ISK/HR (Uncompressed)</div>
                              <div className="whitespace-nowrap font-mono font-bold text-eve-text">{formatIsk(pRawHr)}/hr</div>
                            </div>
                            <div className="border border-eve-border/50 bg-eve-panel/50 p-1">
                              <div className="text-[9px] text-eve-muted">Total Est ISK/HR (Compressed)</div>
                              <div className="whitespace-nowrap font-mono font-bold text-eve-accent">{formatIsk(pCompHr)}/hr</div>
                            </div>
                          </div>
                          <div className="border-t border-eve-border/50 pt-1 text-[10px]">
                            <div className="mb-0.5 text-[9px] font-semibold uppercase text-eve-muted">Resources Mined</div>
                            {p.ores.length > 0 ? (
                              p.ores.map((o) => (
                                <div key={o.typeName} className="flex items-center justify-between">
                                  <span className="text-eve-text">{o.typeName}</span>
                                  <span className="num-mono text-emerald-300">{o.volumeM3.toLocaleString()} m³ ({o.quantity.toLocaleString()} units)</span>
                                </div>
                              ))
                            ) : (
                              <span className="text-eve-muted">No ore mined</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="border-t border-eve-border pt-2">
                    <div className="border border-eve-accent/40 bg-eve-bg p-2.5 text-[11px]">
                      <div className="mb-1.5 font-semibold text-eve-accent">Grand Total (All Participants)</div>
                      <div className="grid grid-cols-3 gap-2 text-[10px]">
                        <div><div className="text-[9px] text-eve-muted">Total Mined</div><div className="whitespace-nowrap font-mono font-bold text-eve-text">{totVol.toLocaleString()} m³ ({totUnits.toLocaleString()} units)</div></div>
                        <div><div className="text-[9px] text-eve-muted">Total Mined / HR</div><div className="whitespace-nowrap font-mono font-bold text-emerald-300">{Math.round(totVol / durHrs).toLocaleString()} m³/hr</div></div>
                        <div><div className="text-[9px] text-eve-muted">Total Est ISK (Uncompressed)</div><div className="whitespace-nowrap font-mono font-bold text-eve-text">{formatIsk(totRaw)}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Total Est ISK (Compressed)</div><div className="whitespace-nowrap font-mono font-bold text-eve-accent">{formatIsk(totComp)}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Total Est ISK/HR (Uncompressed)</div><div className="whitespace-nowrap font-mono font-bold text-eve-text">{formatIsk(Math.round(totRaw / durHrs))}/hr</div></div>
                        <div><div className="text-[9px] text-eve-muted">Total Est ISK/HR (Compressed)</div><div className="whitespace-nowrap font-mono font-bold text-eve-accent">{formatIsk(Math.round(totComp / durHrs))}/hr</div></div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}
            {selectedSession.description && (
              <p className="text-xs text-eve-muted">{selectedSession.description}</p>
            )}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">Ship Used</div>
                <div className="font-semibold text-eve-text">{selectedSession.shipName || activeHull.name}</div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">Time Spent</div>
                <div className="num-mono font-semibold text-eve-text">
                  {Math.floor(selectedSession.durationSec / 60)}m {selectedSession.durationSec % 60}s
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">Total Mined</div>
                <div className="num-mono font-semibold text-emerald-300">
                  {selectedSession.totalVolumeM3.toLocaleString()} m³ ({selectedSession.totalUnits.toLocaleString()} units)
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">Final m³/h</div>
                <div className="num-mono font-semibold text-eve-accent">
                  {(selectedSession.durationSec > 0
                    ? Math.round((selectedSession.totalVolumeM3 / selectedSession.durationSec) * 3600)
                    : 0
                  ).toLocaleString()}{' '}
                  m³/h
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">
                  Final Est. ISK ({selectedSession.hubName ?? (TRADE_HUBS.find((h) => h.regionId === hubRegionId)?.shortName ?? 'Jita')})
                </div>
                <div className="num-mono font-semibold text-eve-accent">
                  {formatIsk(selectedSession.totalRawIsk ?? 0)}
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">
                  Final ISK/h ({selectedSession.hubName ?? (TRADE_HUBS.find((h) => h.regionId === hubRegionId)?.shortName ?? 'Jita')})
                </div>
                <div className="num-mono font-semibold text-eve-accent">
                  {formatIsk(selectedSession.durationSec > 0 ? ((selectedSession.totalRawIsk ?? 0) * 3600) / selectedSession.durationSec : 0)}/h
                </div>
              </div>
              <div className="border border-eve-border bg-eve-bg/50 p-2">
                <div className="text-[10px] uppercase text-eve-muted">Compressed Worth</div>
                <div className="num-mono font-semibold text-emerald-300">
                  {formatIsk(selectedSession.totalCompressedIsk ?? 0)}
                </div>
              </div>
            </div>
            {selectedSession.ores && selectedSession.ores.length > 0 ? (
              <div className="max-h-48 overflow-y-auto border border-eve-border bg-eve-bg/50 p-2 text-xs">
                <div className="mb-1 text-[10px] uppercase text-eve-muted">Ores / Gas / Ice Mined</div>
                <table className="w-full text-left text-[11px]">
                  <thead className="text-[10px] uppercase text-eve-muted">
                    <tr>
                      <th className="py-1">Type</th>
                      <th className="py-1 text-right">m³</th>
                      <th className="py-1 text-right">Worth</th>
                      <th className="py-1 text-right">Compressed</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-eve-border/30">
                    {selectedSession.ores.map((o) => (
                      <tr key={o.typeName}>
                        <td className="py-1 text-eve-text">{o.typeName}</td>
                        <td className="num-mono py-1 text-right text-emerald-300">{o.volumeM3.toLocaleString()} m³</td>
                        <td className="num-mono py-1 text-right text-eve-accent">{formatIsk(o.rawValueIsk)}</td>
                        <td className="num-mono py-1 text-right text-emerald-300">{formatIsk(o.compressedValueIsk)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : selectedSession.oresSummary ? (
              <div className="border border-eve-border bg-eve-bg/50 p-2 text-xs">
                <div className="mb-1 text-[10px] uppercase text-eve-muted">Ores / Gas / Ice Mined</div>
                <div className="text-eve-text">{selectedSession.oresSummary}</div>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {editingFleetMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setEditingFleetMember(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFleetMembers((prev) =>
                prev.map((x) => (x.id === editingFleetMember.id ? editingFleetMember : x))
              );
              setEditingFleetMember(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="photon-panel w-full max-w-sm space-y-3 p-4 shadow-2xl"
          >
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
              Edit Fleet Pilot
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Pilot Name</span>
              <input
                type="text"
                value={editingFleetMember.name}
                onChange={(e) => setEditingFleetMember({ ...editingFleetMember, name: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                required
              />
            </label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Role</span>
                <select
                  value={editingFleetMember.role}
                  onChange={(e) => setEditingFleetMember({ ...editingFleetMember, role: e.target.value })}
                  className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                >
                  {['Miner', 'Booster', 'FC', 'Hauler', 'Scout', 'Cyno', 'Security'].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Share Weight</span>
                <input
                  type="number"
                  step={0.1}
                  min={0.1}
                  max={5}
                  value={editingFleetMember.weight}
                  onChange={(e) =>
                    setEditingFleetMember({ ...editingFleetMember, weight: Number(e.target.value) || 1 })
                  }
                  className="num-mono w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Ship</span>
              <select
                value={editingFleetMember.shipName ?? 'Hulk'}
                onChange={(e) => setEditingFleetMember({ ...editingFleetMember, shipName: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
              >
                {HULL_PRESETS.map((h) => (
                  <option key={h.id} value={h.name}>
                    {h.name}
                  </option>
                ))}
                <option value="Hauling Ship">Hauling Ship</option>
                <option value="Security Ship">Security Ship</option>
                <option value="Cyno Ship">Cyno Ship</option>
                <option value="Scout Ship">Scout Ship</option>
              </select>
            </label>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingFleetMember(null)}
                className="border border-eve-border px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {shipWeightsOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setShipWeightsOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                Default Share Weights Per Ship
              </span>
              <button
                type="button"
                onClick={() => setShipWeightsOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                ×
              </button>
            </div>
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1 text-xs">
              {[...HULL_PRESETS.map((h) => h.name), 'Hauling Ship', 'Security Ship', 'Cyno Ship', 'Scout Ship'].map(
                (ship) => (
                  <div key={ship} className="flex items-center justify-between gap-2 border-b border-eve-border/30 pb-1">
                    <span className="text-eve-text">{ship}</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.1}
                      max={5}
                      value={shipWeights[ship] ?? 1.0}
                      onChange={(e) => {
                        const val = Number(e.target.value) || 1;
                        const next = { ...shipWeights, [ship]: val };
                        setShipWeights(next);
                        localStorage.setItem('eveLens:miningShipWeights', JSON.stringify(next));
                      }}
                      className="num-mono w-20 border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
                    />
                  </div>
                )
              )}
            </div>
            <div className="flex justify-end border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setShipWeightsOpen(false)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {editingPayoutSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setEditingPayoutSession(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const netPool = editingPayoutSession.poolIsk * (1 - editingPayoutSession.corpTaxPct / 100);
              const totalW = editingPayoutSession.members.reduce((s, m) => s + m.weight, 0);
              const updated: PayoutSession = {
                ...editingPayoutSession,
                name: editingPayoutSession.name.trim() || 'Fleet Payout',
                description: editingPayoutSession.description.trim(),
                members: editingPayoutSession.members.map((m) => ({
                  ...m,
                  payoutIsk: totalW > 0 ? Math.round((netPool * m.weight) / totalW) : 0
                }))
              };
              const next = payoutSessions.map((x) => (x.id === updated.id ? updated : x));
              setPayoutSessions(next);
              localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
              setEditingPayoutSession(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl"
          >
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
              Edit Payout Session
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Session Name</span>
              <input
                type="text"
                value={editingPayoutSession.name}
                onChange={(e) => setEditingPayoutSession({ ...editingPayoutSession, name: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Description</span>
              <input
                type="text"
                value={editingPayoutSession.description}
                onChange={(e) => setEditingPayoutSession({ ...editingPayoutSession, description: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <div className="max-h-48 space-y-1 overflow-y-auto border-t border-eve-border pt-2 text-xs">
              <div className="text-[10px] uppercase text-eve-muted">Adjust Share Weights</div>
              {editingPayoutSession.members.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2">
                  <span className="truncate text-eve-text">{m.name}</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.1}
                    max={5}
                    value={m.weight}
                    onChange={(e) =>
                      setEditingPayoutSession({
                        ...editingPayoutSession,
                        members: editingPayoutSession.members.map((mm) =>
                          mm.id === m.id ? { ...mm, weight: Number(e.target.value) || 1 } : mm
                        )
                      })
                    }
                    className="num-mono w-20 border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
                  />
                </div>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingPayoutSession(null)}
                className="border border-eve-border px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {editingSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={() => setEditingSession(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const next = miningSessions.map((x) =>
                x.id === editingSession.id
                  ? { ...x, name: editingSession.name.trim() || 'Mining Session', description: editingSession.description.trim() }
                  : x
              );
              setMiningSessions(next);
              localStorage.setItem('eveLens:miningSessions', JSON.stringify(next));
              setEditingSession(null);
            }}
            onClick={(e) => e.stopPropagation()}
            className="photon-panel w-full max-w-sm space-y-3 p-4 shadow-2xl"
          >
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
              Edit Saved Session
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Session Name</span>
              <input
                type="text"
                value={editingSession.name}
                onChange={(e) => setEditingSession({ ...editingSession, name: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Description</span>
              <input
                type="text"
                value={editingSession.description}
                onChange={(e) => setEditingSession({ ...editingSession, description: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingSession(null)}
                className="border border-eve-border px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}
      {stopPromptOpen && pendingStopState && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-eve-text">Save Mining Session</h3>
            <input
              type="text"
              value={liveSessionName}
              onChange={(e) => setLiveSessionName(e.target.value)}
              placeholder="Session Name..."
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <input
              type="text"
              value={liveSessionDesc}
              onChange={(e) => setLiveSessionDesc(e.target.value)}
              placeholder="Description (optional)..."
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => {
                  setStopPromptOpen(false);
                  setPendingStopState(null);
                  setLiveSessionName('');
                  setLiveSessionDesc('');
                }}
                className="border border-rose-500/50 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300"
              >
                Don&apos;t Save
              </button>
              <button
                type="button"
                onClick={() => setStopPromptOpen(false)}
                className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => finalizeMiningSave(liveSessionName, liveSessionDesc, pendingStopState)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save Session
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteTarget !== null}
        title={
          confirmDeleteTarget?.kind === 'mining'
            ? `Delete "${confirmDeleteTarget.name}"?`
            : `Delete "${confirmDeleteTarget?.name ?? 'Payout Session'}"?`
        }
        onCancel={() => setConfirmDeleteTarget(null)}
        onConfirm={() => {
          if (!confirmDeleteTarget) return;
          if (confirmDeleteTarget.kind === 'mining') {
            const next = miningSessions.filter((x) => x.id !== confirmDeleteTarget.id);
            setMiningSessions(next);
            localStorage.setItem('eveLens:miningSessions', JSON.stringify(next));
          } else {
            const next = payoutSessions.filter((x) => x.id !== confirmDeleteTarget.id);
            setPayoutSessions(next);
            localStorage.setItem('eveLens:miningPayoutSessions', JSON.stringify(next));
          }
          setConfirmDeleteTarget(null);
        }}
      />
    </div>
  );
}

