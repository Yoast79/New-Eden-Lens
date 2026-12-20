import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, Syringe, Trash2 } from 'lucide-react';
import type { SkillCatalogEntryDto } from '@shared/types/modules-data';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { useAccounts } from '@/core/contexts/AccountContext';

const FARMERS_KEY = 'eveLens:spFarmerIds';
const OMEGA_KEY = 'eveLens:omegaExpiries';
const BOOSTERS_KEY = 'eveLens:spBoosters';
const OWNED_PLEX_KEY = 'eveLens:ownedPlexByAccount';
const FREE_SP_CLAIMED_KEY = 'eveLens:freeSpClaimedWeek';
const CUSTOM_PLEX_KEY = 'eveLens:customPlexPrice';
const EXTRACTION_LOG_KEY = 'eveLens:extractionHistory';
const JITA_REGION_ID = 10000002;

const PLEX_ID = 44992;
const EXTRACTOR_ID = 40519;
const INJECTOR_ID = 40520;
const MPTC_ID = 34133;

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
  if (Math.abs(v) >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} B`;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} M`;
  return Math.round(v).toLocaleString();
}

interface PilotFarmPlan {
  keepSpM: number;
  extractAll: boolean;
  selectedSkillIds: number[];
}

function getGroupAttributes(groupName: string): [string, string] {
  const g = groupName.toLowerCase();
  if (g.includes('spaceship') || g.includes('gunnery') || g.includes('missile')) {
    return ['Perception', 'Willpower'];
  }
  if (g.includes('drone')) return ['Memory', 'Perception'];
  if (g.includes('trade') || g.includes('social') || g.includes('fleet') || g.includes('corporation')) {
    return ['Charisma', 'Willpower'];
  }
  return ['Intelligence', 'Memory'];
}

