import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ClipboardCopy,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Star,
  Syringe,
  Trash2
} from 'lucide-react';
import type { SkillCatalogEntryDto } from '@shared/types/modules-data';
import {
  applyExtractionPlanTemplate,
  buildPrereqMapFromCatalog,
  computeFarmEconomics,
  computePilotSpPerHour,
  computePlanWeightedSpPerHour,
  computeSkillLevelProgress,
  computeSkillPlanRemap,
  DEFAULT_FARM_ECONOMICS,
  evaluatePilotRemapStatus,
  EXTRACTION_PLAN_TEMPLATES_KEY,
  type ExtractionPlanTemplate,
  type ExtractorSourceMode,
  FARM_ECONOMICS_KEY,
  type FarmSlotKind,
  formatExtractionPlanForEve,
  formatSkillLevelRoman,
  getDefaultExtractionPlan,
  type InjectorSellMode,
  type MptcSourceMode,
  type OmegaFundingMode,
  setDefaultExtractionPlan,
  type SkillFarmEconomicsConfig,
  type SkillFarmMarketQuotes,
  sortSkillsByDependency
} from '@shared/utils/skillDependencies';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { EveSkillPips } from '@/core/components/EveSkillPips';
import { useAccounts } from '@/core/contexts/AccountContext';
import { sortCharactersByName } from '@/core/hooks/useSyncedPilot';

const FARMERS_KEY = 'eveLens:spFarmerIds';
const OMEGA_KEY = 'eveLens:omegaExpiries';
const BOOSTERS_KEY = 'eveLens:spBoosters';
const OWNED_PLEX_KEY = 'eveLens:ownedPlexByAccount';
const FREE_SP_CLAIMED_KEY = 'eveLens:freeSpClaimedWeek';
const CUSTOM_PLEX_KEY = 'eveLens:customPlexPrice';
const EXTRACTION_LOG_KEY = 'eveLens:extractionHistory';
const FARMER_PILOT_CACHE_KEY = 'eveLens:spFarmerPilotDataCache:v1';
const PLAN_TEMPLATES_KEY = EXTRACTION_PLAN_TEMPLATES_KEY;
const JITA_REGION_ID = 10000002;

const PLEX_ID = 44992;
const EXTRACTOR_ID = 40519;
const INJECTOR_ID = 40520;
const MPTC_ID = 34133;
const EXTRACT_ALL_FLOOR_SP = 5_500_000;
const EVE_MIN_SP = 5_000_000;

const SUGGESTED_SKILLS = [
  'Cybernetics V (for +5 Implants)',
  'Biology V (for Cerebral Accelerators)',
  'Gunnery / Missile / Drone Support V (Perception/Willpower)',
  'Navigation / Spaceship Command V (Perception/Willpower)',
  'Engineering / Electronics V (Intelligence/Memory)'
];

function getCurrentTuesdayWeekKey(): string {
  const now = new Date();
  const day = now.getUTCDay(); // 2 = Tuesday
  const diff = (day + 7 - 2) % 7;
  const tues = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - diff, 11, 0, 0));
  if (now.getTime() < tues.getTime()) tues.setUTCDate(tues.getUTCDate() - 7);
  return tues.toISOString().slice(0, 10);
}

interface FarmerPilotData {
  characterId: number;
  characterName: string;
  accountGroup: string;
  totalSp: number;
  queueHoursLeft: number;
  currentSkill: string;
  currentProgressPct: number;
  implants: string[];
  hasTrainingImplants: boolean;
  cloneHasImplants: boolean;
  attributes: { per: number; wil: number; int: number; mem: number; cha: number } | null;
}

function fmtIsk(v: number): string {
  const safe = Object.is(v, -0) || v === 0 ? 0 : v;
  if (Math.abs(safe) >= 1_000_000_000) return `${(safe / 1_000_000_000).toFixed(2)} B`;
  if (Math.abs(safe) >= 1_000_000) return `${(safe / 1_000_000).toFixed(2)} M`;
  return Math.round(safe).toLocaleString();
}

export interface PilotFarmPlan {
  keepSpM: number;
  extractAll: boolean;
  selectedSkillIds: number[];
}

const DEFAULT_PILOT_PLAN: PilotFarmPlan = {
  keepSpM: 5.5,
  extractAll: true,
  selectedSkillIds: []
};

