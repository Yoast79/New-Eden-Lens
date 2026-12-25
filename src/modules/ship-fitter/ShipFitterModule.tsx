import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Cpu,
  Download,
  Flame,
  GitCompareArrows,
  Info,
  Plus,
  Power,
  RefreshCw,
  Save,
  Search,
  Shield,
  ShoppingCart,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import type { InvTypeRow } from '@shared/types/esi';
import { formatSkillLevelRoman } from '@shared/utils/skillDependencies';
import type { ModuleProps } from '@shared/types/module';
import type {
  FittingImplantInfoDto,
  FittingModuleDetail,
  FittingScope,
  FittingScopeFilter,
  FittingSlotItem,
  FittingStatsDto,
  PilotClonesForFittingDto,
  SavedFittingRow
} from '@shared/types/modules-data';

export interface CloneStatDelta {
  label: string;
  formatted: string;
  positive: boolean;
}

/**
 * Computes non-zero stat deltas between an implanted simulation and a no-implant baseline.
 */
export function computeCloneStatDeltas(
  current: FittingStatsDto,
  baseline: FittingStatsDto
): CloneStatDelta[] {
  const deltas: CloneStatDelta[] = [];
  const pushDelta = (
    label: string,
    diff: number,
    unit: string,
    higherBetter: boolean,
    decimals = 1
  ) => {
    if (Math.abs(diff) < 0.01) return;
    const sign = diff > 0 ? '+' : '';
    const formattedNum =
      label === 'EHP' && Math.abs(diff) >= 1000
        ? `${sign}${(diff / 1000).toFixed(2)}k`
        : Number.isInteger(diff) || decimals === 0
          ? `${sign}${Math.round(diff).toLocaleString()}`
          : `${sign}${diff.toFixed(decimals)}`;
    deltas.push({
      label,
      formatted: `${formattedNum}${unit ? ` ${unit}` : ''}`,
      positive: higherBetter ? diff > 0 : diff < 0
    });
  };

  pushDelta('DPS', current.dps - baseline.dps, 'dps', true, 1);
  pushDelta('EHP', current.ehp - baseline.ehp, 'ehp', true, 0);
  pushDelta('Cap', (current.capCapacity ?? 0) - (baseline.capCapacity ?? 0), 'GJ', true, 0);
  pushDelta('CPU', current.cpuMax - baseline.cpuMax, 'tf', true, 1);
  pushDelta('PG', current.pgMax - baseline.pgMax, 'MW', true, 1);
  pushDelta('Vel', current.maxVelocity - baseline.maxVelocity, 'm/s', true, 0);
  pushDelta('Align', current.alignTimeSec - baseline.alignTimeSec, 's', false, 2);

  return deltas;
}

function applyT3dMode(
  raw: FittingStatsDto | null,
  isT3D: boolean,
  t3dMode: 'defense' | 'travel' | 'sniper'
): FittingStatsDto | null {
  if (!raw || !isT3D) return raw;
  if (t3dMode === 'defense') {
    const boostResist = (arr: [number, number, number, number]): [number, number, number, number] =>
      arr.map((r) => Math.min(99.9, +(100 - (100 - r) * 0.667).toFixed(1))) as [
        number,
        number,
        number,
        number
      ];
    return {
      ...raw,
      ehp: Math.round(raw.ehp * 1.333),
      shieldHp: Math.round(raw.shieldHp * 1.333),
      armorHp: Math.round(raw.armorHp * 1.333),
      resists: {
        shield: boostResist(raw.resists.shield),
        armor: boostResist(raw.resists.armor),
        hull: raw.resists.hull
      }
    };
  }
  if (t3dMode === 'travel') {
    return {
      ...raw,
      maxVelocity: Math.round(raw.maxVelocity * 1.667),
      alignTimeSec: +(raw.alignTimeSec * 0.5).toFixed(2)
    };
  }
  return {
    ...raw,
    targetingRangeKm: +(raw.targetingRangeKm * 1.333).toFixed(1)
  };
}
import { EveIcon } from '@/core/components/EveIcon';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { ModalShell } from '@/core/components/ModalShell';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { parseEveClipboard } from '@/core/parsers/eveClipboard';
import { formatIsk } from '@/core/utils/format';

type TopBrowserTab = 'hulls' | 'modules' | 'charges' | 'cargo';
type SlotFilterTab = 'all' | 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone';
type SlotKind = 'high' | 'mid' | 'low' | 'rig' | 'subsystem';

interface BrowseModuleItem {
  typeId: number;
  groupId: number;
  typeName: string;
  groupName: string;
  eveCategory: string;
  subCategory: string;
  sizeTier?: string | null;
  metaTier?: string;
  slotKind: 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge';
  categoryId: number;
  marketGroupId: number | null;
}

const FIT_LABELS = ['DPS', 'Tank', 'Miner', 'PvP', 'PvE', 'Exploration', 'Logistics', 'Hauler', 'Other'] as const;

const TRADE_HUBS = [
  { id: 10000002, name: 'Jita' },
  { id: 10000043, name: 'Amarr' },
  { id: 10000042, name: 'Hek' },
  { id: 10000030, name: 'Rens' },
  { id: 10000032, name: 'Dodixie' }
] as const;

const VB_MIN = 24;
const VB_SIZE = 464;
const CX = 256;
const CY = 256;
const SLOT_R = 182;
const GAUGE_R = 224;