function suggestRemapForSkills(skills: SkillCatalogEntryDto[]): string | null {
  if (skills.length === 0) return null;
  const counts = new Map<string, number>();
  for (const s of skills) {
    const [p, sec] = getGroupAttributes(s.groupName);
    const key = `${p} / ${sec}`;
    counts.set(key, (counts.get(key) ?? 0) + Math.max(1, s.rank));
  }
  let best: string | null = null;
  let bestScore = -1;
  for (const [k, v] of counts.entries()) {
    if (v > bestScore) {
      bestScore = v;
      best = k;
    }
  }
  return best;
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
  const [pilotData, setPilotData] = useState<Record<number, FarmerPilotData>>({});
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

  const getPilotPlan = (charId: number): PilotFarmPlan => pilotPlans[charId] ?? DEFAULT_PILOT_PLAN;
  const updatePilotPlan = (charId: number, patch: Partial<PilotFarmPlan>) => {
    setPilotPlans((prev) => ({
      ...prev,
      [charId]: { ...(prev[charId] ?? DEFAULT_PILOT_PLAN), ...patch }
    }));
  };

  useEffect(() => {
    for (const id of farmerIds) {
      if (pilotSkillsMap[id]) continue;
      void window.eveLens.skills
        .getSkillMonitor(id)
        .then((res) => {
          setPilotSkillsMap((prev) => ({ ...prev, [id]: res.skills ?? [] }));
        })
        .catch(() => {});
    }
  }, [farmerIds, pilotSkillsMap]);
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

  const [prices, setPrices] = useState({
    plex: 5_500_000,
    extractor: 450_000_000,
    injector: 920_000_000,
    mptc: 2_600_000_000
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
  const [copiedPlan, setCopiedPlan] = useState(false);
  const [planModalOpen, setPlanModalOpen] = useState(false);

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

  const loadMarketAndAssets = useCallback(async () => {
    try {
      const q = await window.eveLens.market.getQuotesForTypes(JITA_REGION_ID, [
        PLEX_ID,
        EXTRACTOR_ID,
        INJECTOR_ID,
        MPTC_ID
      ]);
      setPrices({
        plex: q[PLEX_ID]?.sellMin || 5_500_000,
        extractor: q[EXTRACTOR_ID]?.sellMin || 450_000_000,
        injector: q[INJECTOR_ID]?.buyMax || q[INJECTOR_ID]?.sellMin || 920_000_000,
        mptc: q[MPTC_ID]?.sellMin || 2_600_000_000
      });
    } catch {
      // ignore
    }

    // Auto-pull Extractors, Injectors, MPTCs from character assets
    try {
      let ext = 0;
      let inj = 0;
      let mptc = 0;
      await Promise.all(
        characters.map(async (c) => {
          const assets = await window.eveLens.esi
            .request<Array<{ type_id: number; quantity: number }>>(
              `/characters/${c.characterId}/assets/`,
              { characterId: c.characterId }
            )
            .catch(() => []);
          if (!Array.isArray(assets)) return;
          for (const a of assets) {
            if (a.type_id === EXTRACTOR_ID) ext += a.quantity;
            else if (a.type_id === INJECTOR_ID) inj += a.quantity;
            else if (a.type_id === MPTC_ID) mptc += a.quantity;
          }
        })
      );
      setInvExtractors(ext);
      setInvInjectors(inj);
      setInvMptc(mptc);
    } catch {
      // ignore
    }
  }, [characters]);

  const loadFarmers = useCallback(async () => {
    if (farmerIds.length === 0) {
      setPilotData({});
      return;
    }
    setLoading(true);
    try {
      const next: Record<number, FarmerPilotData> = {};
      await Promise.all(
        farmerIds.map(async (cid) => {
          const c = characters.find((x) => x.characterId === cid);
          if (!c) return;
          const acc = accounts.find((a) => a.id === (c as { accountId?: number }).accountId);
          const accGroup = acc?.label?.trim() || (c as { accountName?: string }).accountName?.trim() || 'Default Account';

          const [skillsRes, queueRes, implantsRes, clonesRes, attrRes] = await Promise.all([
            window.eveLens.esi
              .request<{ total_sp: number }>(`/characters/${cid}/skills/`, { characterId: cid })
              .catch(() => ({ total_sp: 0 })),
            window.eveLens.esi
              .request<
                Array<{
                  skill_id: number;
                  finished_level: number;
                  finish_date?: string;
                  start_date?: string;
                }>
              >(`/characters/${cid}/skillqueue/`, { characterId: cid })
              .catch(() => []),
            window.eveLens.esi
              .request<number[]>(`/characters/${cid}/implants/`, { characterId: cid })
              .catch(() => []),
            window.eveLens.esi
              .request<{ jump_clones?: Array<{ implants?: number[] }> }>(`/characters/${cid}/clones/`, {
                characterId: cid
              })
              .catch(() => ({ jump_clones: [] })),
            window.eveLens.esi
              .request<{
                perception: number;
                willpower: number;
                intelligence: number;
                memory: number;
                charisma: number;
              }>(`/characters/${cid}/attributes/`, { characterId: cid })
              .catch(() => null)
          ]);

          const now = Date.now();
          let queueHoursLeft = 0;
          let currentSkill = 'Queue Empty';
          let currentProgressPct = 0;
          if (Array.isArray(queueRes) && queueRes.length > 0) {
            const last = queueRes[queueRes.length - 1];
            if (last?.finish_date) {
              queueHoursLeft = Math.max(0, (new Date(last.finish_date).getTime() - now) / 3_600_000);
            }
            const first = queueRes[0];
            if (first) {
              const t = await window.eveLens.esi
                .request<{ name: string }>(`/universe/types/${first.skill_id}/`)
                .catch(() => null);
              currentSkill = `${t?.name ?? `Skill ${first.skill_id}`} ${first.finished_level}`;
              if (first.start_date && first.finish_date) {
                const s = new Date(first.start_date).getTime();
                const e = new Date(first.finish_date).getTime();
                if (e > s) currentProgressPct = Math.min(100, Math.max(0, ((now - s) / (e - s)) * 100));
              }
            }
          }

          const implantNames: string[] = [];
          if (Array.isArray(implantsRes) && implantsRes.length > 0) {
            const resolved = await Promise.all(
              implantsRes.map(async (tid) => {
                const t = await window.eveLens.esi
                  .request<{ name: string }>(`/universe/types/${tid}/`)
                  .catch(() => null);
                return t?.name ?? `Implant ${tid}`;
              })
            );
            implantNames.push(...resolved);
          }

          const cloneHasImplants = Boolean(
            clonesRes?.jump_clones?.some((jc) => (jc.implants?.length ?? 0) >= 2)
          );

          next[cid] = {
            characterId: cid,
            characterName: c.characterName,
            accountGroup: accGroup,
            totalSp: skillsRes?.total_sp ?? 0,
            queueHoursLeft,
            currentSkill,
            currentProgressPct,
            implants: implantNames,
            hasTrainingImplants: implantNames.length >= 2,
            cloneHasImplants,
            attributes: attrRes
              ? {
                  per: attrRes.perception,
                  wil: attrRes.willpower,
                  int: attrRes.intelligence,
                  mem: attrRes.memory,
                  cha: attrRes.charisma
                }
              : null
          };
        })
      );
      setPilotData(next);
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

  const effectivePlex = Number(customPlexInput) > 0 ? Number(customPlexInput) : prices.plex;
  const spPerHr5 = 2700;
  const spPerHr0 = 1980;
  const monthlyInjectors = (spPerHr5 * 24 * 30) / 500_000;
  const grossInjectorProfitPerMo = monthlyInjectors * (prices.injector - prices.extractor);
  const omegaCost = effectivePlex * 500;
  const omegaNetProfit = grossInjectorProfitPerMo - omegaCost;
  const maxPlexBreakEven = grossInjectorProfitPerMo / 500;
  const mptcSavesVs500Plex = omegaCost - prices.mptc;
  const mptcNetProfit = grossInjectorProfitPerMo - prices.mptc;

  const nesExtractorIsk = 195 * effectivePlex;
  const nesMptcIsk = 485 * effectivePlex;

  const implantSetCost = 500_000_000; // ~500M for +5 set
  const extraIskPerDay = ((spPerHr5 - spPerHr0) * 24 / 500_000) * (prices.injector - prices.extractor);
  const implantBreakEvenDays = extraIskPerDay > 0 ? implantSetCost / extraIskPerDay : 0;

  const totalOwnedPlex = Object.values(ownedPlex).reduce(
    (sum, v) => sum + Math.max(0, Number(v) || 0),
    0
  );

  const weekKey = getCurrentTuesdayWeekKey();
  const availableToAdd = characters.filter((c) => !farmerIds.includes(c.characterId));

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-3">
      {/* Top Bar: Add Farmer + Custom PLEX + Refresh */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={addCharId}
            onChange={(e) => setAddCharId(e.target.value)}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="">Select pilot to add as SP Farmer...</option>
            {availableToAdd.map((c) => (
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
                setAddCharId('');
              }
            }}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent disabled:opacity-40"
          >
            <Plus className="h-3 w-3" />
            Add Farmer
          </button>
          <label className="flex items-center gap-1.5 text-[11px] text-eve-muted">
            <span>Custom PLEX Price:</span>
            <input
              type="number"
              value={customPlexInput}
              onChange={(e) => setCustomPlexInput(e.target.value)}
              placeholder={String(Math.round(prices.plex))}
              className="w-24 border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
            />
          </label>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadMarketAndAssets();
            void loadFarmers();
          }}
          disabled={loading}
          className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-medium text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Sync Skills
        </button>
      </div>

      {/* Economics & Market vs NES Strip */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">
            Expected Profit / Loss per Account · All Accounts ({groupedFarmers.length} accts)
          </div>
          <div className="num-mono mt-0.5 flex items-center gap-2 text-sm font-bold">
            <span className={omegaNetProfit >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
              {omegaNetProfit >= 0 ? '+' : ''}
              {fmtIsk(omegaNetProfit)}
            </span>
            <span className="text-eve-muted">-</span>
            <span className={omegaNetProfit * groupedFarmers.length >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
              {omegaNetProfit * groupedFarmers.length >= 0 ? '+' : ''}
              {fmtIsk(omegaNetProfit * groupedFarmers.length)}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">
            Max PLEX Break-Even: <strong className="text-sky-300">{fmtIsk(maxPlexBreakEven)}</strong>
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Total Owned PLEX</div>
          <div className="num-mono mt-0.5 text-sm font-bold text-amber-300">
            {totalOwnedPlex.toLocaleString()} PLEX
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">
            Value: <strong className="text-eve-text">{fmtIsk(totalOwnedPlex * effectivePlex)}</strong>
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Market vs NES Cheapest</div>
          <div className="mt-0.5 text-[11px] text-eve-text">
            Extractor:{' '}
            <strong className="text-emerald-300">
              {prices.extractor <= nesExtractorIsk ? 'Market' : 'NES (195 PLEX)'}
            </strong>
          </div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">Assets in Possession</div>
          <div className="num-mono mt-1 flex items-center gap-3 text-xs font-semibold text-eve-text">
            <span>Ext: {invExtractors}</span>
            <span>Inj: {invInjectors}</span>
          </div>
          <div className="mt-0.5 text-[10px] text-eve-muted">Auto-pulled from character assets</div>
        </div>
      </div>

      {/* Show 5.5M SP Plan & Extract Mode Toggle */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
        <button
          type="button"
          onClick={() => setPlanModalOpen(true)}
          className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-0.5 text-[10px] font-semibold text-eve-accent"
        >
          Show 5.5M SP Plan
        </button>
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
        groupedFarmers.map(([accountName, pilots]) => {
          const isClaimed = freeSpClaimed[accountName] === weekKey;
          return (
            <div key={accountName} className="border-2 border-eve-border-strong bg-eve-panel overflow-hidden">
              <div className="photon-header flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                <div className="flex items-center gap-2">
                  <span>
                    {accountName} ({pilots.length})
                  </span>
                  {!isClaimed ? (
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-normal normal-case">
                      <span className="text-white">Weekly Free SP on NES Reminder</span>
                      <button
                        type="button"
                        onClick={() =>
                          setFreeSpClaimed((prev) => ({ ...prev, [accountName]: weekKey }))
                        }
                        className="border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.2 font-semibold text-amber-300 hover:bg-amber-500/25"
                        title="Click when Weekly Free SP (NES) is claimed on this account"
                      >
                        Mark Claimed
                      </button>
                    </span>
                  ) : (
                    <span className="border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-0.2 text-[10px] text-emerald-300">
                      Free SP Claimed
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-3 font-normal normal-case">
                  <label className="flex items-center gap-1 text-[10px] text-eve-muted">
                    <span>Owned PLEX:</span>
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
                      className="w-20 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-amber-300"
                    />
                  </label>
                </div>
              </div>
              <div className="divide-y divide-eve-border/50">
                {pilots.map((p) => {
                  const plan = getPilotPlan(p.characterId);
                  const keepSp = Math.max(0, plan.keepSpM) * 1_000_000;
                  const excessAboveKeep = Math.max(0, p.totalSp - keepSp);
                  const allSkills = pilotSkillsMap[p.characterId] ?? [];
                  const selectedSkills = allSkills.filter((s) =>
                    plan.selectedSkillIds.includes(s.skillId)
                  );
                  const selectedSkillsSp = selectedSkills.reduce(
                    (sum, s) => sum + s.skillpointsInSkill,
                    0
                  );
                  const extractableSp = plan.extractAll
                    ? excessAboveKeep
                    : Math.min(excessAboveKeep, selectedSkillsSp);
                  const spNeededForNext = 500_000 - (extractableSp % 500_000);
                  const hrsToExtract =
                    extractableSp > 0 ? 0 : Math.max(0, (keepSp - p.totalSp) / spPerHr5);
                  const hrsNextBlock = spNeededForNext / spPerHr5;
                  const allExcessExtractors = Math.floor(excessAboveKeep / 500_000);
                  const remapSuggestion = suggestRemapForSkills(selectedSkills);
                  const selectedProgressPct =
                    selectedSkillsSp > 0 ? ((selectedSkillsSp % 500_000) / 500_000) * 100 : 0;

                  return (
                    <div key={p.characterId} className="space-y-2 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-eve-text">{p.characterName}</span>
                          <span className="num-mono text-[11px] text-eve-muted">
                            {(p.totalSp / 1_000_000).toFixed(2)}M SP
                          </span>
                          {omegaDates[accountName] ? (
                            <span className="num-mono border border-amber-400/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                              Ω Omega: {omegaDates[accountName]} (
                              {(() => {
                                const d = Math.ceil(
                                  (new Date(omegaDates[accountName]).getTime() - Date.now()) /
                                    (1000 * 60 * 60 * 24)
                                );
                                return d > 0 ? `${d}d left` : 'Expired';
                              })()}
                              )
                            </span>
                          ) : (
                            <span className="text-[10px] text-eve-muted">Ω Omega: Not set</span>
                          )}
                          {p.queueHoursLeft < 24 && (
                            <span className="inline-flex items-center gap-1 border border-eve-danger/60 bg-eve-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-eve-danger">
                              <AlertTriangle className="h-3 w-3" />
                              Queue &lt; 24h!
                            </span>
                          )}
                          {p.totalSp < 5_500_000 &&
                            p.totalSp + p.queueHoursLeft * spPerHr5 < 5_500_000 && (
                              <span className="inline-flex items-center gap-1 border border-amber-500/60 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                <AlertTriangle className="h-3 w-3" />
                                Not enough skills queued to reach 5.5M SP
                              </span>
                            )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
                            {hrsToExtract === 0 ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Ready ({Math.floor(extractableSp / 500_000)} extractors · next in {hrsNextBlock.toFixed(1)}h)
                              </>
                            ) : (
                              <>
                                <Syringe className="h-3.5 w-3.5 text-amber-300" />
                                Extractable in {hrsToExtract.toFixed(1)}h
                              </>
                            )}
                          </span>
                          <label className="flex items-center gap-1 text-[10px] text-eve-muted">
                            <span>Keep SP (M):</span>
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              value={plan.keepSpM}
                              onChange={(e) =>
                                updatePilotPlan(p.characterId, {
                                  keepSpM: Math.max(0, Number(e.target.value) || 0)
                                })
                              }
                              className="w-14 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text"
                            />
                          </label>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={plan.extractAll}
                            onClick={() =>
                              updatePilotPlan(p.characterId, { extractAll: !plan.extractAll })
                            }
                            className={`inline-flex items-center gap-2 border px-2 py-0.5 text-[10px] font-medium transition-colors ${
                              plan.extractAll
                                ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                            }`}
                          >
                            <span
                              className={`inline-block h-2.5 w-4 rounded-full p-0.5 transition-colors ${
                                plan.extractAll ? 'bg-emerald-500' : 'bg-slate-700'
                              }`}
                            >
                              <span
                                className={`block h-1.5 w-1.5 rounded-full bg-white transition-transform ${
                                  plan.extractAll ? 'translate-x-1.5' : 'translate-x-0'
                                }`}
                              />
                            </span>
                            <span>
                              Extract all to {plan.keepSpM}M SP ({allExcessExtractors} ext)
                            </span>
                          </button>
                          {hrsToExtract === 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                setExtractionLog((prev) => [
                                  {
                                    id: `${Date.now()}`,
                                    pilot: p.characterName,
                                    date: new Date().toLocaleDateString(),
                                    profitIsk: prices.injector - prices.extractor
                                  },
                                  ...prev
                                ])
                              }
                              className="border border-emerald-500/60 bg-emerald-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-emerald-300"
                            >
                              Log Extraction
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

                      {!plan.extractAll && (
                        <div className="space-y-2 border border-eve-border/70 bg-eve-bg/50 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSkillPickerCharId(p.characterId);
                                  setSkillPickerSearch('');
                                }}
                                className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                              >
                                Set up Extraction Plan ({selectedSkills.length})
                              </button>
                              {remapSuggestion && (
                                <span className="border border-sky-500/50 bg-sky-500/15 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                                  Suggested Remap: {remapSuggestion}
                                </span>
                              )}
                            </div>
                            <span className="num-mono text-[10px] text-eve-muted">
                              Selected SP: {(selectedSkillsSp / 1_000_000).toFixed(2)}M (
                              {Math.floor(extractableSp / 500_000)} ext ready)
                            </span>
                          </div>

                          {selectedSkills.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              {selectedSkills.map((s) => {
                                const pct = ((s.skillpointsInSkill % 500_000) / 500_000) * 100;
                                return (
                                  <div
                                    key={s.skillId}
                                    className="space-y-1 border border-eve-border/60 bg-eve-panel/70 px-2.5 py-1.5"
                                  >
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <div className="flex items-center gap-2">
                                        <span className="text-[11px] font-medium text-eve-text">
                                          {s.skillName}
                                        </span>
                                        <span className="num-mono text-[10px] text-eve-muted">
                                          {(s.skillpointsInSkill / 1_000_000).toFixed(2)}M SP
                                        </span>
                                        {!s.isTraining && (
                                          <span className="inline-flex items-center gap-1 border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300">
                                            <AlertTriangle className="h-2.5 w-2.5" />
                                            Not in Queue
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex items-center gap-2">
                                        <span className="num-mono text-[10px] text-eve-muted">
                                          {pct.toFixed(0)}%
                                        </span>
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
                                    <div className="h-1.5 w-full overflow-hidden border border-eve-border bg-eve-bg">
                                      <div
                                        className="h-full bg-emerald-400 transition-all"
                                        style={{ width: `${Math.min(100, pct)}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-eve-text">{p.currentSkill}</span>
                          <span className="num-mono text-eve-muted">
                            {p.currentProgressPct.toFixed(0)}% · Queue: {p.queueHoursLeft.toFixed(1)}h left
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden border border-eve-border bg-eve-bg">
                          <div
                            className={`h-full transition-all ${
                              p.queueHoursLeft < 24 ? 'bg-eve-danger' : 'bg-emerald-400'
                            }`}
                            style={{ width: `${p.currentProgressPct}%` }}
                          />
                        </div>
                      </div>

                      {p.attributes && (
                        <div className="text-[11px] text-eve-muted">
                          <strong className="text-eve-text">Attributes:</strong> Per {p.attributes.per} · Wil{' '}
                          {p.attributes.wil} · Int {p.attributes.int} · Mem {p.attributes.mem} · Cha{' '}
                          {p.attributes.cha}
                          {p.attributes.cha > 17 && (
                            <span className="ml-2 text-amber-300">
                              (Suggest remap: move Charisma into Perception/Willpower or Int/Mem)
                            </span>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-eve-muted">
                        <div>
                          <strong className="text-eve-text">Implants:</strong>{' '}
                          {p.hasTrainingImplants ? (
                            <span className="text-emerald-300">
                              Training Implants detected ({p.implants.join(', ')})
                            </span>
                          ) : p.cloneHasImplants ? (
                            <span className="font-semibold text-amber-300">
                              Training Implants Detected - Not in active clone!
                            </span>
                          ) : (
                            <span>None detected on any clone</span>
                          )}
                        </div>
                        <label className="flex items-center gap-1.5">
                          <span>Cerebral Booster Expiry:</span>
                          <input
                            type="datetime-local"
                            value={boosters[p.characterId] ?? ''}
                            onChange={(e) =>
                              setBoosters((prev) => ({ ...prev, [p.characterId]: e.target.value }))
                            }
                            className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })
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

      {planModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
              5.5M SP Training Plan
            </div>
            <pre className="border border-eve-border bg-eve-bg p-3 text-xs text-eve-text">
              {[
                'Cybernetics V',
                'Biology V',
                'Spaceship Command V',
                'Navigation V',
                'Gunnery V',
                'CPU Management V',
                'Power Grid Management V'
              ].join('\n')}
            </pre>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => {
                  const plan = [
                    'Cybernetics V',
                    'Biology V',
                    'Spaceship Command V',
                    'Navigation V',
                    'Gunnery V',
                    'CPU Management V',
                    'Power Grid Management V'
                  ].join('\n');
                  void window.eveLens.clipboard.writeText(plan);
                  setCopiedPlan(true);
                  setTimeout(() => setCopiedPlan(false), 2000);
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                {copiedPlan ? 'Copied!' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={() => setPlanModalOpen(false)}
                className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {openSkillPickerCharId !== null && (() => {
        const targetPilot = characters.find((f) => f.characterId === openSkillPickerCharId);
        const plan = getPilotPlan(openSkillPickerCharId);
        const allSkills = pilotSkillsMap[openSkillPickerCharId] ?? [];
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
        const groups = Array.from(byGroup.entries()).sort((a, b) => a[0].localeCompare(b[0]));

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel flex max-h-[85vh] w-full max-w-2xl flex-col shadow-2xl">
              <div className="photon-header flex items-center justify-between px-4 py-2.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  Extraction Plan — {targetPilot?.characterName ?? `Pilot #${openSkillPickerCharId}`}
                </span>
                <button
                  type="button"
                  onClick={() => setOpenSkillPickerCharId(null)}
                  className="text-xs text-eve-muted hover:text-eve-text"
                >
                  ✕
                </button>
              </div>
              <div className="border-b border-eve-border bg-eve-bg/60 p-3">
                <input
                  type="text"
                  autoFocus
                  value={skillPickerSearch}
                  onChange={(e) => setSkillPickerSearch(e.target.value)}
                  placeholder="Search skills or categories..."
                  className="w-full border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                />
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
                                  <span className="text-eve-text">{s.skillName}</span>
                                  {s.isTraining && (
                                    <span className="border border-emerald-500/50 bg-emerald-500/15 px-1 py-0.2 text-[9px] text-emerald-300">
                                      In Queue
                                    </span>
                                  )}
                                </span>
                                <span className="num-mono text-[11px] text-eve-accent">
                                  {(s.skillpointsInSkill / 1_000_000).toFixed(2)}M SP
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
              <div className="flex items-center justify-between border-t border-eve-border bg-eve-panel px-4 py-2.5 text-xs">
                <span className="text-eve-muted">
                  Selected: <strong className="text-eve-text">{plan.selectedSkillIds.length}</strong> skills
                </span>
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
        );
      })()}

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
  );
}
