import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Plus, RefreshCw, Syringe, Trash2 } from 'lucide-react';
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
    localStorage.setItem(OMEGA_KEY, JSON.stringify(omegaDates));
  }, [omegaDates]);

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
          className="inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-text hover:border-eve-accent"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh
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
          <div className="text-[11px] text-eve-text">
            MPTC:{' '}
            <strong className="text-emerald-300">
              {prices.mptc <= nesMptcIsk ? 'Market' : 'NES (485 PLEX)'}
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

      {/* Show 5.5M SP Plan */}
      <div className="photon-panel flex items-center justify-start px-3 py-2 text-[11px]">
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
        <div className="photon-panel p-6 text-center text-xs text-eve-muted">
          No skill farmer pilots selected yet. Pick a pilot above and click Add Farmer.
        </div>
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
                      type="number"
                      min={0}
                      value={ownedPlex[accountName] ?? ''}
                      onChange={(e) =>
                        setOwnedPlex((prev) => ({ ...prev, [accountName]: e.target.value }))
                      }
                      placeholder="0"
                      className="w-16 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-amber-300"
                    />
                  </label>
                  <label className="flex items-center gap-1 text-[10px] text-eve-muted">
                    <span>Omega Expiry:</span>
                    <input
                      type="date"
                      value={omegaDates[accountName] ?? ''}
                      onChange={(e) =>
                        setOmegaDates((prev) => ({ ...prev, [accountName]: e.target.value }))
                      }
                      className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-text"
                    />
                  </label>
                </div>
              </div>
              <div className="divide-y divide-eve-border/50">
                {pilots.map((p) => {
                  const extractableSp = Math.max(0, p.totalSp - 5_500_000);
                  const spNeededForNext = 500_000 - (extractableSp % 500_000);
                  const hrsToExtract = p.totalSp >= 5_500_000 ? 0 : (5_500_000 - p.totalSp) / spPerHr5;
                  const hrsNextBlock = spNeededForNext / spPerHr5;

                  return (
                    <div key={p.characterId} className="space-y-2 p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-eve-text">{p.characterName}</span>
                          <span className="num-mono text-[11px] text-eve-muted">
                            {(p.totalSp / 1_000_000).toFixed(2)}M SP
                          </span>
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
                            onClick={() => setFarmerIds((prev) => prev.filter((x) => x !== p.characterId))}
                            title="Remove from Skill Farmers"
                            className="text-eve-muted hover:text-eve-danger"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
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
    </div>
  );
}