function polarTopDeg(cx: number, cy: number, r: number, clockDeg: number) {
  const rad = ((clockDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeClockArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const start = polarTopDeg(cx, cy, r, startDeg);
  const end = polarTopDeg(cx, cy, r, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  const sweep = endDeg >= startDeg ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} ${sweep} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function rangeAngles(count: number, startDeg: number, endDeg: number) {
  if (count <= 1) return [(startDeg + endDeg) / 2];
  return Array.from({ length: count }, (_, i) => startDeg + ((endDeg - startDeg) * i) / (count - 1));
}

const HIGH_ANGLES = rangeAngles(8, -36.5, 33.5);
const MID_ANGLES = rangeAngles(8, 53, 123);
const LOW_ANGLES = rangeAngles(8, 142, 214);
const RIG_ANGLES = [-74, -63.5, -53];
const SUB_ANGLES = rangeAngles(4, -128, -90);

function getResourceState(used: number, max: number) {
  const rawPct = max > 0 ? (used / max) * 100 : used > 0 ? 101 : 0;
  const over = used > max;
  const pct = Math.min(100, Math.max(0, rawPct));
  if (over) {
    return { over: true, pct: 100, stroke: '#ef4444', textClass: 'text-red-400', barClass: 'bg-red-500' };
  }
  if (rawPct >= 90) {
    return { over: false, pct, stroke: '#f97316', textClass: 'text-orange-400', barClass: 'bg-orange-500' };
  }
  if (rawPct >= 75) {
    return { over: false, pct, stroke: '#eab308', textClass: 'text-yellow-300', barClass: 'bg-yellow-400' };
  }
  return { over: false, pct, stroke: '#22c55e', textClass: 'text-emerald-400', barClass: 'bg-emerald-400' };
}

function formatDurationSec(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
  }
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

function summarizeCloneImplants(implants: Array<{ name: string; slot: number | null }>): string {
  if (implants.length === 0) return '';
  const preview = implants
    .slice(0, 2)
    .map((imp) => `${imp.slot !== null ? `S${imp.slot} ` : ''}${imp.name}`)
    .join(', ');
  return implants.length > 2 ? `${preview} +${implants.length - 2} more` : preview;
}

const ACTIVE_FIT_STORAGE_KEY = 'new-eden-lens:active-fit:v1';
const FIT_TABS_STORAGE_KEY = 'new-eden-lens:fit-tabs:v1';
const MAX_FIT_TABS = 3;

interface FitTabState {
  id: string;
  fitName: string;
  shipTypeId: number;
  items: FittingSlotItem[];
  skillMode: 'character' | '0' | '1' | '2' | '3' | '4' | '5';
  priceRegionId: number;
}

function loadInitialTabs(): { tabs: FitTabState[]; activeId: string } {
  try {
    const rawTabs = localStorage.getItem(FIT_TABS_STORAGE_KEY);
    if (rawTabs) {
      const parsed = JSON.parse(rawTabs) as { tabs?: FitTabState[]; activeId?: string };
      if (Array.isArray(parsed.tabs) && parsed.tabs.length > 0) {
        const tabs = parsed.tabs.slice(0, MAX_FIT_TABS);
        const activeId = tabs.some((t) => t.id === parsed.activeId) ? parsed.activeId! : tabs[0].id;
        return { tabs, activeId };
      }
    }
    const rawSingle = localStorage.getItem(ACTIVE_FIT_STORAGE_KEY);
    const single = rawSingle ? (JSON.parse(rawSingle) as Partial<FitTabState>) : {};
    const tab: FitTabState = {
      id: 'tab-1',
      fitName: single.fitName ?? 'New Fit',
      shipTypeId: single.shipTypeId ?? 17715,
      items: single.items ?? [],
      skillMode: single.skillMode ?? 'character',
      priceRegionId: single.priceRegionId ?? 10000002
    };
    return { tabs: [tab], activeId: tab.id };
  } catch {
    const fallback: FitTabState = {
      id: 'tab-1',
      fitName: 'New Fit',
      shipTypeId: 17715,
      items: [],
      skillMode: 'character',
      priceRegionId: 10000002
    };
    return { tabs: [fallback], activeId: fallback.id };
  }
}

export function ShipFitterModule({ activeCharacterId, incomingClipboard }: ModuleProps) {
  const { characters } = useAccounts();
  const [selectedCharId, setSelectedCharId] = useSyncedPilot();
  useEffect(() => {
    if (selectedCharId === null && activeCharacterId !== null) {
      setSelectedCharId(activeCharacterId);
    } else if (
      selectedCharId !== null &&
      characters.length > 0 &&
      !characters.some((c) => c.characterId === selectedCharId)
    ) {
      setSelectedCharId(activeCharacterId ?? characters[0].characterId);
    }
  }, [activeCharacterId, characters, selectedCharId]);
  const effectiveCharId = selectedCharId ?? activeCharacterId ?? characters[0]?.characterId ?? null;
  const selectedPilotName =
    characters.find((c) => c.characterId === effectiveCharId)?.characterName ?? null;
  const initialWorkspace = useMemo(() => loadInitialTabs(), []);
  const [fitTabs, setFitTabs] = useState<FitTabState[]>(initialWorkspace.tabs);
  const [activeTabId, setActiveTabId] = useState<string>(initialWorkspace.activeId);
  const activeTab = useMemo(
    () => fitTabs.find((t) => t.id === activeTabId) ?? fitTabs[0],
    [fitTabs, activeTabId]
  );

  const [fitName, setFitName] = useState(activeTab.fitName);
  const [shipTypeId, setShipTypeId] = useState<number>(activeTab.shipTypeId);
  const [items, setItems] = useState<FittingSlotItem[]>(activeTab.items);
  const [rawStats, setRawStats] = useState<FittingStatsDto | null>(null);
  const [rawBaselineStats, setRawBaselineStats] = useState<FittingStatsDto | null>(null);
  const [pushingFitId, setPushingFitId] = useState<number | string | null>(null);
  const [t3dMode, setT3dMode] = useState<'defense' | 'travel' | 'sniper'>('defense');
  const T3D_TYPE_IDS = useMemo(() => new Set([34317, 34562, 34828, 35683]), []);
  const isT3D = T3D_TYPE_IDS.has(shipTypeId);

  const stats = useMemo<FittingStatsDto | null>(
    () => applyT3dMode(rawStats, isT3D, t3dMode),
    [rawStats, isT3D, t3dMode]
  );
  const baselineStats = useMemo<FittingStatsDto | null>(
    () => applyT3dMode(rawBaselineStats, isT3D, t3dMode),
    [rawBaselineStats, isT3D, t3dMode]
  );
  const isSimLoading = stats === null;
  const [savedFits, setSavedFits] = useState<SavedFittingRow[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [skillMode, setSkillMode] = useState<'character' | '0' | '1' | '2' | '3' | '4' | '5'>(
    activeTab.skillMode
  );
  const [priceRegionId, setPriceRegionId] = useState<number>(activeTab.priceRegionId);
  const [simImplants, setSimImplants] = useState<FittingImplantInfoDto[]>([]);
  const [implantModalOpen, setImplantModalOpen] = useState(false);
  const [implantQuery, setImplantQuery] = useState('');
  const [implantHits, setImplantHits] = useState<InvTypeRow[]>([]);

  const [skillsModalOpen, setSkillsModalOpen] = useState(false);
  const [buyAllOpen, setBuyAllOpen] = useState(false);
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveScope, setSaveScope] = useState<FittingScope>('character');
  const [saveOwnerLabel, setSaveOwnerLabel] = useState('');
  const [saveLabel, setSaveLabel] = useState<string>('DPS');
  const [saveDescription, setSaveDescription] = useState('');
  const [fitScopeFilter, setFitScopeFilter] = useState<FittingScopeFilter>('all');
  const [pendingDeleteFit, setPendingDeleteFit] = useState<SavedFittingRow | null>(null);
  const [pilotClones, setPilotClones] = useState<PilotClonesForFittingDto | null>(null);
  const [clonesLoading, setClonesLoading] = useState(false);
  const [cloneMode, setCloneMode] = useState<'none' | 'active' | 'custom' | `jump:${number}`>('active');
  const [pendingEftRaw, setPendingEftRaw] = useState<string | null>(null);
  const [pendingShipSelect, setPendingShipSelect] = useState<{
    shipTypeId: number;
    fitName: string;
    items: FittingSlotItem[];
    label: string;
  } | null>(null);
  const [stripConfirmOpen, setStripConfirmOpen] = useState(false);
  const [hullSubTab, setHullSubTab] = useState<'new' | 'saved'>('new');
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareTabStats, setCompareTabStats] = useState<Array<{ tabId: string; fitName: string; stats: FittingStatsDto }>>([]);
  const [bonusOpen, setBonusOpen] = useState(false);

  // Keep active tab synced in fitTabs & localStorage
  useEffect(() => {
    setFitTabs((prev) => {
      const next = prev.map((t) =>
        t.id === activeTabId
          ? { ...t, fitName, shipTypeId, items, skillMode, priceRegionId }
          : t
      );
      try {
        localStorage.setItem(FIT_TABS_STORAGE_KEY, JSON.stringify({ tabs: next, activeId: activeTabId }));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, [activeTabId, fitName, shipTypeId, items, skillMode, priceRegionId]);

  const switchFitTab = (tabId: string) => {
    if (tabId === activeTabId) return;
    const nextTab = fitTabs.find((t) => t.id === tabId);
    if (!nextTab) return;
    setActiveTabId(nextTab.id);
    setFitName(nextTab.fitName);
    setShipTypeId(nextTab.shipTypeId);
    setItems(nextTab.items);
    setSkillMode(nextTab.skillMode);
    setPriceRegionId(nextTab.priceRegionId);
  };

  const addNewFitTab = () => {
    if (fitTabs.length >= MAX_FIT_TABS) return;
    const newId = `tab-${Date.now()}`;
    const newTab: FitTabState = {
      id: newId,
      fitName: `New Fit ${fitTabs.length + 1}`,
      shipTypeId,
      items: [],
      skillMode,
      priceRegionId
    };
    setFitTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setFitName(newTab.fitName);
    setShipTypeId(newTab.shipTypeId);
    setItems([]);
  };

  const closeFitTab = (tabId: string) => {
    if (fitTabs.length <= 1) return;
    const remaining = fitTabs.filter((t) => t.id !== tabId);
    setFitTabs(remaining);
    if (tabId === activeTabId) {
      const fallback = remaining[0];
      setActiveTabId(fallback.id);
      setFitName(fallback.fitName);
      setShipTypeId(fallback.shipTypeId);
      setItems(fallback.items);
      setSkillMode(fallback.skillMode);
      setPriceRegionId(fallback.priceRegionId);
    }
  };

  const loadPilotClones = useCallback(
    async (forceRefresh = false) => {
      if (!effectiveCharId) {
        setPilotClones(null);
        return;
      }
      setClonesLoading(true);
      try {
        const res = await window.eveLens.fitting.getPilotClones(effectiveCharId, forceRefresh);
        setPilotClones(res);
        setCloneMode((prev) => {
          if (!prev.startsWith('jump:')) return prev;
          const jcId = Number(prev.slice(5));
          return res.jumpClones.some((jc) => jc.jumpCloneId === jcId) ? prev : 'active';
        });
      } catch {
        // leave prior clone state if offline
      } finally {
        setClonesLoading(false);
      }
    },
    [effectiveCharId]
  );

  useEffect(() => {
    void loadPilotClones(false);
  }, [loadPilotClones]);

  const effectiveImplantDetails = useMemo<FittingImplantInfoDto[]>(() => {
    if (cloneMode === 'none') return [];
    if (cloneMode === 'custom') {
      return simImplants;
    }
    if (cloneMode === 'active') {
      return pilotClones?.activeImplants ?? [];
    }
    if (cloneMode.startsWith('jump:')) {
      const jcId = Number(cloneMode.slice(5));
      return pilotClones?.jumpClones.find((jc) => jc.jumpCloneId === jcId)?.implants ?? [];
    }
    return [];
  }, [cloneMode, pilotClones, simImplants]);

  const effectiveImplantTypeIds = useMemo(
    () => effectiveImplantDetails.map((i) => i.typeId),
    [effectiveImplantDetails]
  );

  useEffect(() => {
    if (!compareOpen) {
      setCompareTabStats([]);
      return;
    }
    const validTabs = fitTabs.filter((t) => t.shipTypeId > 0);
    if (validTabs.length < 2) {
      setCompareTabStats([]);
      return;
    }
    let cancelled = false;
    void Promise.all(
      validTabs.map(async (t) => {
        const override = t.skillMode === 'character' ? null : Number(t.skillMode);
        const s = await window.eveLens.fitting.simulate(t.shipTypeId, t.items, effectiveCharId, {
          skillOverrideLevel: override,
          implantTypeIds: effectiveImplantTypeIds,
          priceRegionId: t.priceRegionId
        });
        return { tabId: t.id, fitName: t.fitName, stats: s };
      })
    ).then((results) => {
      if (!cancelled) setCompareTabStats(results);
    });
    return () => {
      cancelled = true;
    };
  }, [compareOpen, fitTabs, effectiveCharId, effectiveImplantTypeIds]);
  const [chargePickerTarget, setChargePickerTarget] = useState<{
    slot: FittingSlotItem['slot'];
    indexInSlot: number;
    moduleItem: FittingSlotItem;
    charges: BrowseModuleItem[];
  } | null>(null);

  const [topTab, setTopTab] = useState<TopBrowserTab>('modules');
  const [slotFilter, setSlotFilter] = useState<SlotFilterTab>('all');
  const [hullRestricted, setHullRestricted] = useState(true);
  const [browserQuery, setBrowserQuery] = useState('');
  const [cargoSearchQuery, setCargoSearchQuery] = useState('');
  const [cargoSearchHits, setCargoSearchHits] = useState<Array<{ typeId: number; typeName: string; groupName?: string }>>([]);
  const [browserItems, setBrowserItems] = useState<BrowseModuleItem[]>([]);
  const [hardwareRootOpen, setHardwareRootOpen] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
  const [expandedSubs, setExpandedSubs] = useState<Set<string>>(new Set());
  const [highlightedTypeId, setHighlightedTypeId] = useState<number | null>(null);
  const highlightRowRef = useRef<HTMLDivElement | null>(null);

  const [hullQuery, setHullQuery] = useState('');
  const [hullHits, setHullHits] = useState<InvTypeRow[]>([]);
  const [dragOverSlot, setDragOverSlot] = useState<string | null>(null);

  const loadSaved = useCallback(async () => {
    const list = await window.eveLens.fitting.list(effectiveCharId, 'all');
    setSavedFits(list);
  }, [effectiveCharId]);

  useEffect(() => {
    void loadSaved();
  }, [loadSaved]);

  const filteredSavedFits = useMemo(() => {
    if (fitScopeFilter === 'all') return savedFits;
    return savedFits.filter((f) => (f.scope ?? 'character') === fitScopeFilter);
  }, [savedFits, fitScopeFilter]);

  const recalcSeqRef = useRef(0);
  const hasInitialSimRef = useRef(false);

  const recalc = useCallback(async () => {
    const seq = ++recalcSeqRef.current;
    const override = skillMode === 'character' ? null : Number(skillMode);
    const hasImplants = effectiveImplantTypeIds.length > 0;
    const [s, base] = await Promise.all([
      window.eveLens.fitting.simulate(shipTypeId, items, effectiveCharId, {
        skillOverrideLevel: override,
        implantTypeIds: effectiveImplantTypeIds,
        priceRegionId
      }),
      hasImplants
        ? window.eveLens.fitting.simulate(shipTypeId, items, effectiveCharId, {
            skillOverrideLevel: override,
            implantTypeIds: [],
            priceRegionId
          })
        : Promise.resolve(null)
    ]);
    if (seq === recalcSeqRef.current) {
      hasInitialSimRef.current = true;
      setRawStats(s);
      setRawBaselineStats(base);
    }
  }, [shipTypeId, items, effectiveCharId, skillMode, effectiveImplantTypeIds, priceRegionId]);

  useEffect(() => {
    const delayMs = hasInitialSimRef.current ? 150 : 0;
    const t = setTimeout(() => {
      void recalc();
    }, delayMs);
    return () => clearTimeout(t);
  }, [recalc]);

  const chargeFilterKey = useMemo(
    () =>
      topTab === 'charges' && hullRestricted
        ? items
            .filter((i) => i.slot !== 'cargo' && i.slot !== 'drone')
            .map((i) => i.typeId)
            .join(',')
        : '',
    [topTab, hullRestricted, items]
  );

  const setDragOverSlotSafe = useCallback((id: string | null) => {
    setDragOverSlot((prev) => (prev === id ? prev : id));
  }, []);

  const handleSlotDragLeave = useCallback((e: React.DragEvent) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    setDragOverSlot((prev) => (prev === null ? prev : null));
  }, []);

  // Expand all tree ancestors (category, module group, optional size, meta tier) for items
  const expandTreePathsForItems = useCallback((matches: BrowseModuleItem[]) => {
    if (matches.length === 0) return;
    const cats = new Set<string>();
    const subs = new Set<string>();
    for (const m of matches) {
      const cat = m.eveCategory || 'Special Equipment';
      const sub = m.subCategory || m.groupName;
      const meta = m.metaTier || 'Tech I';
      const subKey = `${cat}::${sub}`;
      cats.add(cat);
      subs.add(subKey);
      if (m.sizeTier) {
        const sizeKey = `${subKey}::${m.sizeTier}`;
        subs.add(sizeKey);
        subs.add(`${sizeKey}::${meta}`);
      } else {
        subs.add(`${subKey}::${meta}`);
      }
    }
    setHardwareRootOpen(true);
    setExpandedGroups((prev) => new Set([...prev, ...cats]));
    setExpandedSubs((prev) => new Set([...prev, ...subs]));
  }, []);

  useEffect(() => {
    if (topTab === 'hulls' || topTab === 'cargo') return;
    let cancelled = false;
    const queryTab = topTab === 'charges' ? 'charge' : slotFilter;
    const fittedIds = chargeFilterKey ? chargeFilterKey.split(',').map(Number) : undefined;
    void window.eveLens.fitting
      .browseModules(queryTab, browserQuery, shipTypeId, hullRestricted, fittedIds)
      .then((list) => {
        if (cancelled) return;
        setBrowserItems(list);
        if (browserQuery.trim().length >= 2) {
          expandTreePathsForItems(list);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [topTab, slotFilter, browserQuery, shipTypeId, hullRestricted, chargeFilterKey, expandTreePathsForItems]);

  // Expand & scroll to highlighted module when "Find in Browser" is clicked
  useEffect(() => {
    if (!highlightedTypeId) return;
    const match = browserItems.find((i) => i.typeId === highlightedTypeId);
    if (!match) return;
    expandTreePathsForItems([match]);
    requestAnimationFrame(() => {
      highlightRowRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
  }, [highlightedTypeId, browserItems, expandTreePathsForItems]);

  // 4-level tree under Hardware: Top Category -> Module Group -> (Optional Size Tier) -> Meta Tier -> Leaf Items
  const groupedBrowser = useMemo(() => {
    const SIZE_ORDER = [
      'Micro',
      '1MN',
      '5MN',
      'Small',
      'Light',
      '10MN',
      '50MN',
      '100mm',
      '200mm',
      'Medium',
      '100MN',
      '500MN',
      '400mm',
      '800mm',
      'Large',
      'Heavy',
      '1600mm',
      'X-Large',
      'Extra Large',
      '10000MN',
      '50000MN',
      '25000mm',
      'Capital',
      'Sentry',
      'Support'
    ];
    const META_ORDER = [
      'Tech I',
      'Tech II',
      'Storyline',
      'Faction',
      'Deadspace',
      'Officer',
      'Tech III',
      'Abyssal'
    ];

    const catMap = new Map<string, Map<string, BrowseModuleItem[]>>();
    for (const it of browserItems) {
      const cat = it.eveCategory || 'Special Equipment';
      const subName = it.subCategory || it.groupName;
      let subMap = catMap.get(cat);
      if (!subMap) {
        subMap = new Map();
        catMap.set(cat, subMap);
      }
      const arr = subMap.get(subName) ?? [];
      arr.push(it);
      subMap.set(subName, arr);
    }

    const buildMetaNodes = (list: BrowseModuleItem[]) => {
      const metaMap = new Map<string, BrowseModuleItem[]>();
      for (const it of list) {
        const m = it.metaTier && META_ORDER.includes(it.metaTier) ? it.metaTier : 'Tech I';
        const arr = metaMap.get(m) ?? [];
        arr.push(it);
        metaMap.set(m, arr);
      }
      return Array.from(metaMap.entries())
        .sort((a, b) => {
          const ia = META_ORDER.indexOf(a[0]);
          const ib = META_ORDER.indexOf(b[0]);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        })
        .map(([meta, items]) => ({
          meta,
          items: [...items].sort((a, b) => a.typeName.localeCompare(b.typeName))
        }));
    };

    return Array.from(catMap.entries())
      .sort((a, b) => {
        if (a[0] === 'Structure Equipment' && b[0] !== 'Structure Equipment') return 1;
        if (b[0] === 'Structure Equipment' && a[0] !== 'Structure Equipment') return -1;
        return a[0].localeCompare(b[0]);
      })
      .map(([cat, subMap]) => {
        const subs = Array.from(subMap.entries())
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([subName, subItems]) => {
            const hasSizes = subItems.some((it) => Boolean(it.sizeTier));
            if (!hasSizes) {
              return {
                subName,
                totalCount: subItems.length,
                sizeNodes: null,
                metaNodes: buildMetaNodes(subItems)
              };
            }
            const sizeMap = new Map<string, BrowseModuleItem[]>();
            for (const it of subItems) {
              const sz = it.sizeTier ?? 'Other';
              const arr = sizeMap.get(sz) ?? [];
              arr.push(it);
              sizeMap.set(sz, arr);
            }
            const sizeNodes = Array.from(sizeMap.entries())
              .sort((a, b) => {
                const ia = SIZE_ORDER.indexOf(a[0]);
                const ib = SIZE_ORDER.indexOf(b[0]);
                return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a[0].localeCompare(b[0]);
              })
              .map(([size, sItems]) => ({
                size,
                totalCount: sItems.length,
                metaNodes: buildMetaNodes(sItems)
              }));
            return {
              subName,
              totalCount: subItems.length,
              sizeNodes,
              metaNodes: null
            };
          });
        return {
          cat,
          totalCount: subs.reduce((s, g) => s + g.totalCount, 0),
          subs
        };
      });
  }, [browserItems]);

  const executeImportEft = useCallback(async (raw: string) => {
    const engineParsed = await window.eveLens.fitting.parseEft(raw);
    if (engineParsed) {
      setFitName(engineParsed.fitName);
      setShipTypeId(engineParsed.shipTypeId);
      setItems(engineParsed.items);
      setStatusMsg(`Imported ${engineParsed.shipName} (${engineParsed.fitName}).`);
      return;
    }

    const parsed = parseEveClipboard(raw);
    if (parsed.format !== 'eft') return;

    const allNames = [
      parsed.shipName,
      ...parsed.lines.map((l) => l.name),
      ...parsed.lines.map((l) => l.charge).filter((c): c is string => Boolean(c))
    ];
    const lookup = await window.eveLens.sde.lookupTypesByNames(allNames);
    const ship = lookup[parsed.shipName.toLowerCase()];
    if (!ship) {
      setStatusMsg(`Ship "${parsed.shipName}" not found in local SDE.`);
      return;
    }

    const resolvedItems: FittingSlotItem[] = [];
    for (const line of parsed.lines) {
      const mod = lookup[line.name.toLowerCase()];
      if (!mod) continue;
      const chargeType = line.charge ? lookup[line.charge.toLowerCase()] : undefined;
      const g = mod.groupName?.toLowerCase() ?? '';
      const slot: FittingSlotItem['slot'] = line.quantity
        ? mod.categoryId === 18
          ? 'drone'
          : 'cargo'
        : g.includes('rig')
          ? 'rig'
          : g.includes('subsystem')
            ? 'subsystem'
            : g.includes('shield') ||
                g.includes('propulsion') ||
                g.includes('afterburner') ||
                g.includes('microwarp') ||
                g.includes('sensor') ||
                g.includes('cap')
              ? 'mid'
              : g.includes('armor') ||
                  g.includes('damage control') ||
                  g.includes('ballistic') ||
                  g.includes('gyrostabilizer') ||
                  g.includes('heat sink') ||
                  g.includes('drone damage')
                ? 'low'
                : 'high';
      resolvedItems.push({
        typeId: mod.typeId,
        typeName: mod.typeName,
        slot,
        quantity: line.quantity ?? 1,
        offline: line.offline,
        activeCount: slot === 'drone' ? 0 : undefined,
        chargeTypeId: chargeType?.typeId,
        chargeName: chargeType?.typeName
      });
    }

    setFitName(parsed.fitName);
    setShipTypeId(ship.typeId);
    setItems(resolvedItems);
    setStatusMsg(`Imported ${parsed.shipName} (${parsed.fitName}).`);
  }, []);

  const importEft = useCallback(
    async (raw: string) => {
      const parsed = parseEveClipboard(raw);
      if (parsed.format !== 'eft') {
        setStatusMsg('Clipboard does not contain a valid EFT fitting.');
        return;
      }
      if (items.length > 0) {
        setPendingEftRaw(raw);
        return;
      }
      await executeImportEft(raw);
    },
    [items.length, executeImportEft]
  );

  useEffect(() => {
    if (incomingClipboard && incomingClipboard.format === 'eft') {
      void importEft(incomingClipboard.raw);
    }
  }, [incomingClipboard, importEft]);

  const exportEftText = () => {
    const shipTitle = stats?.shipName ?? 'Ship';
    const lines = [`[${shipTitle}, ${fitName}]`];
    for (const slot of ['low', 'mid', 'high', 'rig', 'subsystem'] as const) {
      for (const it of items.filter((i) => i.slot === slot)) {
        const chargePart = it.chargeName ? `, ${it.chargeName}` : '';
        lines.push(`${it.typeName}${chargePart}${it.offline ? ' /OFFLINE' : ''}`);
      }
      lines.push('');
    }
    for (const dr of items.filter((i) => i.slot === 'drone')) {
      lines.push(`${dr.typeName} x${dr.quantity}`);
    }
    if (items.some((i) => i.slot === 'cargo')) {
      lines.push('');
      for (const cg of items.filter((i) => i.slot === 'cargo')) {
        lines.push(`${cg.typeName} x${cg.quantity}`);
      }
    }
    return lines.join('\n').trim();
  };

  const handleCopyEft = async () => {
    await window.eveLens.clipboard.writeText(exportEftText());
    setStatusMsg('Copied EFT fitting to clipboard.');
  };

  const handleSaveLocal = async () => {
    const desc = saveDescription.trim() ? `[${saveLabel}] ${saveDescription.trim()}` : `[${saveLabel}]`;
    const list = await window.eveLens.fitting.save({
      characterId: saveScope === 'character' ? effectiveCharId : null,
      scope: saveScope,
      ownerLabel: saveScope === 'character' ? '' : saveOwnerLabel.trim(),
      name: fitName,
      shipTypeId,
      description: desc,
      eftText: exportEftText(),
      items
    });
    setSavedFits(list);
    setSaveModalOpen(false);
    setSaveOwnerLabel('');
    setStatusMsg(`Saved "${fitName}" [${saveScope.toUpperCase()} · ${saveLabel}] to local SQLite.`);
  };

  const resolveSlotEntries = useCallback(
    (sourceItems: FittingSlotItem[], slot: FittingSlotItem['slot'], maxSlots: number) => {
      const result: Array<{ item: FittingSlotItem; globalIdx: number } | undefined> = [];
      const overflow: Array<{ item: FittingSlotItem; globalIdx: number }> = [];
      const unindexed: Array<{ item: FittingSlotItem; globalIdx: number }> = [];
      sourceItems.forEach((item, globalIdx) => {
        if (item.slot !== slot) return;
        if (item.slotIndex !== undefined && item.slotIndex >= 0 && !result[item.slotIndex]) {
          result[item.slotIndex] = { item, globalIdx };
        } else {
          unindexed.push({ item, globalIdx });
        }
      });
      let cursor = 0;
      for (const entry of unindexed) {
        while (result[cursor]) cursor++;
        if (cursor < Math.max(maxSlots, 8)) {
          result[cursor] = entry;
          cursor++;
        } else {
          overflow.push(entry);
        }
      }
      for (const entry of overflow) {
        result.push(entry);
      }
      return result;
    },
    []
  );

  const highCount = stats?.highSlots ?? 4;
  const midCount = stats?.midSlots ?? 4;
  const lowCount = stats?.lowSlots ?? 4;
  const rigCount = stats?.rigSlots ?? 3;
  const subsystemCount = stats?.subsystemSlots ?? 0;

  const highEntries = useMemo(() => resolveSlotEntries(items, 'high', highCount), [items, highCount, resolveSlotEntries]);
  const midEntries = useMemo(() => resolveSlotEntries(items, 'mid', midCount), [items, midCount, resolveSlotEntries]);
  const lowEntries = useMemo(() => resolveSlotEntries(items, 'low', lowCount), [items, lowCount, resolveSlotEntries]);
  const rigEntries = useMemo(() => resolveSlotEntries(items, 'rig', rigCount), [items, rigCount, resolveSlotEntries]);
  const subEntries = useMemo(() => resolveSlotEntries(items, 'subsystem', subsystemCount), [items, subsystemCount, resolveSlotEntries]);

  const getEntriesForSlot = useCallback(
    (sourceItems: FittingSlotItem[], slot: FittingSlotItem['slot']) => {
      const cap =
        slot === 'high'
          ? highCount
          : slot === 'mid'
            ? midCount
            : slot === 'low'
              ? lowCount
              : slot === 'rig'
                ? rigCount
                : subsystemCount;
      return resolveSlotEntries(sourceItems, slot, cap);
    },
    [highCount, midCount, lowCount, rigCount, subsystemCount, resolveSlotEntries]
  );

  const fitItemToSlot = (
    mod: { typeId: number; typeName: string },
    targetSlot: FittingSlotItem['slot'],
    replaceIndex?: number,
    cargoQty = 1
  ) => {
    const maxMap: Record<'high' | 'mid' | 'low' | 'rig', number> = {
      high: stats?.highSlots ?? 4,
      mid: stats?.midSlots ?? 4,
      low: stats?.lowSlots ?? 4,
      rig: stats?.rigSlots ?? 3
    };

    if (targetSlot === 'drone' || targetSlot === 'cargo') {
      const addQty = targetSlot === 'drone' ? 1 : Math.max(1, cargoQty);
      setItems((prev) => {
        const existing = prev.find((i) => i.slot === targetSlot && i.typeId === mod.typeId);
        if (existing) {
          return prev.map((i) => (i === existing ? { ...i, quantity: i.quantity + addQty } : i));
        }
        return [
          ...prev,
          {
            typeId: mod.typeId,
            typeName: mod.typeName,
            slot: targetSlot,
            quantity: addQty,
            activeCount: targetSlot === 'drone' ? 0 : undefined
          }
        ];
      });
      return;
    }

    const entries = getEntriesForSlot(items, targetSlot);
    const maxForSlot = targetSlot in maxMap ? maxMap[targetSlot as keyof typeof maxMap] : 8;

    if (replaceIndex !== undefined && entries[replaceIndex]) {
      const targetItem = entries[replaceIndex]!.item;
      setItems((prev) =>
        prev.map((i) =>
          i === targetItem
            ? {
                ...i,
                typeId: mod.typeId,
                typeName: mod.typeName,
                slotIndex: replaceIndex,
                chargeTypeId: undefined,
                chargeName: undefined
              }
            : i
        )
      );
      return;
    }

    let assignIndex = replaceIndex;
    if (assignIndex === undefined) {
      for (let idx = 0; idx < maxForSlot; idx++) {
        if (!entries[idx]) {
          assignIndex = idx;
          break;
        }
      }
    }

    if (assignIndex === undefined || assignIndex >= maxForSlot) {
      setStatusMsg(`No free ${targetSlot.toUpperCase()} slots remaining (${maxForSlot}/${maxForSlot}).`);
      return;
    }

    setItems((prev) => [
      ...prev,
      { typeId: mod.typeId, typeName: mod.typeName, slot: targetSlot, slotIndex: assignIndex, quantity: 1 }
    ]);
  };

  const loadChargeIntoSlot = (
    charge: { typeId: number; typeName: string },
    targetSlot: FittingSlotItem['slot'],
    indexInSlot?: number
  ) => {
    if (indexInSlot === undefined) return;
    const targetItem = getEntriesForSlot(items, targetSlot)[indexInSlot]?.item;
    if (!targetItem) {
      setStatusMsg('Fit a module in that slot before loading ammo/charges.');
      return;
    }
    setItems((prev) =>
      prev.map((i) =>
        i === targetItem ? { ...i, chargeTypeId: charge.typeId, chargeName: charge.typeName } : i
      )
    );
    setStatusMsg(`Loaded ${charge.typeName} into ${targetItem.typeName}.`);
  };

  const loadChargeIntoRack = async (charge: { typeId: number; typeName: string }) => {
    const fittedMods = items.filter((i) => i.slot === 'high' || i.slot === 'mid' || i.slot === 'low');
    const compatibleTypeIds = new Set<number>();
    for (const m of fittedMods) {
      const compat = await window.eveLens.fitting.browseModules('charge', '', shipTypeId, true, [m.typeId]);
      if (compat.some((c) => c.typeId === charge.typeId)) {
        compatibleTypeIds.add(m.typeId);
      }
    }
    if (compatibleTypeIds.size === 0) {
      setStatusMsg(`No fitted module on this ship accepts ${charge.typeName}.`);
      return;
    }
    setItems((prev) =>
      prev.map((i) =>
        compatibleTypeIds.has(i.typeId)
          ? { ...i, chargeTypeId: charge.typeId, chargeName: charge.typeName }
          : i
      )
    );
    setStatusMsg(`Loaded ${charge.typeName} into all compatible modules.`);
  };

  const openChargePicker = async (slot: FittingSlotItem['slot'], indexInSlot: number, mod: FittingSlotItem) => {
    const charges = await window.eveLens.fitting.browseModules('charge', '', shipTypeId, true, [mod.typeId]);
    if (charges.length === 0) {
      setStatusMsg(`${mod.typeName} does not use charges.`);
      return;
    }
    setChargePickerTarget({ slot, indexInSlot, moduleItem: mod, charges });
  };

  // Turning off an active module keeps it online (uses CPU/PG); turning off a passive module offlines it (removes passive stats)
  const toggleSlotOffline = (slot: FittingSlotItem['slot'], indexInSlot: number) => {
    const targetItem = getEntriesForSlot(items, slot)[indexInSlot]?.item;
    if (!targetItem) return;
    setItems((prev) =>
      prev.map((i) =>
        i === targetItem
          ? { ...i, offline: false, inactive: !i.inactive, overheated: !i.inactive ? false : i.overheated }
          : i
      )
    );
  };

  const toggleSlotOverheat = (slot: FittingSlotItem['slot'], indexInSlot: number) => {
    const targetItem = getEntriesForSlot(items, slot)[indexInSlot]?.item;
    if (!targetItem) return;
    setItems((prev) =>
      prev.map((i) =>
        i === targetItem ? { ...i, offline: false, inactive: false, overheated: !i.overheated } : i
      )
    );
  };

  // Cycle module state on click: active -> overheated -> inactive -> active
  const cycleSlotState = (
    slot: FittingSlotItem['slot'],
    indexInSlot: number,
    maxState?: 'offline' | 'online' | 'active' | 'overload'
  ) => {
    if (slot === 'rig') return;
    const targetItem = getEntriesForSlot(items, slot)[indexInSlot]?.item;
    if (!targetItem) return;
    const canOverload = maxState === 'overload';
    setItems((prev) =>
      prev.map((i) => {
        if (i !== targetItem) return i;
        if (i.inactive || i.offline) return { ...i, offline: false, inactive: false, overheated: false };
        if (canOverload && !i.overheated) return { ...i, offline: false, inactive: false, overheated: true };
        return { ...i, offline: false, inactive: true, overheated: false };
      })
    );
  };

  const findModuleInBrowser = (slot: FittingSlotItem['slot'], mod: FittingSlotItem) => {
    setTopTab('modules');
    if (slot === 'high' || slot === 'mid' || slot === 'low' || slot === 'rig' || slot === 'subsystem') {
      setSlotFilter(slot);
    } else {
      setSlotFilter('all');
    }
    setBrowserQuery('');
    setHighlightedTypeId(mod.typeId);
  };

  const removeSlotItem = (slot: FittingSlotItem['slot'], indexInSlot: number) => {
    if (slot === 'drone' || slot === 'cargo') {
      let seen = -1;
      setItems((prev) =>
        prev.filter((i) => {
          if (i.slot !== slot) return true;
          seen += 1;
          return seen !== indexInSlot;
        })
      );
      return;
    }
    const entries = getEntriesForSlot(items, slot);
    const targetItem = entries[indexInSlot]?.item;
    if (!targetItem) return;
    const indexByItem = new Map<FittingSlotItem, number>();
    entries.forEach((e, idx) => {
      if (e && e.item !== targetItem) indexByItem.set(e.item, idx);
    });
    setItems((prev) =>
      prev
        .filter((i) => i !== targetItem)
        .map((i) => (i.slot === slot && i.slotIndex === undefined ? { ...i, slotIndex: indexByItem.get(i) } : i))
    );
  };

  // Allow mixed drone flights (e.g. 1 Vespa + 1 Infiltrator) within max 5 drones & ship bandwidth
  const setDroneActiveCount = (indexInDrones: number, requested: number, perDroneBw: number) => {
    const targetEntry = droneEntries[indexInDrones];
    if (!targetEntry) return;
    const target = targetEntry.item;
    const bwMax = stats?.droneBandwidthMax ?? 0;

    let otherActive = 0;
    let otherBw = 0;
    droneEntries.forEach(({ item: d, globalIdx }, idx) => {
      if (idx === indexInDrones) return;
      const cnt = d.activeCount ?? 0;
      otherActive += cnt;
      otherBw += cnt * (stats?.moduleDetails[globalIdx]?.bandwidth ?? 10);
    });

    const remSlots = Math.max(0, 5 - otherActive);
    const remBwSlots = bwMax > 0 && perDroneBw > 0 ? Math.floor(Math.max(0, bwMax - otherBw) / perDroneBw) : 5;
    const clamped = Math.min(target.quantity, remSlots, remBwSlots, Math.max(0, requested));

    setItems((prev) =>
      prev.map((i) => (i === target ? { ...i, activeCount: clamped } : i))
    );
  };

  const handleSlotDrop = (e: React.DragEvent, targetSlot: FittingSlotItem['slot'], indexInSlot?: number) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverSlotSafe(null);
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (!raw) return;
      const payload = JSON.parse(raw) as {
        typeId: number;
        typeName: string;
        slotKind: 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge' | 'cargo';
        fromSlot?: FittingSlotItem['slot'];
        fromIndex?: number;
      };

      // Move or swap within the same slot rack (preserving every other module's slotIndex)
      if (
        payload.fromSlot &&
        payload.fromSlot === targetSlot &&
        payload.fromIndex !== undefined &&
        indexInSlot !== undefined
      ) {
        if (payload.fromIndex === indexInSlot) return;
        const entries = getEntriesForSlot(items, targetSlot);
        const sourceItem = entries[payload.fromIndex]?.item;
        if (!sourceItem) return;
        const destItem = entries[indexInSlot]?.item;
        const indexByItem = new Map<FittingSlotItem, number>();
        entries.forEach((entry, idx) => {
          if (entry) indexByItem.set(entry.item, idx);
        });
        setItems((prev) =>
          prev.map((it) => {
            if (it === sourceItem) return { ...it, slotIndex: indexInSlot };
            if (destItem && it === destItem) return { ...it, slotIndex: payload.fromIndex };
            if (it.slot === targetSlot && it.slotIndex === undefined) {
              return { ...it, slotIndex: indexByItem.get(it) };
            }
            return it;
          })
        );
        return;
      }

      // Dragging an already-fitted module into Cargo moves it into Cargo (qty 1)
      if (payload.fromSlot && payload.fromIndex !== undefined && targetSlot === 'cargo') {
        const sourceItem = getEntriesForSlot(items, payload.fromSlot)[payload.fromIndex]?.item;
        if (sourceItem) {
          setItems((prev) => {
            const withoutSource = prev.filter((it) => it !== sourceItem);
            const existing = withoutSource.find((it) => it.slot === 'cargo' && it.typeId === sourceItem.typeId);
            if (existing) {
              return withoutSource.map((it) => (it === existing ? { ...it, quantity: it.quantity + 1 } : it));
            }
            return [
              ...withoutSource,
              { typeId: sourceItem.typeId, typeName: sourceItem.typeName, slot: 'cargo', quantity: 1 }
            ];
          });
        }
        return;
      }

      if (payload.slotKind === 'cargo') {
        if (targetSlot === 'cargo') {
          fitItemToSlot({ typeId: payload.typeId, typeName: payload.typeName }, 'cargo', undefined, 1);
        } else {
          setStatusMsg('Boosters, implants, and cargo items belong in Cargo.');
        }
        return;
      }

      if (payload.slotKind === 'charge') {
        if (targetSlot === 'cargo') {
          fitItemToSlot({ typeId: payload.typeId, typeName: payload.typeName }, 'cargo', undefined, 100);
        } else if (targetSlot === 'high' || targetSlot === 'mid' || targetSlot === 'low') {
          loadChargeIntoSlot({ typeId: payload.typeId, typeName: payload.typeName }, targetSlot, indexInSlot);
        } else {
          setStatusMsg('Charges can only be loaded into High, Mid, Low modules or Cargo.');
        }
        return;
      }

      if (payload.slotKind === 'drone' && targetSlot !== 'drone' && targetSlot !== 'cargo') {
        setStatusMsg(`${payload.typeName} belongs in the Drone Bay.`);
        return;
      }

      if (
        (payload.slotKind === 'high' ||
          payload.slotKind === 'mid' ||
          payload.slotKind === 'low' ||
          payload.slotKind === 'rig' ||
          payload.slotKind === 'subsystem') &&
        payload.slotKind !== targetSlot &&
        targetSlot !== 'cargo'
      ) {
        setStatusMsg(`${payload.typeName} belongs in a ${payload.slotKind.toUpperCase()} slot.`);
        return;
      }

      fitItemToSlot({ typeId: payload.typeId, typeName: payload.typeName }, targetSlot, indexInSlot, 1);
    } catch {
      // ignore invalid drag data
    }
  };

  const handleRackAmmoDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOverSlot(null);
    try {
      const raw = e.dataTransfer.getData('application/json');
      if (!raw) return;
      const payload = JSON.parse(raw) as {
        typeId: number;
        typeName: string;
        slotKind: 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge';
        fromSlot?: FittingSlotItem['slot'];
        fromIndex?: number;
      };

      if (payload.slotKind === 'charge') {
        void loadChargeIntoRack({ typeId: payload.typeId, typeName: payload.typeName });
        return;
      }
      fitItemToSlot({ typeId: payload.typeId, typeName: payload.typeName }, payload.slotKind);
    } catch {
      // ignore
    }
  };

  const copySkillPlan = async () => {
    if (!stats?.missingSkills.length) return;
    const lines: string[] = [];
    for (const s of stats.missingSkills) {
      for (let lvl = s.currentLevel + 1; lvl <= s.requiredLevel; lvl++) {
        lines.push(`${s.skillName} ${formatSkillLevelRoman(lvl)}`);
      }
    }
    await window.eveLens.clipboard.writeText(lines.join('\n'));
    setStatusMsg('Copied Skill Plan to clipboard (ready to paste in EVE Skill Plans).');
  };

  const indexedItems = useMemo(() => items.map((item, globalIdx) => ({ item, globalIdx })), [items]);
  const droneEntries = indexedItems.filter((x) => x.item.slot === 'drone');
  const cargoItems = items.filter((i) => i.slot === 'cargo');

  const cpuState = getResourceState(stats?.cpuUsed ?? 0, stats?.cpuMax ?? 0);
  const pgState = getResourceState(stats?.pgUsed ?? 0, stats?.pgMax ?? 0);
  const calState = getResourceState(stats?.calibrationUsed ?? 0, stats?.calibrationMax ?? 400);

  return (
    <div className="flex h-full flex-col gap-3 p-4 overflow-hidden">
      {/* Multi-Fit Workspace Tabs (up to 3 simultaneous fittings) */}
      <div className="flex items-center gap-1.5 px-0.5 text-[11px]">
        {fitTabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => switchFitTab(tab.id)}
              className={`group flex cursor-pointer items-center gap-1.5 border px-2.5 py-1 transition-colors ${
                isActive
                  ? 'border-eve-accent bg-eve-accent-muted/40 font-semibold text-eve-accent'
                  : 'border-eve-border bg-eve-panel/70 text-eve-muted hover:text-eve-text'
              }`}
            >
              <EveIcon path={`types/${tab.shipTypeId}/render?size=32`} size={16} alt={tab.fitName} />
              <span className="max-w-[140px] truncate">{isActive ? fitName : tab.fitName}</span>
              {fitTabs.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeFitTab(tab.id);
                  }}
                  title="Close fitting tab"
                  className="ml-0.5 p-0.5 text-eve-muted hover:bg-eve-danger hover:text-white"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              )}
            </div>
          );
        })}
        {fitTabs.length < MAX_FIT_TABS && (
          <button
            type="button"
            onClick={addNewFitTab}
            title="Open another fitting tab (max 3)"
            className="inline-flex items-center gap-1 border border-dashed border-eve-border px-2 py-1 text-eve-muted hover:border-eve-accent hover:text-eve-accent"
          >
            <Plus className="h-3 w-3" />
            New Tab ({fitTabs.length}/{MAX_FIT_TABS})
          </button>
        )}
      </div>

      {/* Top Toolbar */}
      <div className="photon-panel relative z-30 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Cpu className="h-4 w-4 text-eve-accent" />
          <input
            type="text"
            value={fitName}
            onChange={(e) => setFitName(e.target.value)}
            className="w-40 border border-eve-border bg-eve-bg px-2 py-1 pr-6 text-xs font-semibold text-eve-text focus:border-eve-accent focus:outline-none"
          />

          <select
            value={skillMode}
            onChange={(e) => setSkillMode(e.target.value as typeof skillMode)}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="character">
              {effectiveCharId && selectedPilotName
                ? `Skills: ${selectedPilotName}`
                : effectiveCharId
                  ? 'Skills: Selected Pilot'
                  : 'Skills: All Level 5 (Default)'}
            </option>
            <option value="5">Skills: All Level 5</option>
            <option value="4">Skills: All Level 4</option>
            <option value="3">Skills: All Level 3</option>
            <option value="2">Skills: All Level 2</option>
            <option value="1">Skills: All Level 1</option>
            <option value="0">Skills: All Level 0</option>
          </select>

          <div className="inline-flex items-center gap-1">
            <select
              aria-label="Simulation Clone"
              value={cloneMode}
              onChange={(e) => setCloneMode(e.target.value as typeof cloneMode)}
              title={
                effectiveImplantDetails.length > 0
                  ? effectiveImplantDetails
                      .map((imp) => `${imp.slot !== null ? `S${imp.slot} ` : ''}${imp.name}`)
                      .join('\n')
                  : 'No implants active'
              }
              className="max-w-[260px] border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
            >
              <option value="none">Clone: No Implants</option>
              <option value="active">
                {`Clone: Active (${pilotClones?.activeImplants.length ?? 0} imp)${
                  pilotClones?.activeImplants.length
                    ? ` - ${summarizeCloneImplants(pilotClones.activeImplants)}`
                    : ''
                }`}
              </option>
              {(pilotClones?.jumpClones ?? []).map((jc) => (
                <option key={jc.jumpCloneId} value={`jump:${jc.jumpCloneId}`}>
                  {`Jump: ${jc.name}${jc.locationName ? ` (${jc.locationName})` : ''} (${jc.implants.length} imp)${
                    jc.implants.length ? ` - ${summarizeCloneImplants(jc.implants)}` : ''
                  }`}
                </option>
              ))}
              <option value="custom">
                {`Clone: Custom (${simImplants.length} imp)${
                  simImplants.length
                    ? ` - ${summarizeCloneImplants(simImplants)}`
                    : ''
                }`}
              </option>
            </select>
            {effectiveCharId && (
              <button
                type="button"
                onClick={() => void loadPilotClones(true)}
                disabled={clonesLoading}
                title="Refresh pilot active implants and jump clones from ESI"
                className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:border-eve-accent hover:text-eve-accent disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${clonesLoading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setImplantModalOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent"
          >
            Implants ({effectiveImplantTypeIds.length})
          </button>

          <button
            type="button"
            onClick={() => setSkillsModalOpen(true)}
            className={`inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-semibold ${
              (stats?.missingSkills.length ?? 0) > 0
                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            {(stats?.missingSkills.length ?? 0) > 0 ? (
              <AlertTriangle className="h-3 w-3" />
            ) : (
              <BookOpen className="h-3 w-3" />
            )}
            Missing Skills ({stats?.missingSkills.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setCompareOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent"
          >
            <GitCompareArrows className="h-3 w-3 text-eve-accent" />
            Compare
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => {
              if (items.length > 0) setStripConfirmOpen(true);
            }}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-eve-muted hover:text-eve-text"
          >
            <Trash2 className="h-3 w-3" />
            Strip
          </button>
          <button
            type="button"
            onClick={async () => void importEft(await window.eveLens.clipboard.readText())}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-eve-accent hover:border-eve-accent"
          >
            <ClipboardPaste className="h-3 w-3" />
            Paste EFT
          </button>
          <button
            type="button"
            onClick={() => void handleCopyEft()}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-eve-text hover:border-eve-accent"
          >
            <ClipboardCopy className="h-3 w-3" />
            Copy EFT
          </button>
          <button
            type="button"
            onClick={() => {
              const eft = exportEftText();
              window.dispatchEvent(new CustomEvent('eveLens:sendToSkillPlanner', { detail: eft }));
            }}
            className="inline-flex items-center gap-1 border border-sky-500/50 bg-sky-500/15 px-2 py-1 font-semibold text-sky-300 hover:border-sky-400"
            title="Send current fit to Skill Planner"
          >
            <BookOpen className="h-3 w-3" />
            Send to Skill Planner
          </button>
          <button
            type="button"
            onClick={() => setBuyAllOpen(true)}
            className="inline-flex items-center gap-1 border border-emerald-500/50 bg-emerald-500/15 px-2 py-1 font-semibold text-emerald-300 hover:border-emerald-400"
          >
            <ShoppingCart className="h-3 w-3" />
            Buy All
          </button>
          <button
            type="button"
            onClick={() => setSaveModalOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-1 font-semibold text-eve-accent"
          >
            <Save className="h-3 w-3" />
            Save
          </button>
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setSelectedCharId}
            label="Pilot"
          />
          {effectiveCharId && (
            <>
              <button
                type="button"
                onClick={async () => {
                  const list = await window.eveLens.fitting.syncFromEsi(effectiveCharId);
                  setSavedFits(list);
                  setStatusMsg(`Synced ${list.length} fittings from ESI.`);
                }}
                title="Download saved fittings from your character's EVE Online ESI account"
                className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-eve-text hover:border-eve-accent"
              >
                <Download className="h-3 w-3" />
                Pull ESI
              </button>
              <button
                type="button"
                onClick={async () => {
                  await window.eveLens.fitting.pushToEsi(effectiveCharId, {
                    name: fitName,
                    shipTypeId,
                    description: 'Created in New Eden Lens',
                    items
                  });
                  setStatusMsg('Pushed fitting to EVE client.');
                }}
                title="Upload this fitting to your character's in-game EVE Online fittings via ESI"
                className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-eve-text hover:border-eve-accent"
              >
                <Upload className="h-3 w-3" />
                Push to EVE
              </button>
            </>
          )}
        </div>
      </div>

      {cloneMode !== 'none' && (
        <div
          aria-label="Active Clone Implants"
          className="photon-panel relative z-20 flex flex-wrap items-center gap-1.5 px-3 py-1.5 text-[10px]"
        >
          <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wider text-eve-muted">
            <Cpu className="h-3 w-3 shrink-0 text-eve-accent" />
            {cloneMode === 'active'
              ? 'Active Clone'
              : cloneMode === 'custom'
                ? 'Custom Implants'
                : `Jump: ${
                    pilotClones?.jumpClones.find((jc) => `jump:${jc.jumpCloneId}` === cloneMode)?.name ?? 'Clone'
                  }`}
            :
          </span>
          {effectiveImplantDetails.length === 0 ? (
            <span className="text-eve-muted">No implants installed</span>
          ) : (
            effectiveImplantDetails.map((imp) => {
              const summaryLines = [
                `${imp.slot !== null ? `Slot S${imp.slot} · ` : ''}${imp.name}`,
                ...(imp.effects ?? []),
                ...(imp.description ? [imp.description] : [])
              ];
              return (
                <div key={imp.typeId} className="group relative">
                  <span
                    title={summaryLines.join('\n')}
                    className="inline-flex cursor-default items-center gap-1 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-eve-text group-hover:border-eve-accent"
                  >
                    {imp.slot !== null && (
                      <span className="font-mono font-semibold text-eve-accent">S{imp.slot}</span>
                    )}
                    <span>{imp.name}</span>
                  </span>
                  <div className="pointer-events-none absolute left-0 top-full z-50 mt-1 hidden w-72 border border-eve-border-strong bg-eve-panel p-2.5 text-left shadow-2xl group-hover:block">
                    <div className="flex items-center justify-between gap-2 border-b border-eve-border pb-1">
                      <span className="text-[11px] font-semibold text-eve-text">{imp.name}</span>
                      {imp.slot !== null && (
                        <span className="shrink-0 font-mono text-[10px] font-semibold text-eve-accent">
                          Slot {imp.slot}
                        </span>
                      )}
                    </div>
                    {imp.effects && imp.effects.length > 0 && (
                      <ul className="mt-1.5 space-y-0.5 text-[11px] text-emerald-300">
                        {imp.effects.map((eff, idx) => (
                          <li key={idx}>• {eff}</li>
                        ))}
                      </ul>
                    )}
                    {imp.description ? (
                      <p className="mt-1.5 text-[10px] leading-relaxed text-eve-muted">
                        {imp.description}
                      </p>
                    ) : (!imp.effects || imp.effects.length === 0) && (
                      <p className="mt-1.5 text-[10px] text-eve-muted">Active in simulated clone</p>
                    )}
                  </div>
                </div>
              );
            })
          )}
          <button
            type="button"
            onClick={() => setImplantModalOpen(true)}
            className="ml-auto border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:border-eve-accent hover:text-eve-text"
          >
            Edit
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-between border border-eve-accent/40 bg-eve-accent-muted/30 px-3 py-1 text-[11px] text-eve-accent"
        >
          <span>{statusMsg}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 3-Pane EveWorkbench-Style Layout (Wide Center Wheel) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-[290px_1fr_300px]">
        {/* LEFT PANE: Hardware & Hull Browser */}
        <div className="photon-panel flex min-h-0 flex-col">
          <div className="grid grid-cols-4 border-b border-eve-border bg-eve-panel text-[11px] font-semibold">
            {(
              [
                ['hulls', 'Hulls & Fits'],
                ['modules', 'Modules'],
                ['charges', 'Charges'],
                ['cargo', 'Cargo']
              ] as Array<[TopBrowserTab, string]>
            ).map(([tId, label]) => (
              <button
                key={tId}
                type="button"
                onClick={() => setTopTab(tId)}
                className={`border-b-2 py-2 text-center transition-colors ${
                  topTab === tId
                    ? 'border-eve-accent bg-eve-accent-muted/25 text-eve-accent'
                    : 'border-transparent text-eve-muted hover:text-eve-text'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {topTab === 'cargo' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 text-xs">
              <input
                type="text"
                value={cargoSearchQuery}
                onChange={async (e) => {
                  const q = e.target.value;
                  setCargoSearchQuery(q);
                  if (q.trim().length < 2) {
                    setCargoSearchHits([]);
                    return;
                  }
                  const hits = await window.eveLens.sde.searchTypes(q.trim(), 25);
                  setCargoSearchHits(
                    hits.map((h) => ({ typeId: h.typeId, typeName: h.typeName }))
                  );
                }}
                placeholder="Search drugs, implants, refits, any item..."
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
              <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
                {cargoSearchHits.length === 0 ? (
                  <p className="py-4 text-center text-[11px] text-eve-muted">
                    Type at least 2 characters to search any EVE item (drugs, implants, deployables, refits) to add to Cargo.
                  </p>
                ) : (
                  cargoSearchHits.map((it) => (
                    <div
                      key={it.typeId}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData(
                          'application/json',
                          JSON.stringify({
                            typeId: it.typeId,
                            typeName: it.typeName,
                            slotKind: 'charge'
                          })
                        );
                      }}
                      className="flex cursor-grab items-center justify-between gap-2 border border-eve-border/60 bg-eve-bg/60 px-2 py-1 hover:border-eve-accent active:cursor-grabbing"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <EveIcon path={`types/${it.typeId}/icon?size=32`} size={18} alt={it.typeName} />
                        <span className="truncate text-[11px] text-eve-text">{it.typeName}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => fitItemToSlot({ typeId: it.typeId, typeName: it.typeName }, 'cargo')}
                        className="shrink-0 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                      >
                        + Cargo
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : topTab === 'hulls' ? (
            <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 text-xs">
              <div className="grid grid-cols-2 gap-1 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setHullSubTab('new')}
                  className={`border py-1.5 ${
                    hullSubTab === 'new'
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  New Ship
                </button>
                <button
                  type="button"
                  onClick={() => setHullSubTab('saved')}
                  className={`border py-1.5 ${
                    hullSubTab === 'saved'
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  Saved Fits ({savedFits.length})
                </button>
              </div>

              {hullSubTab === 'new' ? (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-eve-muted" />
                    <input
                      type="text"
                      value={hullQuery}
                      onChange={async (e) => {
                        const q = e.target.value;
                        setHullQuery(q);
                        if (q.length >= 2) {
                          const hits = await window.eveLens.sde.searchTypes(q, 24);
                          setHullHits(hits.filter((h) => h.categoryId === 6).slice(0, 15));
                        } else {
                          setHullHits([]);
                        }
                      }}
                      placeholder="Search ship hull (e.g. Thrasher, Gila)..."
                      className="w-full border border-eve-border bg-eve-bg py-1 pl-7 pr-7 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                    />
                  </div>

                  <div className="flex-1 divide-y divide-eve-border/40 overflow-y-auto border border-eve-border bg-eve-bg/60">
                    {hullHits.length === 0 ? (
                      <div className="p-4 text-center text-[11px] text-eve-muted">
                        Type at least 2 characters to search EVE ship hulls.
                      </div>
                    ) : (
                      hullHits.map((h) => (
                        <button
                          key={h.typeId}
                          type="button"
                          onClick={() => {
                            if (items.length > 0) {
                              setPendingShipSelect({
                                shipTypeId: h.typeId,
                                fitName: `${h.typeName} Fit`,
                                items: [],
                                label: h.typeName
                              });
                            } else {
                              setShipTypeId(h.typeId);
                              setItems([]);
                              setFitName(`${h.typeName} Fit`);
                            }
                            setHullQuery('');
                            setHullHits([]);
                          }}
                          className="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-eve-accent-muted"
                        >
                          <EveIcon path={`types/${h.typeId}/render?size=64`} size={26} alt={h.typeName} />
                          <span className="truncate text-xs text-eve-text">{h.typeName}</span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="flex flex-1 flex-col gap-1.5 overflow-hidden">
                  <div className="grid grid-cols-4 gap-1 text-[10px] font-semibold uppercase">
                    {(
                      [
                        ['all', `All (${savedFits.length})`],
                        [
                          'character',
                          `Char (${savedFits.filter((f) => (f.scope ?? 'character') === 'character').length})`
                        ],
                        [
                          'corporation',
                          `Corp (${savedFits.filter((f) => f.scope === 'corporation').length})`
                        ],
                        [
                          'alliance',
                          `Ally (${savedFits.filter((f) => f.scope === 'alliance').length})`
                        ]
                      ] as Array<[FittingScopeFilter, string]>
                    ).map(([scopeId, lbl]) => (
                      <button
                        key={scopeId}
                        type="button"
                        onClick={() => setFitScopeFilter(scopeId)}
                        className={`border py-1 transition-colors ${
                          fitScopeFilter === scopeId
                            ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                            : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <div className="flex-1 space-y-1 overflow-y-auto">
                    {filteredSavedFits.length === 0 ? (
                      <div className="p-4 text-center text-[11px] text-eve-muted">
                        No saved fittings in this scope yet. Click Save to store a fit.
                      </div>
                    ) : (
                      filteredSavedFits.map((sf) => {
                        const sfScope = sf.scope ?? 'character';
                        return (
                          <div
                            key={sf.id}
                            className="flex items-center gap-1 border border-eve-border bg-eve-bg/60 pr-1 hover:border-eve-accent"
                          >
                            <button
                              type="button"
                              onClick={() => {
                                if (items.length > 0) {
                                  setPendingShipSelect({
                                    shipTypeId: sf.shipTypeId,
                                    fitName: sf.name,
                                    items: sf.items,
                                    label: `${sf.name} (${sf.shipName})`
                                  });
                                } else {
                                  setFitName(sf.name);
                                  setShipTypeId(sf.shipTypeId);
                                  setItems(sf.items);
                                }
                              }}
                              className="flex min-w-0 flex-1 items-center gap-2 px-2 py-1.5 text-left"
                            >
                              <EveIcon path={`types/${sf.shipTypeId}/render?size=64`} size={26} alt={sf.shipName} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <span className="truncate text-xs font-semibold text-eve-text">{sf.name}</span>
                                  <span
                                    className={`shrink-0 border px-1 py-0.5 text-[9px] font-bold uppercase ${
                                      sfScope === 'corporation'
                                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                        : sfScope === 'alliance'
                                          ? 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                                          : 'border-eve-border bg-eve-panel text-eve-muted'
                                    }`}
                                  >
                                    {sfScope === 'corporation' ? 'CORP' : sfScope === 'alliance' ? 'ALLIANCE' : 'CHAR'}
                                  </span>
                                  {sf.esiFittingId !== null && (
                                    <span className="shrink-0 border border-eve-accent/40 bg-eve-accent-muted px-1 text-[9px] font-semibold text-eve-accent">
                                      ESI
                                    </span>
                                  )}
                                </div>
                                <div className="truncate text-[10px] text-eve-muted">
                                  {sf.shipName}
                                  {sf.ownerLabel ? ` · ${sf.ownerLabel}` : ''}
                                  {sf.description ? ` · ${sf.description}` : ''}
                                </div>
                              </div>
                            </button>
                            {(sfScope === 'corporation' || sfScope === 'alliance') && effectiveCharId !== null && (
                              <button
                                type="button"
                                disabled={pushingFitId === sf.id}
                                aria-label="Push doctrine to EVE"
                                title={`Push "${sf.name}" to ${selectedPilotName ?? 'selected pilot'}'s EVE fittings`}
                                onClick={async () => {
                                  setPushingFitId(sf.id);
                                  try {
                                    await window.eveLens.fitting.pushToEsi(effectiveCharId, {
                                      name: sf.name,
                                      shipTypeId: sf.shipTypeId,
                                      description:
                                        sf.description ||
                                        `${sfScope === 'alliance' ? 'Alliance' : 'Corp'} Doctrine`,
                                      items: sf.items
                                    });
                                    setStatusMsg(
                                      `Pushed "${sf.name}" to ${selectedPilotName ?? 'pilot'}'s EVE fittings.`
                                    );
                                  } catch (err) {
                                    setStatusMsg(
                                      `Failed to push "${sf.name}": ${err instanceof Error ? err.message : String(err)}`
                                    );
                                  } finally {
                                    setPushingFitId(null);
                                  }
                                }}
                                className="p-1 text-eve-muted hover:text-eve-accent disabled:opacity-40"
                              >
                                <Upload className="h-3.5 w-3.5" />
                              </button>
                            )}
                            {sf.esiFittingId === null && (
                              <button
                                type="button"
                                onClick={() => setPendingDeleteFit(sf)}
                                title="Delete local fitting"
                                className="p-1 text-eve-muted hover:text-eve-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-1.5 border-b border-eve-border p-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-2 h-3.5 w-3.5 text-eve-muted" />
                  <input
                    type="text"
                    value={browserQuery}
                    onChange={(e) => {
                      setBrowserQuery(e.target.value);
                      setHighlightedTypeId(null);
                    }}
                    placeholder={
                      topTab === 'charges' ? 'Search ammo (drag onto module or rack)...' : 'Filter modules...'
                    }
                    className="w-full border border-eve-border bg-eve-bg py-1 pl-7 pr-7 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                  />
                </div>

                {topTab === 'modules' && (
                  <div className="grid grid-cols-7 gap-1 text-[10px] font-semibold uppercase">
                    {(
                      [
                        ['all', 'All'],
                        ['high', 'High'],
                        ['mid', 'Mid'],
                        ['low', 'Low'],
                        ['rig', 'Rigs'],
                        ['subsystem', 'Subs'],
                        ['drone', 'Drones']
                      ] as Array<[SlotFilterTab, string]>
                    ).map(([fId, label]) => (
                      <button
                        key={fId}
                        type="button"
                        onClick={() => setSlotFilter(fId)}
                        className={`border py-1 transition-colors ${
                          slotFilter === fId
                            ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                            : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}

                <label className="flex cursor-pointer items-center justify-between text-[11px] text-eve-muted">
                  <span className="inline-flex items-center gap-1">
                    <Shield className="h-3 w-3 text-eve-accent" />
                    {topTab === 'charges' ? 'Filter for Current Fit' : 'Hull Restrictions'}
                  </span>
                  <input
                    type="checkbox"
                    checked={hullRestricted}
                    onChange={(e) => setHullRestricted(e.target.checked)}
                    className="accent-[var(--eve-accent)]"
                  />
                </label>
              </div>

              <div className="flex-1 overflow-y-auto p-1.5 text-xs">
                {groupedBrowser.length === 0 ? (
                  <div className="p-4 text-center text-[11px] text-eve-muted">No matching items found.</div>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => setHardwareRootOpen((v) => !v)}
                      className="mb-1 flex w-full items-center justify-between border border-eve-border/70 bg-eve-panel px-2 py-1 text-left text-[11px] font-bold uppercase tracking-wider text-eve-text hover:bg-eve-elevated"
                    >
                      <span className="inline-flex items-center gap-1 truncate">
                        {hardwareRootOpen ? (
                          <ChevronDown className="h-3 w-3 shrink-0 text-eve-accent" />
                        ) : (
                          <ChevronRight className="h-3 w-3 shrink-0 text-eve-muted" />
                        )}
                        <span className="truncate">Hardware</span>
                      </span>
                      <span className="bg-eve-accent-muted/40 px-1.5 py-0.5 num-mono text-[10px] text-eve-accent">
                        {groupedBrowser.reduce((s, c) => s + c.totalCount, 0)}
                      </span>
                    </button>
                    {hardwareRootOpen && (
                      <div className="pl-1.5">
                        {groupedBrowser.map(({ cat, totalCount, subs }) => {
                    const isOpen = expandedGroups.has(cat);
                    return (
                      <div key={cat} className="mb-1">
                        <button
                          type="button"
                          onClick={() => {
                            setExpandedGroups((prev) => {
                              const next = new Set(prev);
                              if (next.has(cat)) next.delete(cat);
                              else next.add(cat);
                              return next;
                            });
                          }}
                          className="flex w-full items-center justify-between border border-eve-border/50 bg-eve-panel/80 px-2 py-1 text-left text-[11px] font-semibold text-eve-text hover:bg-eve-elevated"
                        >
                          <span className="inline-flex items-center gap-1 truncate">
                            {isOpen ? (
                              <ChevronDown className="h-3 w-3 shrink-0 text-eve-accent" />
                            ) : (
                              <ChevronRight className="h-3 w-3 shrink-0 text-eve-muted" />
                            )}
                            <span className="truncate">{cat}</span>
                          </span>
                          <span className="bg-eve-accent-muted/40 px-1.5 py-0.5 num-mono text-[10px] text-eve-accent">
                            {totalCount}
                          </span>
                        </button>

                        {isOpen && (
                          <div className="border-x border-b border-eve-border/40 bg-eve-bg/40 pl-2">
                            {subs.map(({ subName, totalCount: subCount, sizeNodes, metaNodes }) => {
                              const subKey = `${cat}::${subName}`;
                              const isSubOpen = expandedSubs.has(subKey);
                              const toggleKey = (key: string) =>
                                setExpandedSubs((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(key)) next.delete(key);
                                  else next.add(key);
                                  return next;
                                });

                              const renderMetaList = (
                                nodes: Array<{ meta: string; items: BrowseModuleItem[] }>,
                                parentKey: string
                              ) =>
                                nodes.map(({ meta, items: metaItems }) => {
                                  const metaKey = `${parentKey}::${meta}`;
                                  const isMetaOpen = expandedSubs.has(metaKey);
                                  return (
                                    <div key={metaKey} className="border-b border-eve-border/15 last:border-0">
                                      <button
                                        type="button"
                                        onClick={() => toggleKey(metaKey)}
                                        className="flex w-full items-center justify-between px-1.5 py-0.5 text-left text-[10px] text-eve-muted hover:bg-eve-elevated/50 hover:text-eve-text"
                                      >
                                        <span className="inline-flex items-center gap-1 truncate">
                                          {isMetaOpen ? (
                                            <ChevronDown className="h-2.5 w-2.5 shrink-0 text-eve-accent" />
                                          ) : (
                                            <ChevronRight className="h-2.5 w-2.5 shrink-0 text-eve-muted" />
                                          )}
                                          <span className="truncate">{meta}</span>
                                        </span>
                                        <span className="num-mono text-[10px] text-eve-muted">{metaItems.length}</span>
                                      </button>
                                      {isMetaOpen && (
                                        <div className="divide-y divide-eve-border/25 bg-eve-bg/60 pl-2">
                                          {metaItems.map((m) => {
                                            const isHi = highlightedTypeId === m.typeId;
                                            return (
                                              <div
                                                key={m.typeId}
                                                ref={isHi ? highlightRowRef : null}
                                                draggable
                                                onDragStart={(e) => {
                                                  e.dataTransfer.setData(
                                                    'application/json',
                                                    JSON.stringify({
                                                      typeId: m.typeId,
                                                      typeName: m.typeName,
                                                      slotKind: m.slotKind
                                                    })
                                                  );
                                                }}
                                                onDoubleClick={() =>
                                                  fitItemToSlot(
                                                    { typeId: m.typeId, typeName: m.typeName },
                                                    m.slotKind === 'charge' ? 'cargo' : m.slotKind
                                                  )
                                                }
                                                title={
                                                  m.slotKind === 'charge'
                                                    ? 'Drag onto ship to load charges, or + to add to Cargo'
                                                    : 'Drag to slot or double-click to fit'
                                                }
                                                className={`flex cursor-grab items-center justify-between gap-1.5 px-2 py-1 active:cursor-grabbing ${
                                                  isHi
                                                    ? 'border-l-4 border-l-amber-300 bg-sky-500/40 font-semibold text-white ring-1 ring-inset ring-sky-300'
                                                    : 'hover:bg-eve-accent-muted/30'
                                                }`}
                                              >
                                                <div className="flex min-w-0 items-center gap-2">
                                                  <EveIcon path={`types/${m.typeId}/icon?size=64`} size={26} alt={m.typeName} />
                                                  <span className="truncate text-xs text-eve-text">{m.typeName}</span>
                                                </div>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    fitItemToSlot(
                                                      { typeId: m.typeId, typeName: m.typeName },
                                                      m.slotKind === 'charge' ? 'cargo' : m.slotKind
                                                    )
                                                  }
                                                  className="shrink-0 px-1 text-[10px] text-eve-accent hover:underline"
                                                >
                                                  +
                                                </button>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                });

                              return (
                                <div key={subKey} className="border-b border-eve-border/20 last:border-0">
                                  <button
                                    type="button"
                                    onClick={() => toggleKey(subKey)}
                                    className="flex w-full items-center justify-between px-1.5 py-1 text-left text-[11px] text-eve-text hover:bg-eve-elevated/60"
                                  >
                                    <span className="inline-flex items-center gap-1 truncate">
                                      {isSubOpen ? (
                                        <ChevronDown className="h-2.5 w-2.5 shrink-0 text-eve-accent" />
                                      ) : (
                                        <ChevronRight className="h-2.5 w-2.5 shrink-0 text-eve-muted" />
                                      )}
                                      <span className="truncate">{subName}</span>
                                    </span>
                                    <span className="num-mono text-[10px] text-eve-muted">{subCount}</span>
                                  </button>

                                  {isSubOpen && (
                                    <div className="bg-eve-bg/50 pl-2">
                                      {sizeNodes
                                        ? sizeNodes.map(({ size, totalCount: sizeCount, metaNodes: sMeta }) => {
                                            const sizeKey = `${subKey}::${size}`;
                                            const isSizeOpen = expandedSubs.has(sizeKey);
                                            return (
                                              <div key={sizeKey} className="border-b border-eve-border/15 last:border-0">
                                                <button
                                                  type="button"
                                                  onClick={() => toggleKey(sizeKey)}
                                                  className="flex w-full items-center justify-between px-1.5 py-0.5 text-left text-[10.5px] text-eve-text hover:bg-eve-elevated/50"
                                                >
                                                  <span className="inline-flex items-center gap-1 truncate">
                                                    {isSizeOpen ? (
                                                      <ChevronDown className="h-2.5 w-2.5 shrink-0 text-eve-accent" />
                                                    ) : (
                                                      <ChevronRight className="h-2.5 w-2.5 shrink-0 text-eve-muted" />
                                                    )}
                                                    <span className="truncate">{size}</span>
                                                  </span>
                                                  <span className="num-mono text-[10px] text-eve-muted">{sizeCount}</span>
                                                </button>
                                                {isSizeOpen && <div className="pl-2">{renderMetaList(sMeta, sizeKey)}</div>}
                                              </div>
                                            );
                                          })
                                        : metaNodes
                                          ? renderMetaList(metaNodes, subKey)
                                          : null}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Special Fuzzy Search Bar for All Other Items (Boosters, Implants, Refits -> Cargo) */}
              <div className="border-t border-eve-border bg-eve-panel/80 p-1.5 text-xs">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-eve-accent" />
                  <input
                    type="text"
                    value={cargoSearchQuery}
                    onChange={async (e) => {
                      const q = e.target.value;
                      setCargoSearchQuery(q);
                      if (q.trim().length < 2) {
                        setCargoSearchHits([]);
                        return;
                      }
                      const hits = await window.eveLens.sde.searchTypes(q.trim(), 25);
                      setCargoSearchHits(hits.map((h) => ({ typeId: h.typeId, typeName: h.typeName })));
                    }}
                    placeholder="Cargo search: boosters, implants, deployables..."
                    className="w-full border border-eve-border bg-eve-bg py-1 pl-6 pr-6 text-[11px] text-eve-text outline-none focus:border-eve-accent"
                  />
                  {cargoSearchQuery && (
                    <button
                      type="button"
                      onClick={() => {
                        setCargoSearchQuery('');
                        setCargoSearchHits([]);
                      }}
                      className="absolute right-1.5 top-1.5 text-eve-muted hover:text-eve-text"
                      title="Clear search"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {cargoSearchHits.length > 0 && (
                  <div className="mt-1 max-h-36 space-y-0.5 overflow-y-auto border border-eve-border/70 bg-eve-bg p-1">
                    {cargoSearchHits.map((it) => (
                      <div
                        key={it.typeId}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.setData(
                            'application/json',
                            JSON.stringify({
                              typeId: it.typeId,
                              typeName: it.typeName,
                              slotKind: 'cargo'
                            })
                          );
                        }}
                        className="flex cursor-grab items-center justify-between gap-1.5 px-1.5 py-0.5 hover:bg-eve-accent-muted/30 active:cursor-grabbing"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          <EveIcon path={`types/${it.typeId}/icon?size=32`} size={16} alt={it.typeName} />
                          <span className="truncate text-[11px] text-eve-text">{it.typeName}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => fitItemToSlot({ typeId: it.typeId, typeName: it.typeName }, 'cargo', undefined, 1)}
                          className="shrink-0 px-1 text-[10px] font-semibold text-eve-accent hover:underline"
                          title="Add to Cargo"
                        >
                          + Cargo
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* CENTER PANE: EveWorkbench-Style 31-Slot Fitting Wheel */}
        <div className="photon-panel relative flex min-h-0 flex-col items-center justify-between overflow-hidden bg-[radial-gradient(circle_at_center,var(--eve-panel-elevated)_0%,var(--eve-bg)_75%)] p-2">
          <div className="relative flex w-full items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold uppercase tracking-wider text-eve-text">
                {stats?.shipName ?? (fitName.trim() || 'Simulating...')}
              </span>
              <span className="text-[10px] text-eve-muted">
                {isSimLoading
                  ? 'Simulating...'
                  : `${highCount}H · ${midCount}M · ${lowCount}L · ${rigCount}R`}
              </span>
              <button
                type="button"
                onClick={() => setBonusOpen((v) => !v)}
                className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg/80 px-1.5 py-0.5 text-[10px] text-eve-accent hover:border-eve-accent"
              >
                <Info className="h-3 w-3" />
                Bonuses
              </button>
            </div>
            <span className="text-[10px] text-eve-muted">Click slot: On/Heat/Off · Right-click: Ammo</span>
          </div>

          {isT3D && (
            <div className="flex items-center justify-between gap-2 border border-eve-border bg-eve-bg/60 px-2.5 py-1.5 text-[11px]">
              <span className="font-semibold uppercase tracking-wider text-eve-muted">
                Tactical Mode
              </span>
              <div className="flex items-center gap-1.5">
                {(
                  [
                    ['defense', 'Defense'],
                    ['travel', 'Travel'],
                    ['sniper', 'Sniper']
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setT3dMode(mode)}
                    className={`border px-2.5 py-0.5 text-[11px] font-semibold ${
                      t3dMode === mode
                        ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                        : 'border-eve-border bg-eve-panel text-eve-muted hover:text-eve-text'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* In-Game Style Ship Traits & Bonuses Window (Screenshot 1) */}
          {bonusOpen && (
            <div className="z-40 mt-1 w-full border border-eve-accent/40 bg-eve-bg p-2.5 text-[11px] shadow-2xl">
              <div className="mb-1.5 flex items-center justify-between border-b border-eve-border/50 pb-1">
                <span className="font-semibold text-eve-text">{stats?.shipName} - Ship Traits</span>
                <button type="button" onClick={() => setBonusOpen(false)}>
                  <X className="h-3.5 w-3.5 text-eve-muted hover:text-eve-text" />
                </button>
              </div>
              {stats?.shipTraits && (stats.shipTraits.skillBonuses.length > 0 || stats.shipTraits.roleBonuses.length > 0) ? (
                <div className="max-h-36 space-y-2 overflow-y-auto pr-1">
                  {stats.shipTraits.skillBonuses.map((sb) => (
                    <div key={sb.skillName}>
                      <div className="font-semibold text-sky-400">{sb.skillName} bonuses (per skill level):</div>
                      {sb.lines.map((ln, idx) => (
                        <div key={idx} className="pl-3 text-eve-text">
                          {ln}
                        </div>
                      ))}
                    </div>
                  ))}
                  {stats.shipTraits.roleBonuses.length > 0 && (
                    <div>
                      <div className="font-semibold text-sky-400">Role Bonus:</div>
                      {stats.shipTraits.roleBonuses.map((ln, idx) => (
                        <div key={idx} className="pl-3 text-eve-text">
                          {ln}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="py-2 text-[11px] text-eve-muted">
                  Traits not loaded yet (restart Electron once after update, or fit T3C subsystems).
                </p>
              )}
            </div>
          )}

          {/* 464x464 Responsive Wheel (Larger & Easier to Read) */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleRackAmmoDrop}
            className="relative flex min-h-0 w-full flex-1 items-center justify-center py-0.5"
          >
            <div className="relative aspect-square h-full max-h-[680px] max-w-[680px]">
              <svg viewBox={`${VB_MIN} ${VB_MIN} ${VB_SIZE} ${VB_SIZE}`} className="h-full w-full select-none">
                <defs>
                  <radialGradient id="ewbRingBg" cx="50%" cy="50%" r="50%">
                    <stop offset="60%" stopColor="#090e16" />
                    <stop offset="74%" stopColor="#121d2b" />
                    <stop offset="93%" stopColor="#162232" />
                    <stop offset="100%" stopColor="#080c12" />
                  </radialGradient>
                  <radialGradient id="ewbHullBg" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#162c44" stopOpacity="0.8" />
                    <stop offset="65%" stopColor="#0b1623" stopOpacity="0.9" />
                    <stop offset="100%" stopColor="#060b12" stopOpacity="0.98" />
                  </radialGradient>
                </defs>

                <circle cx={CX} cy={CY} r={228} fill="url(#ewbRingBg)" stroke="#243447" strokeWidth={1.5} />
                <circle cx={CX} cy={CY} r={146} fill="url(#ewbHullBg)" stroke="#2c445e" strokeWidth={1.5} />
                <circle cx={CX} cy={CY} r={138} fill="none" stroke="rgba(56,189,248,0.12)" strokeWidth={1} />

                <path d={describeClockArc(CX, CY, GAUGE_R, -82, -42)} fill="none" stroke="#1c2735" strokeWidth={8} strokeDasharray="3 2.5" />
                <path d={describeClockArc(CX, CY, GAUGE_R, -82, -82 + (40 * calState.pct) / 100)} fill="none" stroke={calState.stroke} strokeWidth={8} strokeDasharray="3 2.5" />

                <path d={describeClockArc(CX, CY, GAUGE_R, 38, 88)} fill="none" stroke="#1c2735" strokeWidth={8} strokeDasharray="3 2.5" />
                <path d={describeClockArc(CX, CY, GAUGE_R, 38, 38 + (50 * cpuState.pct) / 100)} fill="none" stroke={cpuState.stroke} strokeWidth={8} strokeDasharray="3 2.5" />

                <path d={describeClockArc(CX, CY, GAUGE_R, 94, 144)} fill="none" stroke="#1c2735" strokeWidth={8} strokeDasharray="3 2.5" />
                <path d={describeClockArc(CX, CY, GAUGE_R, 144 - (50 * pgState.pct) / 100, 144)} fill="none" stroke={pgState.stroke} strokeWidth={8} strokeDasharray="3 2.5" />
              </svg>

              {/* Center Ship Render (clipped cleanly inside inner ring) */}
              <div className="pointer-events-none absolute left-1/2 top-1/2 flex h-[48%] w-[48%] -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden rounded-full">
                <EveIcon
                  path={`types/${shipTypeId}/render?size=256`}
                  size={256}
                  alt={stats?.shipName ?? 'Ship'}
                  className="!h-full !w-full rounded-full object-contain opacity-95 drop-shadow-[0_0_24px_rgba(56,189,248,0.28)]"
                />
              </div>

              {/* Calibration readout near Rig slots (top-left) */}
              <div className="pointer-events-none absolute left-1 top-1 text-left text-[10px] leading-tight">
                <div className="uppercase tracking-wider text-eve-muted">Calibration</div>
                <div className={`num-mono font-bold ${calState.textClass}`}>
                  {isSimLoading ? '- / -' : `${stats.calibrationUsed} / ${stats.calibrationMax}`}
                </div>
              </div>

              {HIGH_ANGLES.map((deg, idx) => (
                <TrapezoidSlot
                  key={`high-${idx}`}
                  angleDeg={deg}
                  slotType="high"
                  slotIndex={idx}
                  available={idx < highCount}
                  item={highEntries[idx]?.item}
                  detail={highEntries[idx] ? stats?.moduleDetails[highEntries[idx].globalIdx] : undefined}
                  isDragOver={dragOverSlot === `high-${idx}`}
                  onDragOver={(e) => {
                    if (idx >= highCount) return;
                    e.preventDefault();
                    setDragOverSlotSafe(`high-${idx}`);
                  }}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={(e) => idx < highCount && handleSlotDrop(e, 'high', idx)}
                  onCycleState={() =>
                    cycleSlotState('high', idx, highEntries[idx] ? stats?.moduleDetails[highEntries[idx].globalIdx]?.maxState : undefined)
                  }
                  onRemove={() => removeSlotItem('high', idx)}
                  onToggleOffline={() => toggleSlotOffline('high', idx)}
                  onToggleOverheat={() => toggleSlotOverheat('high', idx)}
                  onFindInBrowser={() => highEntries[idx] && findModuleInBrowser('high', highEntries[idx].item)}
                  onOpenChargePicker={() => highEntries[idx] && void openChargePicker('high', idx, highEntries[idx].item)}
                  onClickEmpty={() => {
                    setTopTab('modules');
                    setSlotFilter('high');
                  }}
                />
              ))}

              {MID_ANGLES.map((deg, idx) => (
                <TrapezoidSlot
                  key={`mid-${idx}`}
                  angleDeg={deg}
                  slotType="mid"
                  slotIndex={idx}
                  available={idx < midCount}
                  item={midEntries[idx]?.item}
                  detail={midEntries[idx] ? stats?.moduleDetails[midEntries[idx].globalIdx] : undefined}
                  isDragOver={dragOverSlot === `mid-${idx}`}
                  onDragOver={(e) => {
                    if (idx >= midCount) return;
                    e.preventDefault();
                    setDragOverSlotSafe(`mid-${idx}`);
                  }}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={(e) => idx < midCount && handleSlotDrop(e, 'mid', idx)}
                  onCycleState={() =>
                    cycleSlotState('mid', idx, midEntries[idx] ? stats?.moduleDetails[midEntries[idx].globalIdx]?.maxState : undefined)
                  }
                  onRemove={() => removeSlotItem('mid', idx)}
                  onToggleOffline={() => toggleSlotOffline('mid', idx)}
                  onToggleOverheat={() => toggleSlotOverheat('mid', idx)}
                  onFindInBrowser={() => midEntries[idx] && findModuleInBrowser('mid', midEntries[idx].item)}
                  onOpenChargePicker={() => midEntries[idx] && void openChargePicker('mid', idx, midEntries[idx].item)}
                  onClickEmpty={() => {
                    setTopTab('modules');
                    setSlotFilter('mid');
                  }}
                />
              ))}

              {LOW_ANGLES.map((deg, idx) => (
                <TrapezoidSlot
                  key={`low-${idx}`}
                  angleDeg={deg}
                  slotType="low"
                  slotIndex={idx}
                  available={idx < lowCount}
                  item={lowEntries[idx]?.item}
                  detail={lowEntries[idx] ? stats?.moduleDetails[lowEntries[idx].globalIdx] : undefined}
                  isDragOver={dragOverSlot === `low-${idx}`}
                  onDragOver={(e) => {
                    if (idx >= lowCount) return;
                    e.preventDefault();
                    setDragOverSlotSafe(`low-${idx}`);
                  }}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={(e) => idx < lowCount && handleSlotDrop(e, 'low', idx)}
                  onCycleState={() =>
                    cycleSlotState('low', idx, lowEntries[idx] ? stats?.moduleDetails[lowEntries[idx].globalIdx]?.maxState : undefined)
                  }
                  onRemove={() => removeSlotItem('low', idx)}
                  onToggleOffline={() => toggleSlotOffline('low', idx)}
                  onToggleOverheat={() => toggleSlotOverheat('low', idx)}
                  onFindInBrowser={() => lowEntries[idx] && findModuleInBrowser('low', lowEntries[idx].item)}
                  onOpenChargePicker={() => lowEntries[idx] && void openChargePicker('low', idx, lowEntries[idx].item)}
                  onClickEmpty={() => {
                    setTopTab('modules');
                    setSlotFilter('low');
                  }}
                />
              ))}

              {RIG_ANGLES.map((deg, idx) => (
                <TrapezoidSlot
                  key={`rig-${idx}`}
                  angleDeg={deg}
                  slotType="rig"
                  slotIndex={idx}
                  available={idx < rigCount}
                  item={rigEntries[idx]?.item}
                  detail={rigEntries[idx] ? stats?.moduleDetails[rigEntries[idx].globalIdx] : undefined}
                  isDragOver={dragOverSlot === `rig-${idx}`}
                  onDragOver={(e) => {
                    if (idx >= rigCount) return;
                    e.preventDefault();
                    setDragOverSlotSafe(`rig-${idx}`);
                  }}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={(e) => idx < rigCount && handleSlotDrop(e, 'rig', idx)}
                  onCycleState={() => undefined}
                  onRemove={() => removeSlotItem('rig', idx)}
                  onToggleOffline={() => undefined}
                  onToggleOverheat={() => undefined}
                  onFindInBrowser={() => rigEntries[idx] && findModuleInBrowser('rig', rigEntries[idx].item)}
                  onOpenChargePicker={() => undefined}
                  onClickEmpty={() => {
                    setTopTab('modules');
                    setSlotFilter('rig');
                  }}
                />
              ))}

              {SUB_ANGLES.map((deg, idx) => (
                <TrapezoidSlot
                  key={`sub-${idx}`}
                  angleDeg={deg}
                  slotType="subsystem"
                  slotIndex={idx}
                  available={idx < subsystemCount}
                  item={subEntries[idx]?.item}
                  detail={subEntries[idx] ? stats?.moduleDetails[subEntries[idx].globalIdx] : undefined}
                  isDragOver={dragOverSlot === `subsystem-${idx}`}
                  onDragOver={(e) => {
                    if (idx >= subsystemCount) return;
                    e.preventDefault();
                    setDragOverSlotSafe(`subsystem-${idx}`);
                  }}
                  onDragLeave={handleSlotDragLeave}
                  onDrop={(e) => idx < subsystemCount && handleSlotDrop(e, 'subsystem', idx)}
                  onCycleState={() => undefined}
                  onRemove={() => removeSlotItem('subsystem', idx)}
                  onToggleOffline={() => undefined}
                  onToggleOverheat={() => undefined}
                  onFindInBrowser={() => subEntries[idx] && findModuleInBrowser('subsystem', subEntries[idx].item)}
                  onOpenChargePicker={() => undefined}
                  onClickEmpty={() => {
                    setTopTab('modules');
                    setSlotFilter('subsystem');
                  }}
                />
              ))}

              <div className="pointer-events-none absolute bottom-1 right-1 text-right text-[11px] leading-tight">
                <div className="text-[10px] uppercase tracking-wider text-eve-muted">CPU</div>
                <div className={`num-mono font-bold ${cpuState.textClass}`}>
                  {isSimLoading ? '- / - tf' : `${stats.cpuUsed} / ${stats.cpuMax} tf`}
                </div>
                <div className="mt-1 text-[10px] uppercase tracking-wider text-eve-muted">Power Grid</div>
                <div className={`num-mono font-bold ${pgState.textClass}`}>
                  {isSimLoading ? '- / - MW' : `${stats.pgUsed} / ${stats.pgMax} MW`}
                </div>
              </div>
            </div>
          </div>

          {/* Bottom Strip: Drone Bay Selector & Charges/Cargo */}
          <div className="grid w-full grid-cols-2 gap-2 text-[11px]">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSlotSafe('drone');
              }}
              onDragLeave={handleSlotDragLeave}
              onDrop={(e) => handleSlotDrop(e, 'drone')}
              className={`border p-2 ${
                dragOverSlot === 'drone' ? 'border-eve-accent bg-eve-accent-muted/20' : 'border-eve-border bg-eve-bg/80'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-eve-text">Drone Bay</span>
                <div className="flex items-center gap-2 num-mono text-eve-muted">
                  <span className={(stats?.droneBandwidthUsed ?? 0) > (stats?.droneBandwidthMax ?? 0) ? 'text-red-400' : ''}>
                    {stats?.droneBandwidthUsed ?? 0} / {stats?.droneBandwidthMax ?? 0} mbit/s
                  </span>
                  <span>
                    {stats?.droneBayUsed ?? 0} / {stats?.droneBayMax ?? 0} m³
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTopTab('modules');
                      setSlotFilter('drone');
                    }}
                    className="text-eve-accent hover:underline"
                  >
                    + Add
                  </button>
                </div>
              </div>
              <div className="max-h-24 space-y-1.5 overflow-y-auto">
                {droneEntries.map(({ item: d, globalIdx }, idx) => {
                  const active = d.activeCount ?? 0;
                  const perDroneBw = stats?.moduleDetails[globalIdx]?.bandwidth ?? 10;
                  const bwMax = stats?.droneBandwidthMax ?? 0;
                  let otherActive = 0;
                  let otherBw = 0;
                  droneEntries.forEach(({ item: od, globalIdx: og }, oIdx) => {
                    if (oIdx === idx) return;
                    const cnt = od.activeCount ?? 0;
                    otherActive += cnt;
                    otherBw += cnt * (stats?.moduleDetails[og]?.bandwidth ?? 10);
                  });
                  const remSlots = Math.max(0, 5 - otherActive);
                  const remBwSlots =
                    bwMax > 0 && perDroneBw > 0 ? Math.floor(Math.max(0, bwMax - otherBw) / perDroneBw) : 5;
                  const maxSelectable = Math.min(d.quantity, remSlots, remBwSlots);
                  return (
                    <div key={`${d.typeId}-${idx}`} className="flex items-center justify-between gap-2 border-b border-eve-border/30 pb-1 last:border-0">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <div className="flex flex-col items-center leading-none">
                          <button
                            type="button"
                            disabled={bwMax > 0 && perDroneBw > 0 && (d.quantity + 1) * perDroneBw > bwMax}
                            onClick={() =>
                              setItems((prev) =>
                                prev.map((it) =>
                                  it === d ? { ...it, quantity: it.quantity + 1 } : it
                                )
                              )
                            }
                            title="Increase drone count"
                            className="text-[9px] text-eve-muted hover:text-eve-accent disabled:opacity-30"
                          >
                            ▲
                          </button>
                          <span className="num-mono text-[10px] text-eve-muted">{d.quantity}x</span>
                          <button
                            type="button"
                            onClick={() => {
                              if (d.quantity <= 1) {
                                removeSlotItem('drone', idx);
                              } else {
                                setItems((prev) =>
                                  prev.map((it) =>
                                    it === d
                                      ? {
                                          ...it,
                                          quantity: it.quantity - 1,
                                          activeCount: Math.min(it.activeCount ?? 0, it.quantity - 1)
                                        }
                                      : it
                                  )
                                );
                              }
                            }}
                            title="Decrease drone count"
                            className="text-[9px] text-eve-muted hover:text-eve-accent"
                          >
                            ▼
                          </button>
                        </div>
                        <EveIcon path={`types/${d.typeId}/icon?size=64`} size={22} alt={d.typeName} />
                        <div className="min-w-0">
                          <div className="truncate text-[11px] font-semibold text-eve-text">{d.typeName}</div>
                          <div className="flex items-center gap-1 text-[10px] text-eve-muted">
                            <span>Selected:</span>
                            {[0, 1, 2, 3, 4].map((boxIdx) => {
                              const checked = boxIdx < active;
                              const disabled = boxIdx >= maxSelectable;
                              return (
                                <button
                                  key={boxIdx}
                                  type="button"
                                  disabled={disabled}
                                  onClick={() => setDroneActiveCount(idx, checked ? boxIdx : boxIdx + 1, perDroneBw)}
                                  className={`flex h-3.5 w-3.5 items-center justify-center border text-[9px] font-bold ${
                                    disabled
                                      ? 'cursor-not-allowed border-eve-border/30 opacity-25'
                                      : checked
                                        ? 'border-emerald-400 bg-emerald-500/30 text-emerald-300'
                                        : 'border-eve-border bg-eve-bg text-transparent hover:border-eve-accent'
                                  }`}
                                >
                                  ×
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                      <button type="button" onClick={() => removeSlotItem('drone', idx)} title="Remove drones">
                        <X className="h-3 w-3 text-eve-muted hover:text-eve-danger" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSlotSafe('cargo');
              }}
              onDragLeave={handleSlotDragLeave}
              onDrop={(e) => handleSlotDrop(e, 'cargo')}
              className={`border p-2 ${
                dragOverSlot === 'cargo' ? 'border-eve-accent bg-eve-accent-muted/20' : 'border-eve-border bg-eve-bg/80'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between text-[10px]">
                <span className="font-bold uppercase tracking-wider text-eve-text">
                  Cargo & Charges ({cargoItems.length})
                </span>
                <button
                  type="button"
                  onClick={() => setTopTab('charges')}
                  className="text-eve-accent hover:underline"
                >
                  + Add
                </button>
              </div>
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                {cargoItems.map((c, idx) => (
                  <span
                    key={`${c.typeId}-${idx}`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        'application/json',
                        JSON.stringify({
                          typeId: c.typeId,
                          typeName: c.typeName,
                          slotKind: 'charge'
                        })
                      );
                    }}
                    title="Drag onto a fitted module or Load Rack to load charge"
                    className="inline-flex cursor-grab items-center gap-1 border border-eve-border bg-eve-panel px-1.5 py-0.5 text-[10px] hover:border-eve-accent active:cursor-grabbing"
                  >
                    <EveIcon path={`types/${c.typeId}/icon?size=32`} size={16} alt={c.typeName} />
                    <span className="truncate">{c.typeName}</span>
                    <input
                      type="number"
                      min={1}
                      value={c.quantity}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const q = Math.max(1, Number(e.target.value) || 1);
                        setItems((prev) =>
                          prev.map((it) => (it === c ? { ...it, quantity: q } : it))
                        );
                      }}
                      className="num-mono w-12 border border-eve-border bg-eve-bg px-1 py-0 text-right text-[10px] text-eve-text outline-none focus:border-eve-accent"
                    />
                    <button type="button" onClick={() => removeSlotItem('cargo', idx)}>
                      <X className="h-2.5 w-2.5 text-eve-muted hover:text-eve-danger" />
                    </button>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: Ship Statistics & Estimated Value */}
        <div className="photon-panel flex min-h-0 flex-col justify-between overflow-y-auto p-3 text-xs">
          <div className="space-y-2.5">
            {effectiveImplantTypeIds.length > 0 && stats && baselineStats && (
              <div className="border border-eve-accent/30 bg-eve-accent-muted/10 p-2 text-[10px]">
                <div className="mb-1 font-semibold uppercase tracking-wider text-eve-accent">
                  Clone Impact (vs No Implants)
                </div>
                {(() => {
                  const deltas = computeCloneStatDeltas(stats, baselineStats);
                  if (deltas.length === 0) {
                    return (
                      <div className="text-eve-muted">
                        Attribute/training implants only (no direct combat stat delta)
                      </div>
                    );
                  }
                  return (
                    <div className="flex flex-wrap gap-1">
                      {deltas.map((d) => (
                        <span
                          key={d.label}
                          className={`num-mono border px-1.5 py-0.5 text-[10px] font-semibold ${
                            d.positive
                              ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                              : 'border-red-500/40 bg-red-500/15 text-red-300'
                          }`}
                        >
                          {d.label} {d.formatted}
                        </span>
                      ))}
                    </div>
                  );
                })()}
              </div>
            )}
            <StatSection title="Capacitor">
              <div className="space-y-1 text-[11px]">
                <div
                  className={`text-center font-bold ${
                    isSimLoading
                      ? 'text-eve-muted'
                      : stats.capDepletesSec === null
                        ? 'text-emerald-400'
                        : 'text-red-400'
                  }`}
                >
                  {isSimLoading
                    ? 'SIMULATING...'
                    : stats.capDepletesSec === null || stats.capDepletesSec === undefined
                      ? `STABLE AT ${stats.capStablePct ?? 100}%`
                      : `DEPLETES IN ${formatDurationSec(stats.capDepletesSec)}`}
                </div>
                <StatRow
                  label="Capacity"
                  value={isSimLoading ? '-' : `${(stats.capCapacity ?? 0).toLocaleString()} GJ`}
                />
                <StatRow
                  label="Delta"
                  value={isSimLoading ? '-' : `${stats.capDeltaPerSec ?? 0} GJ/s`}
                />
              </div>
            </StatSection>

            <StatSection title="Offense">
              <div className="flex items-baseline justify-between">
                <span className="num-mono text-xl font-bold text-eve-text">
                  {isSimLoading ? '-' : stats.dps}{' '}
                  <span className="text-[11px] font-normal text-eve-muted">dps</span>
                </span>
                <span className="num-mono text-eve-muted">
                  Volley: <strong className="text-eve-text">{isSimLoading ? '-' : stats.volley}</strong>
                </span>
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-eve-muted">
                <span>Weapons: {isSimLoading ? '-' : `${stats.weaponDps} dps`}</span>
                <span>Drones: {isSimLoading ? '-' : `${stats.droneDps} dps`}</span>
              </div>
            </StatSection>

            <StatSection title="Resistance & Defense">
              <div className="space-y-1.5 text-[10px]">
                <div className="grid grid-cols-[20px_1fr_54px] items-center gap-1 text-center font-semibold text-eve-muted">
                  <span />
                  <div className="grid grid-cols-4 gap-1">
                    <span className="text-sky-400">EM</span>
                    <span className="text-red-400">TH</span>
                    <span className="text-slate-300">KI</span>
                    <span className="text-amber-400">EX</span>
                  </div>
                  <span className="text-right">EHP</span>
                </div>

                <ResistRow label="SH" resists={stats?.resists.shield ?? [0, 40, 20, 0]} ehp={stats?.shieldHp ?? 0} />
                <ResistRow label="AR" resists={stats?.resists.armor ?? [50, 45, 25, 10]} ehp={stats?.armorHp ?? 0} />
                <ResistRow label="HU" resists={stats?.resists.hull ?? [33, 33, 33, 33]} ehp={stats?.hullHp ?? 0} />

                <div className="flex justify-between border-t border-eve-border pt-1 text-[11px] font-bold text-eve-accent">
                  <span>Total EHP</span>
                  <span className="num-mono">
                    {isSimLoading ? '-' : `${(stats.ehp / 1000).toFixed(2)}k ehp`}
                  </span>
                </div>
                <div className="space-y-0.5 border-t border-eve-border/50 pt-1 text-[11px]">
                  <StatRow label="Passive Shield" value={isSimLoading ? '-' : `${stats.passiveShieldRep} HP/s`} />
                  <StatRow label="Active Shield" value={isSimLoading ? '-' : `${stats.activeShieldRep} HP/s`} />
                  <StatRow label="Active Armor" value={isSimLoading ? '-' : `${stats.activeArmorRep} HP/s`} />
                  <StatRow label="Active Hull" value={isSimLoading ? '-' : `${stats.activeHullRep} HP/s`} />
                </div>
              </div>
            </StatSection>

            <StatSection title="Resource Usage">
              <div className="space-y-2">
                <ResourceBar label="CPU" used={stats?.cpuUsed ?? 0} max={stats?.cpuMax ?? 0} unit="tf" />
                <ResourceBar label="Powergrid" used={stats?.pgUsed ?? 0} max={stats?.pgMax ?? 0} unit="MW" />
                <ResourceBar label="Calibration" used={stats?.calibrationUsed ?? 0} max={stats?.calibrationMax ?? 400} unit="pts" />
              </div>
            </StatSection>

            <StatSection title="Targeting & Navigation">
              <div className="space-y-1 text-[11px]">
                <StatRow label="Targeting" value={isSimLoading ? '-' : `${stats.targetingRangeKm} km`} />
                <StatRow label="Scan Resolution" value={isSimLoading ? '-' : `${stats.scanResolution} mm`} />
                <StatRow label="Drone Range" value={isSimLoading ? '-' : `${stats.droneControlRangeKm} km`} />
                <StatRow label="Max Velocity" value={isSimLoading ? '-' : `${stats.maxVelocity} m/s`} />
                <StatRow label="Align Time" value={isSimLoading ? '-' : `${stats.alignTimeSec} s`} />
                <StatRow label="Warp Speed" value={isSimLoading ? '-' : `${stats.warpSpeedAu} AU/s`} />
                <StatRow label="Volume" value={isSimLoading ? '-' : `${(stats.volumeM3 ?? 0).toLocaleString()} m3`} />
              </div>
            </StatSection>
          </div>

          <div className="mt-2 space-y-1.5 border border-eve-accent/40 bg-eve-accent-muted/15 p-2.5">
            <div className="flex items-center justify-between gap-1">
              {TRADE_HUBS.map((hub) => (
                <button
                  key={hub.id}
                  type="button"
                  onClick={() => setPriceRegionId(hub.id)}
                  className={`flex-1 border py-0.5 text-[10px] font-semibold transition-colors ${
                    priceRegionId === hub.id
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  {hub.name}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                Estimated Value
              </span>
              <span className="num-mono text-sm font-bold text-eve-accent">
                {stats?.estimatedValue ? formatIsk(stats.estimatedValue, true) : '-'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Confirm Ship / Saved Fit Switch Modal */}
      <ConfirmModal
        open={pendingShipSelect !== null}
        title="Switch Fitting?"
        message={
          pendingShipSelect
            ? `Are you sure you want to load ${pendingShipSelect.label}? Your current fitted modules will be replaced.`
            : ''
        }
        confirmLabel="Yes, Load"
        variant="accent"
        onCancel={() => setPendingShipSelect(null)}
        onConfirm={() => {
          if (pendingShipSelect) {
            setShipTypeId(pendingShipSelect.shipTypeId);
            setFitName(pendingShipSelect.fitName);
            setItems(pendingShipSelect.items);
          }
          setPendingShipSelect(null);
        }}
      />

      {/* Compare Fittings Modal */}
      {compareOpen && (
        <ModalShell
          onClose={() => setCompareOpen(false)}
          title="Compare Fittings"
          maxWidthClass="max-w-5xl"
          bodyClassName="p-4"
        >

            {compareTabStats.length < 2 ? (
              <div className="py-10 text-center text-xs text-eve-muted">
                There is nothing to compare yet
              </div>
            ) : (
              <div className="max-h-[75vh] space-y-3 overflow-y-auto pr-1 text-xs">
                <div className={`grid grid-cols-1 gap-3 ${compareTabStats.length >= 3 ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
                  {compareTabStats.map((col, idx) => {
                    const accent = idx === 0 ? 'text-sky-300 border-sky-500/40' : idx === 1 ? 'text-amber-300 border-amber-500/40' : 'text-emerald-300 border-emerald-500/40';
                    const cmpColor = (val: number, getter: (s: FittingStatsDto) => number, higherBetter: boolean) => {
                      const vals = compareTabStats.map((c) => getter(c.stats));
                      const min = Math.min(...vals);
                      const max = Math.max(...vals);
                      if (min === max) return undefined;
                      const best = higherBetter ? max : min;
                      const worst = higherBetter ? min : max;
                      if (val === best) return 'text-emerald-400 font-semibold';
                      if (val === worst) return 'text-red-400';
                      return undefined;
                    };
                    return (
                    <div key={col.tabId} className={`space-y-2 border bg-eve-bg/50 p-3 ${accent.split(' ')[1]}`}>
                      <div className={`border-b border-eve-border pb-1.5 text-xs font-semibold ${accent.split(' ')[0]}`}>
                        {col.fitName} <span className="text-[11px] font-normal text-eve-muted">({col.stats.shipName})</span>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                        <StatRow label="Total DPS" value={`${col.stats.dps} dps`} valueClassName={cmpColor(col.stats.dps, (s) => s.dps, true)} />
                        <StatRow label="Volley" value={`${col.stats.volley} dmg`} valueClassName={cmpColor(col.stats.volley, (s) => s.volley, true)} />
                        <StatRow label="Weapon DPS" value={`${col.stats.weaponDps} dps`} valueClassName={cmpColor(col.stats.weaponDps, (s) => s.weaponDps, true)} />
                        <StatRow label="Drone DPS" value={`${col.stats.droneDps} dps`} valueClassName={cmpColor(col.stats.droneDps, (s) => s.droneDps, true)} />
                        <StatRow label="Total EHP" value={`${(col.stats.ehp / 1000).toFixed(2)}k ehp`} valueClassName={cmpColor(col.stats.ehp, (s) => s.ehp, true)} />
                        <StatRow label="Shield / Armor / Hull" value={`${Math.round(col.stats.shieldHp / 1000)}k / ${Math.round(col.stats.armorHp / 1000)}k / ${Math.round(col.stats.hullHp / 1000)}k`} />
                        <StatRow label="Passive Shield" value={`${col.stats.passiveShieldRep} HP/s`} valueClassName={cmpColor(col.stats.passiveShieldRep, (s) => s.passiveShieldRep, true)} />
                        <StatRow label="Active Shield" value={`${col.stats.activeShieldRep} HP/s`} valueClassName={cmpColor(col.stats.activeShieldRep, (s) => s.activeShieldRep, true)} />
                        <StatRow label="Active Armor" value={`${col.stats.activeArmorRep} HP/s`} valueClassName={cmpColor(col.stats.activeArmorRep, (s) => s.activeArmorRep, true)} />
                        <StatRow label="Active Hull" value={`${col.stats.activeHullRep} HP/s`} valueClassName={cmpColor(col.stats.activeHullRep, (s) => s.activeHullRep, true)} />
                        <StatRow label="CPU" value={`${col.stats.cpuUsed} / ${col.stats.cpuMax} tf`} valueClassName={cmpColor(col.stats.cpuUsed, (s) => s.cpuUsed, false)} />
                        <StatRow label="Powergrid" value={`${col.stats.pgUsed} / ${col.stats.pgMax} MW`} valueClassName={cmpColor(col.stats.pgUsed, (s) => s.pgUsed, false)} />
                        <StatRow label="Calibration" value={`${col.stats.calibrationUsed} / ${col.stats.calibrationMax}`} valueClassName={cmpColor(col.stats.calibrationUsed, (s) => s.calibrationUsed, false)} />
                        <StatRow label="Cap Capacity" value={`${(col.stats.capCapacity ?? 0).toLocaleString()} GJ`} valueClassName={cmpColor(col.stats.capCapacity ?? 0, (s) => s.capCapacity ?? 0, true)} />
                        <StatRow label="Cap Stability" value={col.stats.capStablePct >= 100 ? 'Stable' : `${col.stats.capStablePct}%`} valueClassName={cmpColor(col.stats.capStablePct, (s) => s.capStablePct, true)} />
                        <StatRow label="Targeting" value={`${col.stats.targetingRangeKm} km`} valueClassName={cmpColor(col.stats.targetingRangeKm, (s) => s.targetingRangeKm, true)} />
                        <StatRow label="Scan Resolution" value={`${col.stats.scanResolution} mm`} valueClassName={cmpColor(col.stats.scanResolution, (s) => s.scanResolution, true)} />
                        <StatRow label="Drone Range" value={`${col.stats.droneControlRangeKm} km`} valueClassName={cmpColor(col.stats.droneControlRangeKm, (s) => s.droneControlRangeKm, true)} />
                        <StatRow label="Max Velocity" value={`${col.stats.maxVelocity} m/s`} valueClassName={cmpColor(col.stats.maxVelocity, (s) => s.maxVelocity, true)} />
                        <StatRow label="Align Time" value={`${col.stats.alignTimeSec} s`} valueClassName={cmpColor(col.stats.alignTimeSec, (s) => s.alignTimeSec, false)} />
                        <StatRow label="Warp Speed" value={`${col.stats.warpSpeedAu} AU/s`} valueClassName={cmpColor(col.stats.warpSpeedAu, (s) => s.warpSpeedAu, true)} />
                        <StatRow label="Volume" value={`${(col.stats.volumeM3 ?? 0).toLocaleString()} m3`} valueClassName={cmpColor(col.stats.volumeM3 ?? 0, (s) => s.volumeM3 ?? 0, false)} />
                        <StatRow label="Est. Value" value={formatIsk(col.stats.estimatedValue, true)} valueClassName={cmpColor(col.stats.estimatedValue, (s) => s.estimatedValue, false)} />
                      </div>
                      <div className="space-y-1 border-t border-eve-border/60 pt-2">
                        <div className="grid grid-cols-[24px_repeat(4,minmax(0,1fr))_46px] gap-1 text-center text-[9px] uppercase text-eve-muted">
                          <span />
                          <span>EM</span>
                          <span>TH</span>
                          <span>KI</span>
                          <span>EX</span>
                          <span className="text-right">EHP</span>
                        </div>
                        <ResistRow label="SH" resists={col.stats.resists.shield} ehp={col.stats.shieldHp} />
                        <ResistRow label="AR" resists={col.stats.resists.armor} ehp={col.stats.armorHp} />
                        <ResistRow label="HU" resists={col.stats.resists.hull} ehp={col.stats.hullHp} />
                      </div>
                    </div>
                    );
                  })}
                </div>
              </div>
            )}
        </ModalShell>
      )}

      {/* Confirm Strip Fit Modal */}
      <ConfirmModal
        open={stripConfirmOpen}
        title="Strip Current Fitting?"
        message="Are you sure you want to remove all modules, drones, and cargo from this ship?"
        confirmLabel="Yes, Strip Fit"
        variant="danger"
        onCancel={() => setStripConfirmOpen(false)}
        onConfirm={() => {
          setItems([]);
          setFitName('New Fit');
          setStripConfirmOpen(false);
        }}
      />

      {/* Confirm Load EFT Modal */}
      <ConfirmModal
        open={pendingEftRaw !== null}
        title="Replace Current Fitting?"
        message="Are you sure you want to load this EFT fitting? Your current fitted modules will be replaced."
        confirmLabel="Yes, Load Fit"
        variant="accent"
        onCancel={() => setPendingEftRaw(null)}
        onConfirm={() => {
          const raw = pendingEftRaw;
          setPendingEftRaw(null);
          if (raw) void executeImportEft(raw);
        }}
      />

      {/* Confirm Delete Local Fitting Modal */}
      <ConfirmModal
        open={pendingDeleteFit !== null}
        title="Delete Saved Fitting?"
        message={
          pendingDeleteFit
            ? `Delete local fitting "${pendingDeleteFit.name}" (${pendingDeleteFit.shipName})?`
            : ''
        }
        confirmLabel="Delete Fitting"
        variant="danger"
        onCancel={() => setPendingDeleteFit(null)}
        onConfirm={async () => {
          const target = pendingDeleteFit;
          setPendingDeleteFit(null);
          if (!target) return;
          const next = await window.eveLens.fitting.delete(target.id, effectiveCharId, 'all');
          setSavedFits(next);
          setStatusMsg(`Deleted "${target.name}".`);
        }}
      />

      {/* Save Fitting Modal */}
      {saveModalOpen && (
        <ModalShell
          onClose={() => setSaveModalOpen(false)}
          title="Save Fitting"
          maxWidthClass="max-w-md"
          bodyClassName="space-y-3 p-4"
          footer={
            <>
              <button
                type="button"
                onClick={() => setSaveModalOpen(false)}
                className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveLocal()}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent"
              >
                Save Fitting
              </button>
            </>
          }
        >
            <div className="space-y-2 text-xs">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-eve-muted">
                  Fitting Name
                </label>
                <input
                  type="text"
                  autoFocus
                  value={fitName}
                  onChange={(e) => setFitName(e.target.value)}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 pr-7 text-xs text-eve-text"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-eve-muted">
                  Scope
                </label>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      ['character', 'Character'],
                      ['corporation', 'Corporation'],
                      ['alliance', 'Alliance']
                    ] as Array<[FittingScope, string]>
                  ).map(([scopeId, lbl]) => (
                    <button
                      key={scopeId}
                      type="button"
                      onClick={() => setSaveScope(scopeId)}
                      className={`border py-1 text-[11px] font-semibold ${
                        saveScope === scopeId
                          ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              {saveScope !== 'character' && (
                <div>
                  <label className="mb-1 block text-[10px] uppercase tracking-wider text-eve-muted">
                    Corp / Alliance / Doctrine Label
                  </label>
                  <input
                    type="text"
                    value={saveOwnerLabel}
                    onChange={(e) => setSaveOwnerLabel(e.target.value)}
                    placeholder={saveScope === 'corporation' ? 'e.g. Corp Doctrine, Home Defense' : 'e.g. Alliance Mainline'}
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                  />
                </div>
              )}
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-eve-muted">
                  Label / Role
                </label>
                <div className="flex flex-wrap gap-1">
                  {FIT_LABELS.map((lbl) => (
                    <button
                      key={lbl}
                      type="button"
                      onClick={() => setSaveLabel(lbl)}
                      className={`border px-2 py-0.5 text-[11px] font-semibold ${
                        saveLabel === lbl
                          ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-eve-muted">
                  Description
                </label>
                <textarea
                  value={saveDescription}
                  onChange={(e) => setSaveDescription(e.target.value)}
                  rows={3}
                  placeholder="Optional notes, abyssal weather, target range, etc..."
                  className="w-full border border-eve-border bg-eve-bg p-2 text-xs text-eve-text"
                />
              </div>
            </div>
        </ModalShell>
      )}

      {/* Buy All (Multibuy) Modal */}
      {buyAllOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                Buy All - EVE Multibuy List
              </span>
              <button type="button" onClick={() => setBuyAllOpen(false)} className="text-eve-muted hover:text-eve-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            {(() => {
              const counts = new Map<string, number>();
              if (stats?.shipName) counts.set(stats.shipName, 1);
              for (const it of items) {
                const qty = it.slot === 'drone' || it.slot === 'cargo' ? Math.max(1, it.quantity) : 1;
                counts.set(it.typeName, (counts.get(it.typeName) ?? 0) + qty);
              }
              const lines = Array.from(counts.entries()).map(([name, qty]) => `${name} ${qty}`);
              return (
                <>
                  <textarea
                    readOnly
                    value={lines.join('\n')}
                    rows={12}
                    className="w-full border border-eve-border bg-eve-bg p-2.5 font-mono text-[11px] text-eve-text"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await window.eveLens.clipboard.writeText(lines.join('\n'));
                      setStatusMsg('Copied Multibuy list to clipboard (paste into EVE Multibuy).');
                      setBuyAllOpen(false);
                    }}
                    className="inline-flex w-full items-center justify-center gap-1.5 border border-emerald-500/60 bg-emerald-500/15 py-1.5 text-xs font-semibold text-emerald-300"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5" />
                    Copy for EVE Multibuy
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      )}

      {/* Right-Click Charge Picker Modal */}
      {chargePickerTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                Load Charge - {chargePickerTarget.moduleItem.typeName}
              </span>
              <button type="button" onClick={() => setChargePickerTarget(null)} className="text-eve-muted hover:text-eve-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-72 divide-y divide-eve-border/40 overflow-y-auto border border-eve-border bg-eve-bg/50">
              {chargePickerTarget.charges.map((ch) => (
                <div key={ch.typeId} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs hover:bg-eve-accent-muted/30">
                  <button
                    type="button"
                    onClick={() => {
                      loadChargeIntoSlot(
                        { typeId: ch.typeId, typeName: ch.typeName },
                        chargePickerTarget.slot,
                        chargePickerTarget.indexInSlot
                      );
                      setChargePickerTarget(null);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <EveIcon path={`types/${ch.typeId}/icon?size=64`} size={22} alt={ch.typeName} />
                    <span className="truncate text-eve-text">{ch.typeName}</span>
                  </button>
                </div>
              ))}
            </div>
            {chargePickerTarget.moduleItem.chargeTypeId && (
              <button
                type="button"
                onClick={() => {
                  const target = chargePickerTarget.moduleItem;
                  setItems((prev) =>
                    prev.map((i) =>
                      i === target ? { ...i, chargeTypeId: undefined, chargeName: undefined } : i
                    )
                  );
                  setChargePickerTarget(null);
                }}
                className="w-full border border-eve-danger/50 bg-eve-danger/10 py-1.5 text-xs font-semibold text-eve-danger"
              >
                Unload Current Charge
              </button>
            )}
          </div>
        </div>
      )}

      {/* Missing Skills & Skill Plan Modal */}
      {skillsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                Missing Skills ({stats?.missingSkills.length ?? 0})
              </span>
              <button type="button" onClick={() => setSkillsModalOpen(false)} className="text-eve-muted hover:text-eve-text">
                <X className="h-4 w-4" />
              </button>
            </div>
            {!stats?.missingSkills.length ? (
              <div className="py-4 text-center text-xs text-emerald-400">
                All required skills for this fitting are met!
              </div>
            ) : (
              <>
                <div className="max-h-64 divide-y divide-eve-border/40 overflow-y-auto border border-eve-border bg-eve-bg/50 text-xs">
                  {stats.missingSkills.map((sk) => (
                    <div key={sk.skillId} className="flex items-center justify-between gap-2 px-3 py-1.5">
                      <div className="min-w-0">
                        <div className="text-eve-text">{sk.skillName}</div>
                        {sk.prerequisites && sk.prerequisites.length > 0 && (
                          <div className="text-[10px] text-eve-muted">
                            Requires:{' '}
                            {sk.prerequisites
                              .map((p) => `${p.skillName} ${formatSkillLevelRoman(p.requiredLevel)}`)
                              .join(', ')}
                          </div>
                        )}
                      </div>
                      <span className="num-mono shrink-0 text-amber-300">
                        Lvl {sk.currentLevel} → {sk.requiredLevel}
                      </span>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void copySkillPlan()}
                  className="inline-flex w-full items-center justify-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted py-1.5 text-xs font-semibold text-eve-accent"
                >
                  <ClipboardCopy className="h-3.5 w-3.5" />
                  Copy Skill Plan (Paste into EVE Skill Plans)
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Simulated Implants Modal */}
      {implantModalOpen && (
        <ModalShell
          onClose={() => setImplantModalOpen(false)}
          title={`Simulated Implants (${cloneMode === 'custom' ? 'Custom' : cloneMode === 'none' ? 'No Implants' : cloneMode === 'active' ? 'Active Clone' : 'Jump Clone'})`}
          maxWidthClass="max-w-md"
          bodyClassName="space-y-3 p-4"
        >
            <input
              type="text"
              autoFocus
              value={implantQuery}
              onChange={async (e) => {
                const q = e.target.value;
                setImplantQuery(q);
                setImplantHits(q.length >= 2 ? await window.eveLens.sde.searchTypes(q, 20) : []);
              }}
              placeholder="Search implant (e.g. High-grade Amulet, Gnome, Squire)..."
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 pr-7 text-xs text-eve-text"
            />
            <div className="max-h-44 divide-y divide-eve-border/40 overflow-y-auto border border-eve-border bg-eve-bg/50">
              {implantHits.map((t) => (
                <button
                  key={t.typeId}
                  type="button"
                  onClick={async () => {
                    const base: FittingImplantInfoDto[] =
                      cloneMode === 'custom' ? simImplants : effectiveImplantDetails;
                    if (!base.some((i) => i.typeId === t.typeId)) {
                      let resolved: FittingImplantInfoDto = {
                        typeId: t.typeId,
                        name: t.typeName,
                        slot: null,
                        description: t.description ?? undefined
                      };
                      try {
                        const res = await window.eveLens.fitting.resolveImplants([t.typeId]);
                        if (res[0]) resolved = res[0];
                      } catch {
                        // fallback to basic info
                      }
                      setSimImplants([...base, resolved]);
                    } else {
                      setSimImplants(base);
                    }
                    setCloneMode('custom');
                    setImplantQuery('');
                    setImplantHits([]);
                  }}
                  className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                >
                  <EveIcon path={`types/${t.typeId}/icon?size=64`} size={20} alt={t.typeName} />
                  <span className="truncate text-eve-text">{t.typeName}</span>
                </button>
              ))}
            </div>
            {effectiveImplantDetails.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {effectiveImplantDetails.map((imp) => (
                  <span
                    key={imp.typeId}
                    title={[
                      `${imp.slot !== null ? `Slot S${imp.slot} · ` : ''}${imp.name}`,
                      ...(imp.effects ?? []),
                      ...(imp.description ? [imp.description] : [])
                    ].join('\n')}
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-panel px-2 py-0.5 text-[10px]"
                  >
                    {imp.slot !== null ? `S${imp.slot} ` : ''}
                    {imp.name}
                    <button
                      type="button"
                      onClick={() => {
                        const base: FittingImplantInfoDto[] =
                          cloneMode === 'custom' ? simImplants : effectiveImplantDetails;
                        setSimImplants(base.filter((x) => x.typeId !== imp.typeId));
                        setCloneMode('custom');
                      }}
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-eve-muted">
                No implants active in this clone preset. Search above to add custom implants.
              </div>
            )}
        </ModalShell>
      )}
    </div>
  );
}

function SlotGlyph({ slotType }: { slotType: SlotKind }) {
  if (slotType === 'high') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-eve-muted">
        <path fill="currentColor" d="M3 10h2v3H3zm4-3h2v6H7zm4-4h2v10h-2z" />
      </svg>
    );
  }
  if (slotType === 'mid') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-eve-muted">
        <path fill="currentColor" d="M4 6h8v2H4zm0 4h8v2H4z" />
      </svg>
    );
  }
  if (slotType === 'low') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-eve-muted">
        <path fill="currentColor" d="M3 7h10v2.5H3z" />
      </svg>
    );
  }
  if (slotType === 'rig') {
    return (
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 text-eve-muted">
        <path fill="none" stroke="currentColor" strokeWidth="1.4" d="M8 3l4.5 8h-9z" />
      </svg>
    );
  }
  return null;
}

const TrapezoidSlot = memo(function TrapezoidSlot({
  angleDeg,
  slotType,
  slotIndex,
  available,
  item,
  detail,
  isDragOver,
  onDragOver,
  onDragLeave,
  onDrop,
  onCycleState,
  onRemove,
  onToggleOffline,
  onToggleOverheat,
  onFindInBrowser,
  onOpenChargePicker,
  onClickEmpty
}: {
  angleDeg: number;
  slotType: SlotKind;
  slotIndex?: number;
  available: boolean;
  item?: FittingSlotItem;
  detail?: FittingModuleDetail;
  isDragOver: boolean;
  onDragOver: (e: React.DragEvent) => void;
  onDragLeave: (e: React.DragEvent) => void;
  onDrop: (e: React.DragEvent) => void;
  onCycleState: () => void;
  onRemove: () => void;
  onToggleOffline: () => void;
  onToggleOverheat: () => void;
  onFindInBrowser: () => void;
  onOpenChargePicker: () => void;
  onClickEmpty: () => void;
}) {
  const pos = polarTopDeg(CX, CY, SLOT_R, angleDeg);
  const leftPct = ((pos.x - VB_MIN) / VB_SIZE) * 100;
  const topPct = ((pos.y - VB_MIN) / VB_SIZE) * 100;

  const overflow = !available && Boolean(item);
  const canOffline = available && slotType !== 'rig' && slotType !== 'subsystem';
  const canOverheat = canOffline && detail?.maxState === 'overload';

  const frameStroke = overflow
    ? '#ef4444'
    : !available
      ? '#1a2433'
      : isDragOver
        ? '#38bdf8'
        : item
          ? item.offline
            ? '#475569'
            : item.inactive
              ? '#64748b'
              : item.overheated
                ? '#f97316'
                : '#22c55e'
          : '#33475e';

  const frameFill = overflow
    ? 'rgba(127,29,29,0.55)'
    : !available
      ? 'rgba(10,14,20,0.45)'
      : item
        ? item.offline || item.inactive
          ? 'rgba(15,23,36,0.9)'
          : item.overheated
            ? 'rgba(67,20,7,0.92)'
            : 'rgba(16,40,34,0.9)'
        : 'rgba(10,16,24,0.92)';

  const tooltipLines: string[] = [];
  if (item) {
    tooltipLines.push(
      item.typeName +
        (overflow
          ? ' [OVERFLOW - SLOT REMOVED BY SUBSYSTEM]'
          : item.offline
            ? ' [OFFLINE]'
            : item.inactive
              ? ' [INACTIVE · ONLINE]'
              : item.overheated
                ? ' [OVERHEATED]'
                : '')
    );
    if (item.chargeName) tooltipLines.push(`Charge: ${item.chargeName}`);
    if (detail) {
      if (slotType !== 'subsystem' && slotType !== 'rig') {
        tooltipLines.push(`CPU: ${detail.cpu} tf · PG: ${detail.pg} MW`);
      }
      if (detail.dps > 0) tooltipLines.push(`DPS: ${detail.dps}`);
      if (detail.optimalKm > 0 || detail.falloffKm > 0) {
        tooltipLines.push(`Range: ${detail.optimalKm} km + ${detail.falloffKm} km`);
      }
      if (detail.capPerSec > 0) tooltipLines.push(`Cap: -${detail.capPerSec} GJ/s (${detail.cycleSec}s)`);
      if (detail.subsystemBonuses && detail.subsystemBonuses.length > 0) {
        tooltipLines.push(...detail.subsystemBonuses);
      }
    }
    tooltipLines.push(
      overflow
        ? 'Hover Unfit (trash) to remove overflow module'
        : canOverheat
          ? 'Click: Cycle On / Heat / Off · Right-click: Ammo'
          : canOffline
            ? 'Click: Turn On / Off · Right-click: Ammo'
            : 'Rig / Subsystem slot'
    );
  }

  return (
    <div
      style={{
        left: `${leftPct}%`,
        top: `${topPct}%`,
        transform: `translate(-50%, -50%) rotate(${angleDeg}deg)`
      }}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
      onContextMenu={(e) => {
        if (!item) return;
        e.preventDefault();
        onOpenChargePicker();
      }}
      className={`group absolute h-[10.8%] w-[10.2%] hover:z-30 ${
        available || overflow ? '' : 'pointer-events-none opacity-45'
      }`}
    >
      <svg viewBox="0 0 46 48" className="pointer-events-none h-full w-full overflow-visible">
        <polygon
          points="5,4 41,4 37,44 9,44"
          fill={frameFill}
          stroke={frameStroke}
          strokeWidth={isDragOver ? 2.4 : 1.7}
          strokeLinejoin="round"
        />
      </svg>

      <div
        style={{ transform: `rotate(${-angleDeg}deg)` }}
        className="absolute inset-0 flex items-center justify-center"
      >
        {item ? (
          <div
            onClick={canOffline ? onCycleState : undefined}
            title={tooltipLines.join('\n')}
            draggable={Boolean(item)}
            onDragStart={(e) => {
              if (!item) return;
              e.dataTransfer.setData(
                'application/json',
                JSON.stringify({
                  typeId: item.typeId,
                  typeName: item.typeName,
                  slotKind: slotType,
                  fromSlot: slotType,
                  fromIndex: slotIndex
                })
              );
            }}
            className={`relative flex h-full w-full items-center justify-center rounded-full ${
              canOffline ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
            }`}
          >
            <EveIcon
              path={`types/${item.typeId}/icon?size=64`}
              size={40}
              alt={item.typeName}
              className={`pointer-events-none !h-[76%] !w-[76%] ${item.offline ? 'opacity-35 grayscale' : item.inactive ? 'opacity-65' : ''}`}
            />
            {item.chargeTypeId && (
              <div className="pointer-events-none absolute bottom-[6%] right-[6%] h-[38%] w-[38%] rounded-full border border-sky-400/80 bg-eve-bg p-[1px]">
                <EveIcon
                  path={`types/${item.chargeTypeId}/icon?size=32`}
                  size={16}
                  alt={item.chargeName ?? 'Charge'}
                  className="!h-full !w-full rounded-full"
                />
              </div>
            )}

            {/* Hover Action Bar */}
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute -top-7 left-1/2 z-40 hidden -translate-x-1/2 pb-1.5 group-hover:flex"
            >
              <div className="flex items-center gap-1 border border-eve-border-strong bg-eve-panel px-1.5 py-1 shadow-xl">
              {canOffline && (
                <button
                  type="button"
                  onClick={onToggleOffline}
                  title={item.inactive || item.offline ? 'Turn On' : 'Turn Off (Keep Online)'}
                  className={`p-1 hover:bg-eve-elevated ${
                    item.inactive || item.offline ? 'text-eve-muted' : 'text-emerald-400'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                </button>
              )}
              {canOverheat && (
                <button
                  type="button"
                  onClick={onToggleOverheat}
                  title={item.overheated ? 'Stop Overheat' : 'Overheat'}
                  className={`p-1 hover:bg-eve-elevated ${
                    item.overheated ? 'text-orange-400' : 'text-eve-text hover:text-orange-300'
                  }`}
                >
                  <Flame className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onFindInBrowser}
                title="Find in Browser"
                className="p-1 text-eve-text hover:bg-eve-elevated hover:text-eve-accent"
              >
                <Search className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemove}
                title="Unfit Module"
                className="p-1 text-eve-text hover:bg-eve-danger hover:text-white"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              </div>
            </div>
          </div>
        ) : (
          available && (
            <button
              type="button"
              onClick={onClickEmpty}
              title={`Empty ${slotType.toUpperCase()} slot - drag module here or click to filter`}
              className="flex h-full w-full items-center justify-center rounded-full"
            >
              <SlotGlyph slotType={slotType} />
            </button>
          )
        )}
      </div>
    </div>
  );
});

function ResistRow({ label, resists, ehp }: { label: string; resists: [number, number, number, number]; ehp: number }) {
  const colors = ['bg-sky-500', 'bg-red-500', 'bg-slate-400', 'bg-amber-500'];
  const bgColors = ['bg-sky-950/60', 'bg-red-950/60', 'bg-slate-800/60', 'bg-amber-950/60'];
  return (
    <div className="grid grid-cols-[20px_1fr_54px] items-center gap-1">
      <span className="font-bold text-eve-muted">{label}</span>
      <div className="grid grid-cols-4 gap-1">
        {resists.map((pct, i) => (
          <div key={i} className={`relative h-4 overflow-hidden ${bgColors[i]}`}>
            <div className={`h-full ${colors[i]} opacity-75`} style={{ width: `${Math.min(100, Math.max(0, pct))}%` }} />
            <span className="num-mono absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white drop-shadow">
              {pct}%
            </span>
          </div>
        ))}
      </div>
      <span className="num-mono text-right text-[10px] text-eve-text">{(ehp / 1000).toFixed(2)}k</span>
    </div>
  );
}

function StatSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border border-eve-border bg-eve-bg/60 p-2.5">
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">{title}</div>
      {children}
    </div>
  );
}

function StatRow({ label, value, valueClassName }: { label: string; value: string; valueClassName?: string }) {
  return (
    <div className="flex justify-between">
      <span className="text-eve-muted">{label}</span>
      <span className={`num-mono ${valueClassName ?? 'text-eve-text'}`}>{value}</span>
    </div>
  );
}

function ResourceBar({ label, used, max, unit }: { label: string; used: number; max: number; unit: string }) {
  const state = getResourceState(used, max);
  return (
    <div className="space-y-0.5">
      <div className="flex justify-between text-[11px]">
        <span className="text-eve-muted">{label}</span>
        <span className={`num-mono font-semibold ${state.textClass}`}>
          {used} / {max} {unit}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden bg-eve-bg">
        <div className={`h-full transition-all ${state.barClass}`} style={{ width: `${state.pct}%` }} />
      </div>
    </div>
  );
}