export function SkillFarmingTab() {
  const { characters, accounts } = useAccounts();
  const [farmerIds, setFarmerIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(FARMERS_KEY);
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [addCharId, setAddCharId] = useState<string>('');
  const [pilotData, setPilotData] = useState<Record<number, FarmerPilotData>>(() => {
    try {
      const raw = localStorage.getItem(FARMER_PILOT_CACHE_KEY);
      return raw ? (JSON.parse(raw) as Record<number, FarmerPilotData>) : {};
    } catch {
      return {};
    }
  });
  const [loading, setLoading] = useState(false);
  const [pendingRemoveFarmer, setPendingRemoveFarmer] = useState<{
    characterId: number;
    characterName: string;
  } | null>(null);

  const [omegaDates, setOmegaDates] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(OMEGA_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [boosters, setBoosters] = useState<Record<number, string>>(() => {
    try {
      const raw = localStorage.getItem(BOOSTERS_KEY);
      return raw ? (JSON.parse(raw) as Record<number, string>) : {};
    } catch {
      return {};
    }
  });
  const [ownedPlex, setOwnedPlex] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(OWNED_PLEX_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [pilotPlans, setPilotPlans] = useState<Record<number, PilotFarmPlan>>(() => {
    try {
      const raw = localStorage.getItem('eveLens:pilotFarmPlans:v1');
      return raw ? (JSON.parse(raw) as Record<number, PilotFarmPlan>) : {};
    } catch {
      return {};
    }
  });
  const [pilotSkillsMap, setPilotSkillsMap] = useState<Record<number, SkillCatalogEntryDto[]>>({});
  const [openSkillPickerCharId, setOpenSkillPickerCharId] = useState<number | null>(null);
  const [skillPickerSearch, setSkillPickerSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  useEffect(() => {
    localStorage.setItem('eveLens:pilotFarmPlans:v1', JSON.stringify(pilotPlans));
  }, [pilotPlans]);

  useEffect(() => {
    try {
      localStorage.setItem(FARMER_PILOT_CACHE_KEY, JSON.stringify(pilotData));
    } catch {
      // ignore storage quota
    }
  }, [pilotData]);

  const getPilotPlan = (charId: number): PilotFarmPlan => pilotPlans[charId] ?? DEFAULT_PILOT_PLAN;
  const updatePilotPlan = (charId: number, patch: Partial<PilotFarmPlan>) => {
    setPilotPlans((prev) => ({
      ...prev,
      [charId]: { ...(prev[charId] ?? DEFAULT_PILOT_PLAN), ...patch }
    }));
  };
  const [freeSpClaimed, setFreeSpClaimed] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(FREE_SP_CLAIMED_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [customPlexInput, setCustomPlexInput] = useState<string>(
    () => localStorage.getItem(CUSTOM_PLEX_KEY) ?? ''
  );

  const [prices, setPrices] = useState<SkillFarmMarketQuotes>({
    plexSell: 5_500_000,
    extractorSell: 450_000_000,
    extractorBuy: 430_000_000,
    injectorSell: 920_000_000,
    injectorBuy: 880_000_000,
    mptcSell: 2_600_000_000,
    mptcBuy: 2_500_000_000
  });
  const [economics, setEconomics] = useState<SkillFarmEconomicsConfig>(() => {
    try {
      const raw = localStorage.getItem(FARM_ECONOMICS_KEY);
      return raw ? { ...DEFAULT_FARM_ECONOMICS, ...(JSON.parse(raw) as Partial<SkillFarmEconomicsConfig>) } : DEFAULT_FARM_ECONOMICS;
    } catch {
      return DEFAULT_FARM_ECONOMICS;
    }
  });

  const [invExtractors, setInvExtractors] = useState(0);
  const [invInjectors, setInvInjectors] = useState(0);
  const [invMptc, setInvMptc] = useState(0);
  const [extractionLog, setExtractionLog] = useState<
    Array<{ id: string; pilot: string; date: string; profitIsk: number }>
  >(() => {
    try {
      const raw = localStorage.getItem(EXTRACTION_LOG_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [planTemplates, setPlanTemplates] = useState<ExtractionPlanTemplate[]>(() => {
    try {
      const raw = localStorage.getItem(PLAN_TEMPLATES_KEY);
      return raw ? (JSON.parse(raw) as ExtractionPlanTemplate[]) : [];
    } catch {
      return [];
    }
  });
  const [planManagerOpen, setPlanManagerOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<{
    id: string | null;
    name: string;
    skillIds: number[];
  } | null>(null);
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateExpandedGroups, setTemplateExpandedGroups] = useState<Record<string, boolean>>({});
  const [saveAsPlanName, setSaveAsPlanName] = useState('');
  const [templateFeedback, setTemplateFeedback] = useState<string | null>(null);
  const [pendingDeleteTemplate, setPendingDeleteTemplate] = useState<ExtractionPlanTemplate | null>(null);
  const [fallbackCatalog, setFallbackCatalog] = useState<SkillCatalogEntryDto[]>([]);
  const [bulkAdding, setBulkAdding] = useState(false);

  const defaultPlan = useMemo(() => getDefaultExtractionPlan(planTemplates), [planTemplates]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAN_TEMPLATES_KEY, JSON.stringify(planTemplates));
    } catch {
      // ignore storage quota
    }
  }, [planTemplates]);

  const referenceCatalog = useMemo(() => {
    for (const list of Object.values(pilotSkillsMap)) {
      if (list && list.length > 0) return list;
    }
    return fallbackCatalog;
  }, [pilotSkillsMap, fallbackCatalog]);

  useEffect(() => {
    if ((!planManagerOpen && !editingTemplate) || referenceCatalog.length > 0 || characters.length === 0) {
      return;
    }
    void window.eveLens.skills
      .getSkillMonitor(characters[0].characterId)
      .then((res) => {
        if (res.skills?.length) setFallbackCatalog(res.skills);
      })
      .catch(() => {});
  }, [planManagerOpen, editingTemplate, referenceCatalog.length, characters]);

  const saveReusableTemplate = useCallback((name: string, skillIds: number[], editId: string | null = null) => {
    const trimmed = name.trim();
    const deduped = Array.from(new Set(skillIds));
    if (!trimmed || deduped.length === 0) return false;
    setPlanTemplates((prev) => {
      if (editId) {
        return prev.map((t) => (t.id === editId ? { ...t, name: trimmed, skillIds: deduped } : t));
      }
      const existing = prev.find((t) => t.name.toLowerCase() === trimmed.toLowerCase());
      if (existing) {
        return prev.map((t) => (t.id === existing.id ? { ...t, name: trimmed, skillIds: deduped } : t));
      }
      return [...prev, { id: `plan-${Date.now()}`, name: trimmed, skillIds: deduped }];
    });
    setTemplateFeedback(`Saved "${trimmed}"`);
    setTimeout(() => setTemplateFeedback(null), 2000);
    return true;
  }, []);

  useEffect(() => {
    localStorage.setItem(FARMERS_KEY, JSON.stringify(farmerIds));
  }, [farmerIds]);

  useEffect(() => {
    const syncOmega = () => {
      try {
        const raw = localStorage.getItem(OMEGA_KEY);
        setOmegaDates(raw ? (JSON.parse(raw) as Record<string, string>) : {});
      } catch {
        setOmegaDates({});
      }
    };
    window.addEventListener('eveLens:omegaExpiriesUpdated', syncOmega);
    window.addEventListener('storage', syncOmega);
    return () => {
      window.removeEventListener('eveLens:omegaExpiriesUpdated', syncOmega);
      window.removeEventListener('storage', syncOmega);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(BOOSTERS_KEY, JSON.stringify(boosters));
  }, [boosters]);

  useEffect(() => {
    localStorage.setItem(OWNED_PLEX_KEY, JSON.stringify(ownedPlex));
  }, [ownedPlex]);

  useEffect(() => {
    localStorage.setItem(FREE_SP_CLAIMED_KEY, JSON.stringify(freeSpClaimed));
  }, [freeSpClaimed]);

  useEffect(() => {
    localStorage.setItem(CUSTOM_PLEX_KEY, customPlexInput);
  }, [customPlexInput]);

  useEffect(() => {
    localStorage.setItem(EXTRACTION_LOG_KEY, JSON.stringify(extractionLog));
  }, [extractionLog]);

  useEffect(() => {
    try {
      localStorage.setItem(FARM_ECONOMICS_KEY, JSON.stringify(economics));
    } catch {
      // ignore storage quota
    }
  }, [economics]);

  const loadMarketAndAssets = useCallback(async () => {
    try {
      const q = await window.eveLens.market.getQuotesForTypes(JITA_REGION_ID, [
        PLEX_ID,
        EXTRACTOR_ID,
        INJECTOR_ID,
        MPTC_ID
      ]);
      setPrices({
        plexSell: q[PLEX_ID]?.sellMin || 5_500_000,
        extractorSell: q[EXTRACTOR_ID]?.sellMin || 450_000_000,
        extractorBuy: q[EXTRACTOR_ID]?.buyMax || q[EXTRACTOR_ID]?.sellMin || 430_000_000,
        injectorSell: q[INJECTOR_ID]?.sellMin || q[INJECTOR_ID]?.buyMax || 920_000_000,
        injectorBuy: q[INJECTOR_ID]?.buyMax || q[INJECTOR_ID]?.sellMin || 880_000_000,
        mptcSell: q[MPTC_ID]?.sellMin || 2_600_000_000,
        mptcBuy: q[MPTC_ID]?.buyMax || q[MPTC_ID]?.sellMin || 2_500_000_000
      });
    } catch {
      // ignore
    }

    // Auto-pull Extractors, Injectors, MPTCs from locally synced character/corp assets
    try {
      const localAssets = await window.eveLens.assets.list(null, true).catch(() => []);
      let ext = 0;
      let inj = 0;
      let mptc = 0;
      for (const a of localAssets) {
        if (a.typeId === EXTRACTOR_ID) ext += a.quantity;
        else if (a.typeId === INJECTOR_ID) inj += a.quantity;
        else if (a.typeId === MPTC_ID) mptc += a.quantity;
      }
      setInvExtractors(ext);
      setInvInjectors(inj);
      setInvMptc(mptc);
    } catch {
      // ignore
    }
  }, []);

  const loadFarmers = useCallback(async (forceRefresh = false) => {
    if (farmerIds.length === 0) {
      setPilotData({});
      return;
    }
    setLoading(true);
    try {
      const results = await Promise.all(
        farmerIds.map(async (cid) => {
          const c = characters.find((x) => x.characterId === cid);
          if (!c) return null;
          const acc = accounts.find((a) => a.id === (c as { accountId?: number }).accountId);
          const accGroup = acc?.label?.trim() || (c as { accountName?: string }).accountName?.trim() || 'Default Account';

          const [monitor, clones] = await Promise.all([
            window.eveLens.skills.getSkillMonitor(cid).catch(() => null),
            window.eveLens.fitting.getPilotClones(cid, forceRefresh).catch(() => null)
          ]);

          if (monitor?.skills?.length) {
            setPilotSkillsMap((prev) => ({ ...prev, [cid]: monitor.skills }));
          }

          const now = Date.now();
          let queueHoursLeft = 0;
          let currentSkill = 'Queue Empty';
          let currentProgressPct = 0;
          if (monitor?.queue && monitor.queue.length > 0) {
            const last = monitor.queue[monitor.queue.length - 1];
            if (last?.finishDate) {
              queueHoursLeft = Math.max(0, (new Date(last.finishDate).getTime() - now) / 3_600_000);
            }
            const first = monitor.queue[0];
            if (first) {
              currentSkill = `${first.skillName} ${first.finishedLevel}`;
              if (first.startDate && first.finishDate) {
                const s = new Date(first.startDate).getTime();
                const e = new Date(first.finishDate).getTime();
                if (e > s) currentProgressPct = Math.min(100, Math.max(0, ((now - s) / (e - s)) * 100));
              }
            }
          }

          const monitorImplants = monitor?.implants?.map((i) => i.name) ?? [];
          const cloneImplants = clones?.activeImplants?.map((i) => i.name) ?? [];
          const implantNames = monitorImplants.length > 0 ? monitorImplants : cloneImplants;
          const cloneHasImplants = Boolean(
            clones?.jumpClones?.some((jc) => jc.implants.length >= 2)
          );

          return {
            cid,
            characterName: c.characterName,
            accGroup,
            monitor,
            clones,
            queueHoursLeft,
            currentSkill,
            currentProgressPct,
            implantNames,
            cloneHasImplants
          };
        })
      );

      setPilotData((prev) => {
        const next: Record<number, FarmerPilotData> = {};
        for (const r of results) {
          if (!r) continue;
          const prevEntry = prev[r.cid];
          if (!r.monitor && !r.clones) {
            if (prevEntry) {
              next[r.cid] = {
                ...prevEntry,
                characterName: r.characterName,
                accountGroup: r.accGroup
              };
            }
            continue;
          }

          const usePrevSkills = Boolean(r.monitor && r.monitor.totalSp === 0 && prevEntry && prevEntry.totalSp > 0);
          const totalSp = usePrevSkills
            ? prevEntry!.totalSp
            : r.monitor?.totalSp ?? prevEntry?.totalSp ?? 0;
          const queueHoursLeft = usePrevSkills
            ? prevEntry!.queueHoursLeft
            : r.monitor
              ? r.queueHoursLeft
              : prevEntry?.queueHoursLeft ?? 0;
          const currentSkill = usePrevSkills
            ? prevEntry!.currentSkill
            : r.monitor
              ? r.currentSkill
              : prevEntry?.currentSkill ?? 'Queue Empty';
          const currentProgressPct = usePrevSkills
            ? prevEntry!.currentProgressPct
            : r.monitor
              ? r.currentProgressPct
              : prevEntry?.currentProgressPct ?? 0;

          const usePrevImplants = r.implantNames.length === 0 && !r.clones && Boolean(prevEntry?.implants?.length);
          const implants = usePrevImplants ? prevEntry!.implants : r.implantNames;
          const hasTrainingImplants = implants.length >= 2;
          const cloneHasImplants = r.clones ? r.cloneHasImplants : prevEntry?.cloneHasImplants ?? false;

          const attributes = r.monitor?.attributes
            ? {
                per: r.monitor.attributes.perception,
                wil: r.monitor.attributes.willpower,
                int: r.monitor.attributes.intelligence,
                mem: r.monitor.attributes.memory,
                cha: r.monitor.attributes.charisma
              }
            : prevEntry?.attributes ?? null;

          next[r.cid] = {
            characterId: r.cid,
            characterName: r.characterName,
            accountGroup: r.accGroup,
            totalSp,
            queueHoursLeft,
            currentSkill,
            currentProgressPct,
            implants,
            hasTrainingImplants,
            cloneHasImplants,
            attributes
          };
        }
        return next;
      });
    } finally {
      setLoading(false);
    }
  }, [farmerIds, characters, accounts]);

  useEffect(() => {
    void loadMarketAndAssets();
  }, [loadMarketAndAssets]);

  useEffect(() => {
    void loadFarmers();
  }, [loadFarmers]);

  const groupedFarmers = useMemo(() => {
    const byAcc = new Map<string, FarmerPilotData[]>();
    for (const cid of farmerIds) {
      const d = pilotData[cid];
      if (!d) continue;
      const list = byAcc.get(d.accountGroup) ?? [];
      list.push(d);
      byAcc.set(d.accountGroup, list);
    }
    const ordered: Array<[string, FarmerPilotData[]]> = [];
    const seen = new Set<string>();
    for (const acc of accounts) {
      const label = acc.label?.trim() || 'Default Account';
      if (seen.has(label)) continue;
      const list = byAcc.get(label);
      if (list && list.length > 0) {
        ordered.push([label, list]);
        seen.add(label);
      }
    }
    for (const [label, list] of byAcc.entries()) {
      if (!seen.has(label)) ordered.push([label, list]);
    }
    return ordered;
  }, [farmerIds, pilotData, accounts]);

  const effectivePlex = Number(customPlexInput) > 0 ? Number(customPlexInput) : prices.plexSell;
  const spPerHr5 = 2700;
  const baselineEcon = computeFarmEconomics(economics, prices, effectivePlex, spPerHr5, 'omega');
  const mptcBaselineEcon = computeFarmEconomics(economics, prices, effectivePlex, spPerHr5, 'mptc');
  const pilotMetrics = useMemo(() => {
    const byCharId = new Map<
      number,
      { spPerHr: number; slotKind: FarmSlotKind; econ: ReturnType<typeof computeFarmEconomics> }
    >();
    const byAccount = new Map<
      string,
      { omegaCount: number; mptcCount: number; netMonthlyProfitIsk: number }
    >();
    let count = 0;
    let omegaSlots = 0;
    let mptcSlots = 0;
    let totalMonthlyNet = 0;

    for (const [accountName, pilots] of groupedFarmers) {
      let acctOmega = 0;
      let acctMptc = 0;
      let acctNet = 0;
      pilots.forEach((p, idx) => {
        const slotKind: FarmSlotKind = idx === 0 ? 'omega' : 'mptc';
        const plan = getPilotPlan(p.characterId);
        const allSkills = pilotSkillsMap[p.characterId] ?? [];
        const selected = allSkills.filter((s) => plan.selectedSkillIds.includes(s.skillId));
        const spPerHr = !plan.extractAll
          ? computePlanWeightedSpPerHour(p.attributes, selected)
          : computePilotSpPerHour(p.attributes);
        const econ = computeFarmEconomics(economics, prices, effectivePlex, spPerHr, slotKind);
        byCharId.set(p.characterId, { spPerHr, slotKind, econ });
        count += 1;
        if (slotKind === 'omega') {
          omegaSlots += 1;
          acctOmega += 1;
        } else {
          mptcSlots += 1;
          acctMptc += 1;
        }
        acctNet += econ.netMonthlyProfitIsk;
        totalMonthlyNet += econ.netMonthlyProfitIsk;
      });
      byAccount.set(accountName, {
        omegaCount: acctOmega,
        mptcCount: acctMptc,
        netMonthlyProfitIsk: acctNet
      });
    }

    const avgNet = count > 0 ? totalMonthlyNet / count : baselineEcon.netMonthlyProfitIsk;
    return {
      count,
      accountCount: groupedFarmers.length,
      omegaSlots,
      mptcSlots,
      byCharId,
      byAccount,
      avgNet,
      totalMonthlyNet
    };
  }, [groupedFarmers, pilotPlans, pilotSkillsMap, economics, prices, effectivePlex, baselineEcon.netMonthlyProfitIsk]);

  const nesExtractorIsk = 195 * effectivePlex;
  const nesSaleExtractorIsk = 112 * effectivePlex;
  const cheapestExtractorLabel =
    nesSaleExtractorIsk < prices.extractorSell && economics.extractorSource === 'nes_sale_112'
      ? 'NES Sale (112 PLEX)'
      : prices.extractorSell <= nesExtractorIsk
        ? 'Jita Market'
        : 'NES (195 PLEX)';

  const totalOwnedPlex = Object.values(ownedPlex).reduce(
    (sum, v) => sum + Math.max(0, Number(v) || 0),
    0
  );

  const weekKey = getCurrentTuesdayWeekKey();
  const availableToAdd = characters.filter((c) => !farmerIds.includes(c.characterId));

  const handleAddAllAbove55M = useCallback(async () => {
    if (bulkAdding || availableToAdd.length === 0) return;
    setBulkAdding(true);
    try {
      const qualifiedIds: number[] = [];
      for (const c of availableToAdd) {
        let totalSp = 0;
        const cached = pilotData[c.characterId];
        if (cached && cached.totalSp > 0) {
          totalSp = cached.totalSp;
        } else {
          const dbSkills = await window.eveLens.db
            .getCharacterSkills(c.characterId)
            .catch(() => null);
          if (dbSkills && dbSkills.totalSp > 0) {
            totalSp = dbSkills.totalSp;
          } else {
            const monitor = await window.eveLens.skills
              .getSkillMonitor(c.characterId)
              .catch(() => null);
            totalSp = monitor?.totalSp ?? 0;
          }
        }
        if (totalSp > EXTRACT_ALL_FLOOR_SP) {
          qualifiedIds.push(c.characterId);
        }
      }

      if (qualifiedIds.length === 0) {
        setTemplateFeedback('No additional characters with >5.5M SP found');
        setTimeout(() => setTemplateFeedback(null), 3000);
        return;
      }

      setFarmerIds((prev) => {
        const existing = new Set(prev);
        const toAdd = qualifiedIds.filter((id) => !existing.has(id));
        return toAdd.length > 0 ? [...prev, ...toAdd] : prev;
      });

      if (defaultPlan) {
        setPilotPlans((prev) => {
          const next = { ...prev };
          for (const id of qualifiedIds) {
            next[id] = applyExtractionPlanTemplate(prev[id] ?? DEFAULT_PILOT_PLAN, defaultPlan);
          }
          return next;
        });
      }

      setTemplateFeedback(
        `Added ${qualifiedIds.length} farmer${qualifiedIds.length === 1 ? '' : 's'} >5.5M SP${
          defaultPlan ? ` using "${defaultPlan.name}"` : ''
        }`
      );
      setTimeout(() => setTemplateFeedback(null), 3000);
    } finally {
      setBulkAdding(false);
    }
  }, [bulkAdding, availableToAdd, pilotData, defaultPlan]);

  return (
    <div className="h-full min-h-0 overflow-y-auto p-4">
      <div className="flex flex-col gap-3">
      {/* Top Bar: Add Farmer + Custom PLEX + Refresh */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={addCharId}
            onChange={(e) => setAddCharId(e.target.value)}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="">Select pilot to add as SP Farmer...</option>
            {sortCharactersByName(availableToAdd).map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.characterName}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!addCharId}
            onClick={() => {
              const id = Number(addCharId);
              if (id && !farmerIds.includes(id)) {
                setFarmerIds((prev) => [...prev, id]);
                if (defaultPlan) {
                  setPilotPlans((prev) =>
                    prev[id]
                      ? prev
                      : { ...prev, [id]: applyExtractionPlanTemplate(DEFAULT_PILOT_PLAN, defaultPlan) }
                  );
                }
                setAddCharId('');
              }
            }}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
            Add Farmer
          </button>
          <button
            type="button"
            disabled={bulkAdding || availableToAdd.length === 0}
            onClick={() => {
              void handleAddAllAbove55M();
            }}
            title={
              defaultPlan
                ? `Add all characters with >5.5M SP and apply default plan "${defaultPlan.name}"`
                : 'Add all characters with >5.5M SP (set a default plan in Saved Plans to auto-apply it)'
            }
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs font-medium text-eve-text hover:border-eve-accent hover:text-eve-accent disabled:opacity-40"
          >
            <Plus className="h-3 w-3 text-eve-accent" />
            {bulkAdding
              ? 'Checking SP...'
              : defaultPlan
                ? `Add All >5.5M (${defaultPlan.name})`
                : 'Add All >5.5M'}
          </button>
          {templateFeedback && !planManagerOpen && editingTemplate === null && openSkillPickerCharId === null && (
            <span className="text-[11px] text-emerald-300">{templateFeedback}</span>
          )}
          <label className="flex items-center gap-1.5 text-[11px] text-eve-muted">
            <span>Custom PLEX Price:</span>
            <input
              type="number"
              value={customPlexInput}
              onChange={(e) => setCustomPlexInput(e.target.value)}
              placeholder={String(Math.round(prices.plexSell))}
              className="w-24 border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
            />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setPlanManagerOpen(true)}
            className="inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs font-medium text-eve-text hover:border-eve-accent hover:text-eve-accent"
          >
            <Bookmark className="h-3.5 w-3.5 text-eve-accent" />
            Saved Plans ({planTemplates.length})
          </button>
          <button
            type="button"
            onClick={() => {
              void loadMarketAndAssets();
              void loadFarmers(true);
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-medium text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Skills
          </button>
        </div>
      </div>

      {/* Economics Assumptions Bar */}
      <div className="photon-panel flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[11px]">
        <label className="flex items-center gap-1.5 text-eve-muted">
          <span>Omega (Slot 1):</span>
          <select
            value={economics.omegaMode}
            onChange={(e) =>
              setEconomics((prev) => ({ ...prev, omegaMode: e.target.value as OmegaFundingMode }))
            }
            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          >
            <option value="plex_1m">1m Omega (500 PLEX)</option>
            <option value="plex_3m">3m Omega (400 PLEX/mo)</option>
            <option value="plex_6m">6m Omega (350 PLEX/mo)</option>
            <option value="plex_12m">12m Omega (300 PLEX/mo)</option>
            <option value="plex_24m">24m Omega (275 PLEX/mo)</option>
            <option value="plex_custom">Custom PLEX/mo</option>
            <option value="mptc">MPTC Slot</option>
            <option value="cash_zero">Cash / Utility (0 ISK)</option>
          </select>
        </label>
        {economics.omegaMode === 'plex_custom' && (
          <label className="flex items-center gap-1 text-eve-muted">
            <span>PLEX/mo:</span>
            <input
              type="number"
              min={0}
              value={economics.customPlexPerMonth}
              onChange={(e) =>
                setEconomics((prev) => ({
                  ...prev,
                  customPlexPerMonth: Math.max(0, Number(e.target.value) || 0)
                }))
              }
              className="w-16 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
            />
          </label>
        )}
        <label className="flex items-center gap-1.5 text-eve-muted">
          <span>MPTC (Slots 2-3):</span>
          <select
            value={economics.mptcSource ?? 'jita_sell'}
            onChange={(e) =>
              setEconomics((prev) => ({ ...prev, mptcSource: e.target.value as MptcSourceMode }))
            }
            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          >
            <option value="jita_sell">Jita Sell ({fmtIsk(prices.mptcSell)})</option>
            <option value="jita_buy">Jita Buy ({fmtIsk(prices.mptcBuy ?? prices.mptcSell)})</option>
            <option value="nes_350">NES (350 PLEX)</option>
            <option value="nes_250">NES Sale (250 PLEX)</option>
            <option value="custom_plex">Custom PLEX/mo</option>
            <option value="custom_isk">Custom ISK</option>
            <option value="bundle_zero">Bundle / Free (0 ISK)</option>
          </select>
        </label>
        {economics.mptcSource === 'custom_plex' && (
          <input
            type="number"
            min={0}
            value={economics.customMptcPlex ?? 350}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                customMptcPlex: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-16 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        )}
        {economics.mptcSource === 'custom_isk' && (
          <input
            type="number"
            min={0}
            value={economics.customMptcIsk ?? 2_000_000_000}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                customMptcIsk: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-24 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        )}
        <label className="flex items-center gap-1.5 text-eve-muted">
          <span>Extractor:</span>
          <select
            value={economics.extractorSource}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                extractorSource: e.target.value as ExtractorSourceMode
              }))
            }
            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          >
            <option value="jita_sell">Jita Sell ({fmtIsk(prices.extractorSell)})</option>
            <option value="jita_buy">Jita Buy ({fmtIsk(prices.extractorBuy)})</option>
            <option value="nes_195">NES (195 PLEX)</option>
            <option value="nes_sale_112">NES Sale (112 PLEX)</option>
            <option value="custom">Custom ISK</option>
          </select>
        </label>
        {economics.extractorSource === 'custom' && (
          <input
            type="number"
            min={0}
            value={economics.customExtractorIsk}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                customExtractorIsk: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-24 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        )}
        <label className="flex items-center gap-1.5 text-eve-muted">
          <span>Injector:</span>
          <select
            value={economics.injectorMode}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                injectorMode: e.target.value as InjectorSellMode
              }))
            }
            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          >
            <option value="jita_sell">Jita Sell ({fmtIsk(prices.injectorSell)})</option>
            <option value="jita_buy">Jita Buy ({fmtIsk(prices.injectorBuy)})</option>
            <option value="custom">Custom ISK</option>
          </select>
        </label>
        {economics.injectorMode === 'custom' && (
          <input
            type="number"
            min={0}
            value={economics.customInjectorIsk}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                customInjectorIsk: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-24 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        )}
        <label className="flex items-center gap-1 text-eve-muted">
          <span>Tax %:</span>
          <input
            type="number"
            min={0}
            step={0.1}
            value={economics.salesTaxPct}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                salesTaxPct: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-14 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        </label>
        <label className="flex items-center gap-1 text-eve-muted">
          <span>Broker %:</span>
          <input
            type="number"
            min={0}
            step={0.1}
            value={economics.brokerFeePct}
            onChange={(e) =>
              setEconomics((prev) => ({
                ...prev,
                brokerFeePct: Math.max(0, Number(e.target.value) || 0)
              }))
            }
            className="w-14 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
          />
        </label>
        <label className="flex cursor-pointer items-center gap-1.5 text-eve-muted hover:text-eve-text">
          <input
            type="checkbox"
            checked={economics.includeWeeklyNesSp}
            onChange={(e) =>
              setEconomics((prev) => ({ ...prev, includeWeeklyNesSp: e.target.checked }))
            }
          />
          <span>Weekly NES SP (+64k/mo)</span>
        </label>
      </div>

      {/* Economics & Market vs NES Strip */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">
            {pilotMetrics.count > 0
              ? `Expected Net Profit / Pilot · ${pilotMetrics.accountCount} Accts (${pilotMetrics.count} chars)`
              : 'Expected Net Profit / Pilot · Baseline (2700 SP/h)'}
          </div>
          {(() => {
            const safePerAcct =
              Object.is(pilotMetrics.avgNet, -0) || pilotMetrics.avgNet === 0
                ? 0
                : pilotMetrics.avgNet;
            const rawTotal = pilotMetrics.count === 0 ? 0 : pilotMetrics.totalMonthlyNet;
            const totalProfit = Object.is(rawTotal, -0) || rawTotal === 0 ? 0 : rawTotal;
            return (
              <div className="num-mono mt-0.5 flex flex-wrap items-center gap-1.5 text-sm font-bold">
                <span className={`whitespace-nowrap ${safePerAcct >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {safePerAcct > 0 ? '+' : ''}
                  {fmtIsk(safePerAcct)} ISK
                </span>
                <span className="text-eve-muted">·</span>
                <span className={`whitespace-nowrap ${totalProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  Total: {totalProfit > 0 ? '+' : ''}
                  {fmtIsk(totalProfit)} ISK
                </span>
              </div>
            );
          })()}
          <div className="mt-0.5 text-[10px] text-eve-muted">
            Ω:{' '}
            <strong className="whitespace-nowrap text-eve-text">
              {fmtIsk(baselineEcon.monthlySlotCostIsk)}
            </strong>{' '}
            (×{pilotMetrics.omegaSlots || 1})
            {pilotMetrics.mptcSlots > 0 && (
              <>
                {' · '}MPTC:{' '}
                <strong className="whitespace-nowrap text-eve-text">
                  {fmtIsk(mptcBaselineEcon.monthlySlotCostIsk)}
                </strong>{' '}
                (×{pilotMetrics.mptcSlots})
              </>
            )}
            {baselineEcon.maxPlexBreakEven !== null && (
              <>
                {' · '}Break-Even:{' '}
                <strong className="whitespace-nowrap text-sky-300">
                  {fmtIsk(baselineEcon.maxPlexBreakEven)} ISK
                </strong>
              </>
            )}
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Total Owned PLEX</div>
          <div className="num-mono mt-0.5 text-sm font-bold text-amber-300">
            {totalOwnedPlex.toLocaleString()} PLEX
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">
            Value: <strong className="whitespace-nowrap text-eve-text">{fmtIsk(totalOwnedPlex * effectivePlex)} ISK</strong>
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Market vs NES &amp; Margin</div>
          <div className="mt-0.5 text-[11px] text-eve-text">
            Extractor: <strong className="text-emerald-300">{cheapestExtractorLabel}</strong>
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">
            Net Margin/Inj:{' '}
            <strong
              className={`whitespace-nowrap ${
                baselineEcon.netMarginPerInjectorIsk >= 0 ? 'text-emerald-300' : 'text-rose-300'
              }`}
            >
              {baselineEcon.netMarginPerInjectorIsk > 0 ? '+' : ''}
              {fmtIsk(baselineEcon.netMarginPerInjectorIsk)} ISK
            </strong>
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Assets in Possession</div>
          <div className="num-mono mt-1 flex items-center gap-3 text-xs font-semibold text-eve-text">
            <span>Ext: {invExtractors}</span>
            <span>Inj: {invInjectors}</span>
            <span>MPTC: {invMptc}</span>
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">Auto-pulled from character assets</div>
        </div>
      </div>

      {/* Grouped Farmer Accounts */}
      {groupedFarmers.length === 0 ? (
        farmerIds.length > 0 ? (
          <div className="photon-panel flex flex-col items-center justify-center gap-2 p-6 text-center text-xs text-eve-muted">
            <RefreshCw className="h-5 w-5 animate-spin text-eve-accent" />
            <span>Loading skill farmer data from ESI...</span>
          </div>
        ) : (
          <div className="photon-panel p-6 text-center text-xs text-eve-muted">
            No skill farmer pilots selected yet. Pick a pilot above and click Add Farmer.
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
        {groupedFarmers.map(([accountName, pilots]) => {
          const isClaimed = freeSpClaimed[accountName] === weekKey;
          const acctStats = pilotMetrics.byAccount.get(accountName);
          return (
            <div key={accountName} className="shrink-0 border-2 border-eve-border-strong bg-eve-panel overflow-hidden">
              <div className="photon-header flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="truncate">
                    {accountName} ({pilots.length})
                  </span>
                  {acctStats && (
                    <span
                      className={`num-mono shrink-0 border px-1 py-0.5 text-[9px] font-semibold normal-case ${
                        acctStats.netMonthlyProfitIsk >= 0
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                      }`}
                      title={`${acctStats.omegaCount} Omega + ${acctStats.mptcCount} MPTC slot(s)`}
                    >
                      {acctStats.mptcCount > 0 ? `1Ω+${acctStats.mptcCount}M` : '1Ω'} ·{' '}
                      {acctStats.netMonthlyProfitIsk > 0 ? '+' : ''}
                      {fmtIsk(acctStats.netMonthlyProfitIsk)}/mo
                    </span>
                  )}
                  {!isClaimed ? (
                    <span
                      className="inline-flex shrink-0 items-center gap-1 text-[10px] font-normal normal-case"
                      title="Weekly Free SP on NES Reminder"
                    >
                      <span className="text-white">NES Free SP</span>
                      <button
                        type="button"
                        onClick={() =>
                          setFreeSpClaimed((prev) => ({ ...prev, [accountName]: weekKey }))
                        }
                        className="border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300 hover:bg-amber-500/25"
                        title="Click when Weekly Free SP (NES) is claimed on this account"
                      >
                        Claim
                      </button>
                    </span>
                  ) : (
                    <span className="shrink-0 border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.5 text-[10px] text-emerald-300">
                      SP Claimed
                    </span>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2 font-normal normal-case">
                  <label className="flex items-center gap-1 text-[10px] text-eve-muted">
                    <span>PLEX:</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={ownedPlex[accountName] ?? ''}
                      onChange={(e) =>
                        setOwnedPlex((prev) => ({
                          ...prev,
                          [accountName]: e.target.value.replace(/[^0-9]/g, '')
                        }))
                      }
                      placeholder="0"
                      className="w-16 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-amber-300"
                    />
                  </label>
                </div>
              </div>
              <div className="divide-y divide-eve-border/50">
                {pilots.map((p) => {
                  const plan = getPilotPlan(p.characterId);
                  const excessAbove55 = Math.max(0, p.totalSp - EXTRACT_ALL_FLOOR_SP);
                  const excessAboveMin = Math.max(0, p.totalSp - EVE_MIN_SP);
                  const allSkills = pilotSkillsMap[p.characterId] ?? [];
                  const prereqMap = buildPrereqMapFromCatalog(allSkills);
                  const trainedLevelById = new Map(allSkills.map((s) => [s.skillId, s.trainedLevel]));
                  const selectedSkills = sortSkillsByDependency(
                    allSkills.filter((s) => plan.selectedSkillIds.includes(s.skillId)),
                    prereqMap
                  );
                  const selectedSkillsSp = selectedSkills.reduce(
                    (sum, s) => sum + s.skillpointsInSkill,
                    0
                  );
                  const topExtractableSkills = [...allSkills]
                    .filter((s) => s.skillpointsInSkill > 0)
                    .sort((a, b) => b.skillpointsInSkill - a.skillpointsInSkill)
                    .slice(0, 20);
                  const pilotCalc = pilotMetrics.byCharId.get(p.characterId);
                  const pilotSpHr = pilotCalc?.spPerHr ?? spPerHr5;
                  const pilotSlotKind: FarmSlotKind = pilotCalc?.slotKind ?? 'omega';
                  const pilotEcon = pilotCalc?.econ ?? baselineEcon;
                  const extractableSp = plan.extractAll
                    ? excessAbove55
                    : Math.min(excessAboveMin, selectedSkillsSp);
                  const readyExtractors = Math.floor(extractableSp / 500_000);
                  const spNeededForNext = 500_000 - (extractableSp % 500_000);
                  const hrsToExtract =
                    readyExtractors > 0
                      ? 0
                      : p.totalSp < (plan.extractAll ? EXTRACT_ALL_FLOOR_SP : EVE_MIN_SP)
                        ? Math.max(0, ((plan.extractAll ? EXTRACT_ALL_FLOOR_SP : EVE_MIN_SP) - p.totalSp) / pilotSpHr)
                        : spNeededForNext / pilotSpHr;
                  const hrsNextBlock = spNeededForNext / pilotSpHr;
                  const remapResult = !plan.extractAll ? computeSkillPlanRemap(selectedSkills) : null;
                  const remapStatus = evaluatePilotRemapStatus(p.attributes, remapResult);

                  return (
                    <div key={p.characterId} className="flex h-[480px] flex-col gap-2 p-2.5 text-xs">
                      <div className="flex shrink-0 flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span className="truncate font-bold text-eve-text">{p.characterName}</span>
                            <span className="num-mono shrink-0 text-[10px] text-eve-muted">
                              {(p.totalSp / 1_000_000).toFixed(2)}M SP
                            </span>
                            {omegaDates[accountName] ? (
                              <span className="num-mono shrink-0 border border-amber-400/40 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-300">
                                Ω {(() => {
                                  const d = Math.ceil(
                                    (new Date(omegaDates[accountName]).getTime() - Date.now()) /
                                      (1000 * 60 * 60 * 24)
                                  );
                                  return d > 0 ? `${d}d` : 'Exp';
                                })()}
                              </span>
                            ) : (
                              <span className="shrink-0 text-[9px] text-eve-muted">Ω Not set</span>
                            )}
                            {p.queueHoursLeft < 24 && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 border border-eve-danger/60 bg-eve-danger/15 px-1 py-0.5 text-[9px] font-semibold text-eve-danger">
                                <AlertTriangle className="h-2.5 w-2.5" />
                                Queue &lt; 24h!
                              </span>
                            )}
                            {p.totalSp < 5_500_000 &&
                              p.totalSp + p.queueHoursLeft * spPerHr5 < 5_500_000 && (
                                <span
                                  title="Not enough skills queued to reach 5.5M SP"
                                  className="inline-flex shrink-0 items-center gap-0.5 border border-amber-500/60 bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-300"
                                >
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                  &lt;5.5M queued
                                </span>
                              )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {hrsToExtract === 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExtractionLog((prev) => [
                                    {
                                      id: `${Date.now()}`,
                                      pilot: p.characterName,
                                      date: new Date().toLocaleDateString(),
                                      profitIsk: pilotEcon.netMarginPerInjectorIsk
                                    },
                                    ...prev
                                  ])
                                }
                                title="Log Extraction"
                                className="border border-emerald-500/60 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300"
                              >
                                Log
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setPendingRemoveFarmer({
                                  characterId: p.characterId,
                                  characterName: p.characterName
                                })
                              }
                              title="Remove from Skill Farmers"
                              className="text-eve-muted hover:text-eve-danger"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            {hrsToExtract === 0 ? (
                              <>
                                <CheckCircle2 className="h-3 w-3 shrink-0" />
                                Ready ({readyExtractors} ext · {hrsNextBlock.toFixed(1)}h)
                              </>
                            ) : (
                              <>
                                <Syringe className="h-3 w-3 shrink-0 text-amber-300" />
                                In {hrsToExtract.toFixed(1)}h
                              </>
                            )}
                          </span>
                          <div
                            className="inline-flex border border-eve-border bg-eve-bg"
                            role="group"
                            aria-label="Extraction mode"
                          >
                            <button
                              type="button"
                              aria-pressed={plan.extractAll}
                              onClick={() => updatePilotPlan(p.characterId, { extractAll: true })}
                              className={`px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                plan.extractAll
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'text-eve-muted hover:text-eve-text'
                              }`}
                            >
                              All &gt; 5.5M
                            </button>
                            <button
                              type="button"
                              aria-pressed={!plan.extractAll}
                              onClick={() => updatePilotPlan(p.characterId, { extractAll: false })}
                              className={`border-l border-eve-border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                                !plan.extractAll
                                  ? 'bg-eve-accent-muted text-eve-accent'
                                  : 'text-eve-muted hover:text-eve-text'
                              }`}
                            >
                              Custom Plan
                            </button>
                          </div>
                        </div>
                      </div>

                      {!plan.extractAll ? (
                        <div className="flex min-h-0 flex-1 flex-col gap-1.5 border border-eve-border/70 bg-eve-bg/50 p-2">
                          <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSkillPickerCharId(p.characterId);
                                  setSkillPickerSearch('');
                                  setSaveAsPlanName('');
                                }}
                                className="border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                              >
                                Edit Plan ({selectedSkills.length})
                              </button>
                              {planTemplates.length > 0 && (
                                <select
                                  aria-label="Apply saved extraction plan"
                                  value=""
                                  onChange={(e) => {
                                    const tpl = planTemplates.find((t) => t.id === e.target.value);
                                    if (tpl) {
                                      updatePilotPlan(
                                        p.characterId,
                                        applyExtractionPlanTemplate(plan, tpl)
                                      );
                                    }
                                  }}
                                  className="max-w-[130px] border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text outline-none focus:border-eve-accent"
                                >
                                  <option value="">Apply Plan...</option>
                                  {planTemplates.map((tpl) => (
                                    <option key={tpl.id} value={tpl.id}>
                                      {tpl.name} ({tpl.skillIds.length})
                                    </option>
                                  ))}
                                </select>
                              )}
                              {selectedSkills.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const missingText = formatExtractionPlanForEve(
                                      selectedSkills,
                                      prereqMap,
                                      true
                                    );
                                    const text =
                                      missingText ||
                                      formatExtractionPlanForEve(selectedSkills, prereqMap, false);
                                    void window.eveLens.clipboard.writeText(text);
                                    setTemplateFeedback(`Copied ${p.characterName} plan`);
                                    setTimeout(() => setTemplateFeedback(null), 2000);
                                  }}
                                  title="Copy skill plan to clipboard for EVE Skill Queue"
                                  className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:border-eve-accent hover:text-eve-accent"
                                >
                                  <ClipboardCopy className="h-3 w-3" />
                                </button>
                              )}
                              {remapResult && (
                                <span
                                  title={
                                    remapResult.isMixed
                                      ? `Weighted Optimal Remap from SDE skill attributes: ${remapResult.label} (plan has mixed attributes)`
                                      : `Optimal Remap from SDE skill attributes: ${remapResult.label}`
                                  }
                                  className="max-w-[160px] truncate border border-sky-500/50 bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-sky-300"
                                >
                                  Remap: {remapResult.label}
                                </span>
                              )}
                            </div>
                            <span className="num-mono shrink-0 text-[10px] text-eve-muted">
                              {(selectedSkillsSp / 1_000_000).toFixed(2)}M ({Math.floor(extractableSp / 500_000)} ext)
                            </span>
                          </div>

                          {selectedSkills.length > 0 ? (
                            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                              {selectedSkills.map((s) => {
                                const prog = computeSkillLevelProgress(
                                  s.trainedLevel,
                                  s.skillpointsInSkill,
                                  s.rank
                                );
                                const prereqList = (s.prerequisites ?? [])
                                  .map((r) => `${r.skillName} ${formatSkillLevelRoman(r.requiredLevel)}`)
                                  .join(', ');
                                const unmetPrereqs = (s.prerequisites ?? []).filter(
                                  (r) => (trainedLevelById.get(r.skillId) ?? 0) < r.requiredLevel
                                );
                                const tooltip = [
                                  `${s.skillName} · Level ${prog.level}/5`,
                                  `${s.skillpointsInSkill.toLocaleString()} / ${prog.spMax.toLocaleString()} SP`,
                                  prog.level < 5 && prog.partialPctInNextLevel > 0
                                    ? `${prog.partialPctInNextLevel}% to Lvl ${prog.level + 1}`
                                    : null,
                                  prereqList ? `Requires: ${prereqList}` : null
                                ]
                                  .filter(Boolean)
                                  .join(' · ');

                                return (
                                  <div
                                    key={s.skillId}
                                    title={tooltip}
                                    className="flex items-center justify-between gap-2 border border-eve-border/50 bg-eve-panel/70 px-2 py-1"
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <EveSkillPips
                                        trainedLevel={s.trainedLevel}
                                        skillpointsInSkill={s.skillpointsInSkill}
                                        rank={s.rank}
                                        trainingToLevel={s.trainingToLevel}
                                        isTraining={s.isTraining}
                                        title={tooltip}
                                      />
                                      <span className="truncate text-[11px] font-medium text-eve-text">
                                        {s.skillName}
                                      </span>
                                      {unmetPrereqs.length > 0 && (
                                        <span
                                          title={`Missing prerequisite: ${unmetPrereqs
                                            .map((r) => `${r.skillName} ${formatSkillLevelRoman(r.requiredLevel)}`)
                                            .join(', ')}`}
                                          className="max-w-[200px] shrink-0 truncate border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-300"
                                        >
                                          Needs{' '}
                                          {unmetPrereqs
                                            .map((r) => `${r.skillName} ${formatSkillLevelRoman(r.requiredLevel)}`)
                                            .join(', ')}
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="num-mono whitespace-nowrap text-[10px] text-eve-muted">
                                        {(s.skillpointsInSkill / 1_000_000).toFixed(2)}/{(prog.spMax / 1_000_000).toFixed(2)}M
                                      </span>
                                      {s.isTraining ? (
                                        <span className="border border-emerald-500/50 bg-emerald-500/15 px-1 py-0.5 text-[9px] font-semibold text-emerald-300">
                                          Queued
                                        </span>
                                      ) : (
                                        prog.level < 5 && (
                                          <span
                                            title="Not in Queue"
                                            className="inline-flex items-center gap-0.5 border border-amber-500/50 bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-300"
                                          >
                                            <AlertTriangle className="h-2.5 w-2.5" />
                                            No Q
                                          </span>
                                        )
                                      )}
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updatePilotPlan(p.characterId, {
                                            selectedSkillIds: plan.selectedSkillIds.filter(
                                              (id) => id !== s.skillId
                                            )
                                          })
                                        }
                                        className="text-xs text-eve-muted hover:text-eve-danger"
                                        title="Remove from extraction plan"
                                      >
                                        ×
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex flex-1 items-center justify-center text-[11px] text-eve-muted">
                              No extraction skills selected yet. Click &ldquo;Edit Plan&rdquo; above.
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex min-h-0 flex-1 flex-col gap-1.5 border border-eve-border/70 bg-eve-bg/50 p-2">
                          <div className="flex shrink-0 items-center justify-between gap-2 text-[10px]">
                            <span className="font-semibold uppercase tracking-wider text-eve-muted">
                              Top Extractable Skills
                            </span>
                            <span className="num-mono text-emerald-300">
                              {(excessAbove55 / 1_000_000).toFixed(2)}M avail ({Math.floor(excessAbove55 / 500_000)} ext)
                            </span>
                          </div>
                          {topExtractableSkills.length > 0 ? (
                            <div className="min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
                              {topExtractableSkills.map((s) => {
                                const prog = computeSkillLevelProgress(
                                  s.trainedLevel,
                                  s.skillpointsInSkill,
                                  s.rank
                                );
                                const tip = `${s.skillName} · Level ${prog.level}/5 · ${s.skillpointsInSkill.toLocaleString()} / ${prog.spMax.toLocaleString()} SP`;
                                return (
                                  <div
                                    key={s.skillId}
                                    title={tip}
                                    className="flex items-center justify-between gap-2 border border-eve-border/50 bg-eve-panel/70 px-2 py-1"
                                  >
                                    <div className="flex min-w-0 items-center gap-2">
                                      <EveSkillPips
                                        trainedLevel={s.trainedLevel}
                                        skillpointsInSkill={s.skillpointsInSkill}
                                        rank={s.rank}
                                        trainingToLevel={s.trainingToLevel}
                                        isTraining={s.isTraining}
                                        title={tip}
                                      />
                                      <span className="truncate text-[11px] font-medium text-eve-text">
                                        {s.skillName}
                                      </span>
                                    </div>
                                    <span className="num-mono shrink-0 text-[10px] text-eve-muted">
                                      {(s.skillpointsInSkill / 1_000_000).toFixed(2)}M
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex flex-1 items-center justify-center text-[11px] text-eve-muted">
                              Sync skills to inspect extractable skills.
                            </div>
                          )}
                        </div>
                      )}

                      <div className="shrink-0 space-y-1 text-[10px]">
                        <div className="space-y-0.5">
                          <div className="flex justify-between gap-2">
                            <span className="truncate text-eve-text">{p.currentSkill}</span>
                            <span className="num-mono shrink-0 text-eve-muted">
                              {p.currentProgressPct.toFixed(0)}% · {p.queueHoursLeft.toFixed(1)}h
                            </span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden border border-eve-border bg-eve-bg">
                            <div
                              className={`h-full transition-all ${
                                p.queueHoursLeft < 24 ? 'bg-eve-danger' : 'bg-emerald-400'
                              }`}
                              style={{ width: `${p.currentProgressPct}%` }}
                            />
                          </div>
                        </div>

                        {p.attributes && (
                          <div className="flex items-center justify-between gap-2 text-eve-muted">
                            <span className="num-mono truncate">
                              <strong className="text-eve-text">Attr:</strong> P{p.attributes.per} W{p.attributes.wil} I{p.attributes.int} M{p.attributes.mem} C{p.attributes.cha}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <span
                                title={`${pilotSlotKind === 'omega' ? 'Omega (Slot 1)' : 'MPTC (Slots 2-3)'} · ${pilotEcon.monthlyInjectors.toFixed(2)} inj/mo · Margin/inj: ${fmtIsk(pilotEcon.netMarginPerInjectorIsk)} ISK · Slot: ${fmtIsk(pilotEcon.monthlySlotCostIsk)} ISK`}
                                className={`num-mono border px-1 py-0.5 text-[9px] font-semibold ${
                                  pilotEcon.netMonthlyProfitIsk >= 0
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                                    : 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                                }`}
                              >
                                {pilotSlotKind === 'omega' ? 'Ω' : 'MPTC'} · {pilotSpHr} SP/h · {pilotEcon.netMonthlyProfitIsk > 0 ? '+' : ''}
                                {fmtIsk(pilotEcon.netMonthlyProfitIsk)}/mo
                              </span>
                              {remapStatus?.needsRemap && (
                                <span
                                  title={remapStatus.tooltip}
                                  className="shrink-0 border border-amber-500/40 bg-amber-500/10 px-1 py-0.5 text-[9px] text-amber-300"
                                >
                                  Remap
                                </span>
                              )}
                            </div>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-between gap-1.5 text-eve-muted">
                          <div className="min-w-0 truncate" title={p.implants.join(', ') || 'None detected'}>
                            <strong className="text-eve-text">Implants:</strong>{' '}
                            {p.hasTrainingImplants ? (
                              <span className="text-emerald-300">{p.implants.join(', ')}</span>
                            ) : p.cloneHasImplants ? (
                              <span className="font-semibold text-amber-300">Not in active clone!</span>
                            ) : (
                              <span>None</span>
                            )}
                          </div>
                          <label className="flex shrink-0 items-center gap-1">
                            <span>Booster:</span>
                            <input
                              type="datetime-local"
                              value={boosters[p.characterId] ?? ''}
                              onChange={(e) =>
                                setBoosters((prev) => ({ ...prev, [p.characterId]: e.target.value }))
                              }
                              className="border border-eve-border bg-eve-bg px-1 py-0.5 text-[9px] text-eve-text"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        </div>
      )}

      <div className="photon-panel p-3 text-xs">
        <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
          <span>Extraction History ({extractionLog.length})</span>
          {extractionLog.length > 0 && (
            <button
              type="button"
              onClick={() => setExtractionLog([])}
              className="text-[10px] font-normal normal-case text-eve-muted hover:text-eve-danger"
            >
              Clear Log
            </button>
          )}
        </div>
        {extractionLog.length === 0 ? (
          <div className="text-[11px] text-eve-muted">
            No extractions logged yet. When a pilot reaches 5.5M+ SP, click Log Extraction on their card.
          </div>
        ) : (
          <div className="max-h-32 space-y-1 overflow-y-auto text-[11px]">
            {extractionLog.map((e) => (
              <div key={e.id} className="flex items-center justify-between border-b border-eve-border/40 pb-1">
                <span className="text-eve-text">{e.pilot}</span>
                <span className="text-eve-muted">{e.date}</span>
                <span className="num-mono font-semibold text-emerald-300">+{fmtIsk(e.profitIsk)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {openSkillPickerCharId !== null && (() => {
        const targetPilot = characters.find((f) => f.characterId === openSkillPickerCharId);
        const plan = getPilotPlan(openSkillPickerCharId);
        const allSkills = pilotSkillsMap[openSkillPickerCharId] ?? [];
        const pickerPrereqMap = buildPrereqMapFromCatalog(allSkills);
        const q = skillPickerSearch.trim().toLowerCase();
        const filtered = allSkills.filter(
          (s) => !q || s.skillName.toLowerCase().includes(q) || s.groupName.toLowerCase().includes(q)
        );
        const byGroup = new Map<string, SkillCatalogEntryDto[]>();
        for (const s of filtered) {
          const list = byGroup.get(s.groupName) ?? [];
          list.push(s);
          byGroup.set(s.groupName, list);
        }
        const groups = Array.from(byGroup.entries())
          .map(([groupName, list]): [string, SkillCatalogEntryDto[]] => [
            groupName,
            sortSkillsByDependency(list, pickerPrereqMap)
          ])
          .sort((a, b) => a[0].localeCompare(b[0]));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel flex max-h-[85vh] w-full max-w-2xl flex-col shadow-2xl">
              <div className="photon-header flex items-center justify-between px-4 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  Extraction Plan: {targetPilot?.characterName ?? `Pilot #${openSkillPickerCharId}`}
                </span>
                <button
                  type="button"
                  onClick={() => setOpenSkillPickerCharId(null)}
                  className="text-xs text-eve-muted hover:text-eve-text"
                >
                  ✕
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2 border-b border-eve-border bg-eve-bg/60 p-3">
                <input
                  type="text"
                  autoFocus
                  value={skillPickerSearch}
                  onChange={(e) => setSkillPickerSearch(e.target.value)}
                  placeholder="Search skills or categories..."
                  className="min-w-0 flex-1 border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                />
                {planTemplates.length > 0 && (
                  <select
                    aria-label="Load saved plan into pilot"
                    value=""
                    onChange={(e) => {
                      const tpl = planTemplates.find((t) => t.id === e.target.value);
                      if (tpl) {
                        updatePilotPlan(
                          openSkillPickerCharId,
                          applyExtractionPlanTemplate(plan, tpl)
                        );
                      }
                    }}
                    className="border border-eve-border bg-eve-panel px-2 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    <option value="">Load saved plan...</option>
                    {planTemplates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.skillIds.length})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
                {groups.map(([groupName, skills]) => {
                  const isExpanded = Boolean(q) || Boolean(expandedGroups[groupName]);
                  const selectedInGroup = skills.filter((s) =>
                    plan.selectedSkillIds.includes(s.skillId)
                  ).length;
                  return (
                    <div key={groupName} className="border border-eve-border bg-eve-bg/40">
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedGroups((prev) => ({ ...prev, [groupName]: !isExpanded }))
                        }
                        className="flex w-full items-center justify-between bg-eve-panel/80 px-3 py-1.5 text-left text-xs font-semibold text-eve-text hover:bg-eve-elevated"
                      >
                        <span>
                          {isExpanded ? '▾' : '▸'} {groupName}
                        </span>
                        <span className="num-mono text-[10px] text-eve-muted">
                          {selectedInGroup > 0 ? `${selectedInGroup} selected · ` : ''}
                          {skills.length} skills
                        </span>
                      </button>
                      {isExpanded && (
                        <div className="divide-y divide-eve-border/40">
                          {skills.map((s) => {
                            const checked = plan.selectedSkillIds.includes(s.skillId);
                            return (
                              <label
                                key={s.skillId}
                                className="flex cursor-pointer items-center justify-between px-3 py-1.5 text-xs hover:bg-eve-elevated/60"
                              >
                                <span className="flex items-center gap-2">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      updatePilotPlan(openSkillPickerCharId, {
                                        selectedSkillIds: checked
                                          ? plan.selectedSkillIds.filter((id) => id !== s.skillId)
                                          : [...plan.selectedSkillIds, s.skillId]
                                      })
                                    }
                                    className="accent-[var(--eve-accent)]"
                                  />
                                  <EveSkillPips
                                    trainedLevel={s.trainedLevel}
                                    skillpointsInSkill={s.skillpointsInSkill}
                                    rank={s.rank}
                                    trainingToLevel={s.trainingToLevel}
                                    isTraining={s.isTraining}
                                  />
                                  <span className="text-eve-text">{s.skillName}</span>
                                  {s.isTraining && (
                                    <span className="border border-emerald-500/50 bg-emerald-500/15 px-1 py-0.5 text-[9px] text-emerald-300">
                                      In Queue
                                    </span>
                                  )}
                                </span>
                                <span className="num-mono text-[11px] text-eve-accent">
                                  Lvl {s.trainedLevel}/5 · {(s.skillpointsInSkill / 1_000_000).toFixed(2)}M SP
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-eve-border bg-eve-panel px-4 py-2.5 text-xs">
                <span className="text-eve-muted">
                  Selected: <strong className="text-eve-text">{plan.selectedSkillIds.length}</strong> skills
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={saveAsPlanName}
                    onChange={(e) => setSaveAsPlanName(e.target.value)}
                    placeholder="Save as Reusable Plan..."
                    className="w-44 border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!saveAsPlanName.trim() || plan.selectedSkillIds.length === 0}
                    onClick={() => {
                      if (saveReusableTemplate(saveAsPlanName, plan.selectedSkillIds)) {
                        setSaveAsPlanName('');
                      }
                    }}
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs font-semibold text-eve-text hover:border-eve-accent hover:text-eve-accent disabled:opacity-40"
                  >
                    <Save className="h-3 w-3" />
                    Save Plan
                  </button>
                  {templateFeedback && (
                    <span className="text-[11px] text-emerald-300">{templateFeedback}</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpenSkillPickerCharId(null)}
                    className="border border-eve-accent/60 bg-eve-accent-muted px-4 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {planManagerOpen && (() => {
        const refPrereqMap = buildPrereqMapFromCatalog(referenceCatalog);
        const refById = new Map(referenceCatalog.map((s) => [s.skillId, s]));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel flex max-h-[85vh] w-full max-w-2xl flex-col shadow-2xl">
              <div className="photon-header flex items-center justify-between px-4 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  Saved Extraction Plans ({planTemplates.length})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setTemplateSearch('');
                      setEditingTemplate({ id: null, name: '', skillIds: [] });
                    }}
                    className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-0.5 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                  >
                    <Plus className="h-3 w-3" />
                    New Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlanManagerOpen(false)}
                    className="text-xs text-eve-muted hover:text-eve-text"
                  >
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-4 text-xs">
                {planTemplates.length === 0 ? (
                  <div className="border border-eve-border bg-eve-bg/50 p-6 text-center text-eve-muted">
                    No saved extraction plans yet. Click &ldquo;+ New Plan&rdquo; or save one from any pilot&apos;s Edit Plan modal.
                  </div>
                ) : (
                  planTemplates.map((tpl) => {
                    const tplSkills = tpl.skillIds
                      .map((id) => refById.get(id))
                      .filter((s): s is SkillCatalogEntryDto => Boolean(s));
                    const ordered = sortSkillsByDependency(tplSkills, refPrereqMap);
                    const remap = computeSkillPlanRemap(ordered)?.label ?? null;
                    return (
                      <div
                        key={tpl.id}
                        className="flex flex-wrap items-center justify-between gap-2 border border-eve-border bg-eve-bg/60 p-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-eve-text">{tpl.name}</span>
                            {tpl.isDefault && (
                              <span className="border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                Default
                              </span>
                            )}
                            <span className="num-mono text-[10px] text-eve-muted">
                              {tpl.skillIds.length} skills
                            </span>
                            {remap && (
                              <span className="border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[10px] text-sky-300">
                                {remap}
                              </span>
                            )}
                          </div>
                          {ordered.length > 0 && (
                            <div className="truncate text-[11px] text-eve-muted">
                              {ordered.map((s) => s.skillName).join(' -> ')}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const nextId = tpl.isDefault ? null : tpl.id;
                              setPlanTemplates((prev) => setDefaultExtractionPlan(prev, nextId));
                              setTemplateFeedback(
                                nextId ? `"${tpl.name}" set as default plan` : 'Cleared default plan'
                              );
                              setTimeout(() => setTemplateFeedback(null), 2000);
                            }}
                            title={
                              tpl.isDefault
                                ? 'Clear default extraction plan'
                                : 'Set as default extraction plan for new & bulk-added farmers'
                            }
                            className={`inline-flex items-center gap-1 border px-2 py-1 text-[11px] ${
                              tpl.isDefault
                                ? 'border-amber-500/60 bg-amber-500/20 font-semibold text-amber-300'
                                : 'border-eve-border bg-eve-panel text-eve-text hover:border-amber-500/60 hover:text-amber-300'
                            }`}
                          >
                            <Star className={`h-3 w-3 ${tpl.isDefault ? 'fill-amber-300' : ''}`} />
                            {tpl.isDefault ? 'Default' : 'Set Default'}
                          </button>
                          <button
                            type="button"
                            disabled={ordered.length === 0}
                            onClick={() => {
                              const text = formatExtractionPlanForEve(ordered, refPrereqMap, false);
                              void window.eveLens.clipboard.writeText(text);
                              setTemplateFeedback(`Copied "${tpl.name}"`);
                              setTimeout(() => setTemplateFeedback(null), 2000);
                            }}
                            title="Copy all levels (I-V) in EVE Skill Queue order"
                            className="inline-flex items-center gap-1 border border-eve-border bg-eve-panel px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent hover:text-eve-accent disabled:opacity-40"
                          >
                            <ClipboardCopy className="h-3 w-3" />
                            Copy EVE
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setTemplateSearch('');
                              setEditingTemplate({
                                id: tpl.id,
                                name: tpl.name,
                                skillIds: [...tpl.skillIds]
                              });
                            }}
                            className="inline-flex items-center gap-1 border border-eve-border bg-eve-panel px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setPendingDeleteTemplate(tpl)}
                            title="Delete saved plan"
                            className="p-1 text-eve-muted hover:text-eve-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="flex items-center justify-between border-t border-eve-border bg-eve-panel px-4 py-2 text-xs">
                <span className="text-emerald-300">{templateFeedback ?? ''}</span>
                <button
                  type="button"
                  onClick={() => setPlanManagerOpen(false)}
                  className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {editingTemplate !== null && (() => {
        const refPrereqMap = buildPrereqMapFromCatalog(referenceCatalog);
        const q = templateSearch.trim().toLowerCase();
        const filtered = referenceCatalog.filter(
          (s) => !q || s.skillName.toLowerCase().includes(q) || s.groupName.toLowerCase().includes(q)
        );
        const byGroup = new Map<string, SkillCatalogEntryDto[]>();
        for (const s of filtered) {
          const list = byGroup.get(s.groupName) ?? [];
          list.push(s);
          byGroup.set(s.groupName, list);
        }
        const groups = Array.from(byGroup.entries())
          .map(([groupName, list]): [string, SkillCatalogEntryDto[]] => [
            groupName,
            sortSkillsByDependency(list, refPrereqMap)
          ])
          .sort((a, b) => a[0].localeCompare(b[0]));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel flex max-h-[85vh] w-full max-w-2xl flex-col shadow-2xl">
              <div className="photon-header flex items-center justify-between px-4 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  {editingTemplate.id ? 'Edit Saved Extraction Plan' : 'New Reusable Extraction Plan'}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingTemplate(null)}
                  className="text-xs text-eve-muted hover:text-eve-text"
                >
                  ✕
                </button>
              </div>
              <div className="space-y-2 border-b border-eve-border bg-eve-bg/60 p-3">
                <input
                  type="text"
                  autoFocus
                  value={editingTemplate.name}
                  onChange={(e) =>
                    setEditingTemplate((prev) => (prev ? { ...prev, name: e.target.value } : null))
                  }
                  placeholder="Plan name (e.g. Cha/Wil Corp Farm)"
                  className="w-full border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                />
                <input
                  type="text"
                  value={templateSearch}
                  onChange={(e) => setTemplateSearch(e.target.value)}
                  placeholder="Search skills or categories..."
                  className="w-full border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                />
              </div>
              <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
                {groups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-eve-muted">
                    Loading skill catalog...
                  </div>
                ) : (
                  groups.map(([groupName, skills]) => {
                    const isExpanded = Boolean(q) || Boolean(templateExpandedGroups[groupName]);
                    const selectedInGroup = skills.filter((s) =>
                      editingTemplate.skillIds.includes(s.skillId)
                    ).length;
                    return (
                      <div key={groupName} className="border border-eve-border bg-eve-bg/40">
                        <button
                          type="button"
                          onClick={() =>
                            setTemplateExpandedGroups((prev) => ({
                              ...prev,
                              [groupName]: !isExpanded
                            }))
                          }
                          className="flex w-full items-center justify-between bg-eve-panel/80 px-3 py-1.5 text-left text-xs font-semibold text-eve-text hover:bg-eve-elevated"
                        >
                          <span>
                            {isExpanded ? '▾' : '▸'} {groupName}
                          </span>
                          <span className="num-mono text-[10px] text-eve-muted">
                            {selectedInGroup > 0 ? `${selectedInGroup} selected · ` : ''}
                            {skills.length} skills
                          </span>
                        </button>
                        {isExpanded && (
                          <div className="divide-y divide-eve-border/40">
                            {skills.map((s) => {
                              const checked = editingTemplate.skillIds.includes(s.skillId);
                              return (
                                <label
                                  key={s.skillId}
                                  className="flex cursor-pointer items-center justify-between px-3 py-1.5 text-xs hover:bg-eve-elevated/60"
                                >
                                  <span className="flex items-center gap-2">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setEditingTemplate((prev) =>
                                          prev
                                            ? {
                                                ...prev,
                                                skillIds: checked
                                                  ? prev.skillIds.filter((id) => id !== s.skillId)
                                                  : [...prev.skillIds, s.skillId]
                                              }
                                            : null
                                        )
                                      }
                                      className="accent-[var(--eve-accent)]"
                                    />
                                    <EveSkillPips trainedLevel={0} rank={s.rank} />
                                    <span className="text-eve-text">{s.skillName}</span>
                                  </span>
                                  <span className="num-mono text-[11px] text-eve-muted">
                                    x{s.rank}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
              <div className="flex items-center justify-between border-t border-eve-border bg-eve-panel px-4 py-2.5 text-xs">
                <span className="text-eve-muted">
                  Selected: <strong className="text-eve-text">{editingTemplate.skillIds.length}</strong> skills
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingTemplate(null)}
                    className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!editingTemplate.name.trim() || editingTemplate.skillIds.length === 0}
                    onClick={() => {
                      if (
                        saveReusableTemplate(
                          editingTemplate.name,
                          editingTemplate.skillIds,
                          editingTemplate.id
                        )
                      ) {
                        setEditingTemplate(null);
                      }
                    }}
                    className="border border-eve-accent/60 bg-eve-accent-muted px-4 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-40"
                  >
                    Save Plan
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <ConfirmModal
        open={Boolean(pendingDeleteTemplate)}
        title="Delete Saved Extraction Plan"
        message={
          pendingDeleteTemplate
            ? `Delete saved extraction plan "${pendingDeleteTemplate.name}"? Existing farmers will keep their copied skills.`
            : ''
        }
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          const target = pendingDeleteTemplate;
          setPendingDeleteTemplate(null);
          if (target) {
            setPlanTemplates((prev) => prev.filter((t) => t.id !== target.id));
          }
        }}
        onCancel={() => setPendingDeleteTemplate(null)}
      />

      <ConfirmModal
        open={Boolean(pendingRemoveFarmer)}
        title="Remove Skill Farmer"
        message={
          pendingRemoveFarmer
            ? `Remove ${pendingRemoveFarmer.characterName} from your Skill Farmers list?`
            : ''
        }
        confirmLabel="Remove"
        variant="danger"
        onConfirm={() => {
          const target = pendingRemoveFarmer;
          setPendingRemoveFarmer(null);
          if (target) {
            setFarmerIds((prev) => prev.filter((x) => x !== target.characterId));
          }
        }}
        onCancel={() => setPendingRemoveFarmer(null)}
      />
      </div>
    </div>
  );
}
