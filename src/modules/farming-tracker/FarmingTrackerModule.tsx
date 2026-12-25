import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Flame, FolderOpen, Pencil, Play, Square, Trash2, TrendingUp } from 'lucide-react';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { MultiboxGridBar } from '@/core/components/MultiboxGridBar';
import { useAccounts } from '@/core/contexts/AccountContext';
import { getGamelogsDir, setGlobalEveLogsFolder, subscribeEveLogsRoot } from '@/core/utils/eveLogs';
import { IncomeGraph, type IncomePoint } from './IncomeGraph';

export const FARMING_ACTIVITY_TYPES = [
  'Combat Sites',
  'Missions',
  'Abyssals',
  'Incursions',
  'Events',
  'Other'
] as const;

export type FarmingActivityType = (typeof FARMING_ACTIVITY_TYPES)[number];

type LegacyFarmingMode = 'ratting' | 'missions' | 'abyssal' | 'incursions';

interface LpCorpEntry {
  corporationId: number;
  corporationName: string;
  lp: number;
}

interface FarmingSession {
  id: string;
  mode?: LegacyFarmingMode | 'pve-combat';
  activityType?: FarmingActivityType;
  name: string;
  note: string;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  bountyIsk: number;
  missionRewardIsk?: number;
  lpEarned?: number;
  lpBreakdown?: LpCorpEntry[];
  lootIsk: number;
  filamentCostIsk: number;
  runsCount: number;
  highestHitDealt: number;
  highestHitReceived: number;
  shipsKilled: number;
  totalJumps?: number;
  history: IncomePoint[];
  topLootItems?: Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }>;
  multiboxPilots?: Array<{
    characterId: number;
    characterName: string;
    netIsk: number;
    bountiesIsk: number;
    missionRewardIsk: number;
    lpEarned: number;
    lootIsk: number;
    runsCount: number;
    highestHitDealt: number;
    highestHitReceived: number;
    shipsKilled: number;
    totalJumps: number;
  }>;
}

const MISSION_REWARD_REF_TYPES = new Set([
  'agent_mission_reward',
  'agent_mission_time_bonus_reward',
  'corporate_reward_payout'
]);

function getSessionActivityLabel(s: FarmingSession): FarmingActivityType {
  if (s.activityType) return s.activityType;
  if (s.mode === 'missions') return 'Missions';
  if (s.mode === 'abyssal') return 'Abyssals';
  if (s.mode === 'incursions') return 'Incursions';
  return 'Combat Sites';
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

export function resolvePollingCharacterIds(
  trackerTab: 'solo' | 'multibox' | 'saved',
  soloCharacterId: number | null,
  allCharacterIds: number[]
): number[] {
  if (trackerTab === 'solo' && soloCharacterId !== null) {
    return [soloCharacterId];
  }
  return allCharacterIds;
}

export function FarmingTrackerModule({ activeCharacterId }: { activeCharacterId: number | null }) {
  const { characters } = useAccounts();
  const [trackerTab, setTrackerTab] = useState<'solo' | 'multibox' | 'saved'>(() => {
    try {
      const s = localStorage.getItem('eveLens:farmingTab');
      if (s === 'solo' || s === 'multibox' || s === 'saved') return s;
    } catch {
      // ignore
    }
    return 'solo';
  });
  const [soloCharacterId, setSoloCharacterId] = useState<number | null>(activeCharacterId);
  useEffect(() => {
    try {
      localStorage.setItem('eveLens:farmingTab', trackerTab);
    } catch {
      // ignore
    }
  }, [trackerTab]);
  const characterIds = useMemo(() => {
    const ids = new Set<number>();
    for (const char of characters) {
      if (char.characterId) ids.add(char.characterId);
    }
    if (activeCharacterId) ids.add(activeCharacterId);
    return Array.from(ids);
  }, [characters, activeCharacterId]);

  const pollingCharacterIds = useMemo(
    () =>
      resolvePollingCharacterIds(
        trackerTab,
        soloCharacterId ?? activeCharacterId,
        characterIds
      ),
    [trackerTab, soloCharacterId, activeCharacterId, characterIds]
  );

  const [activityType, setActivityType] = useState<FarmingActivityType>('Combat Sites');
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
  const [missionRewardIsk, setMissionRewardIsk] = useState(0);
  const [lpEarned, setLpEarned] = useState(0);
  const [lpBreakdown, setLpBreakdown] = useState<LpCorpEntry[]>([]);
  const [lootIsk, setLootIsk] = useState(0);
  const corpNamesRef = useRef<Map<number, string>>(new Map());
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
  const [perPilotStats, setPerPilotStats] = useState<
    Record<
      number,
      {
        bountiesIsk: number;
        missionRewardIsk: number;
        lpEarned: number;
        lootIsk: number;
        runsCount: number;
        highestHitDealt: number;
        highestHitReceived: number;
        shipsKilled: number;
        totalJumps: number;
      }
    >
  >({});
  const [gamelogsFolder, setGamelogsFolder] = useState(() => getGamelogsDir());

  useEffect(() => {
    return subscribeEveLogsRoot(() => {
      setGamelogsFolder(getGamelogsDir());
    });
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sessions));
  }, [sessions]);

  useEffect(() => {
    void window.eveLens.market
      .listNpcCorporations()
      .then((corps) => {
        for (const c of corps) {
          corpNamesRef.current.set(c.id, c.name);
        }
      })
      .catch(() => {});
    void window.eveLens.market
      .getQuotesForTypes(JITA_REGION_ID, [PLEX_TYPE_ID])
      .then((quotes) => {
        const q = quotes[PLEX_TYPE_ID];
        if (q?.sellMin && q.sellMin > 0) setPlexPrice(q.sellMin);
      })
      .catch(() => {});
  }, []);

  const resolveCorpName = useCallback(async (corpId: number): Promise<string> => {
    const cached = corpNamesRef.current.get(corpId);
    if (cached) return cached;
    try {
      const info = await window.eveLens.esi.request<{ name?: string }>(`/corporations/${corpId}`);
      if (info?.name) {
        corpNamesRef.current.set(corpId, info.name);
        return info.name;
      }
    } catch {
      // ignore
    }
    return `Corp #${corpId}`;
  }, []);

  useEffect(() => {
    if (!running || !startedAt) return;
    const t = window.setInterval(() => {
      setElapsedSec(Math.max(1, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => window.clearInterval(t);
  }, [running, startedAt]);

  // Auto-pull Gamelogs (bounties, combat stats), ESI (mission rewards, LP) & track jumps across ALL connected characters
  const seenJournalKeysRef = useRef<Set<string>>(new Set());
  const lpBaselineRef = useRef<Map<number, Map<number, number>>>(new Map());
  const lastSysByCharRef = useRef<Map<number, number>>(new Map());
  const pendingReconcilesRef = useRef<
    Array<{
      sessionId: string;
      startedAt: number;
      endedAt: number;
      expiresAt: number;
      seenJournalKeys: Set<string>;
      lpBaseline: Map<number, Map<number, number>>;
      characterIds: number[];
      trackLp: boolean;
    }>
  >([]);
  const liveValuesRef = useRef({
    esiBountyIsk,
    missionRewardIsk,
    lootIsk,
    filamentCostIsk,
    activityType
  });
  liveValuesRef.current = {
    esiBountyIsk,
    missionRewardIsk,
    lootIsk,
    filamentCostIsk,
    activityType
  };

  useEffect(() => {
    if (!running || !startedAt) return;

    const pollLoc = async () => {
      for (const cid of pollingCharacterIds) {
        try {
          const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
            `/characters/${cid}/location`,
            { characterId: cid }
          );
          if (loc?.solar_system_id) {
            const prevSys = lastSysByCharRef.current.get(cid);
            if (prevSys !== undefined && prevSys !== loc.solar_system_id) {
              setTotalJumps((j) => j + 1);
            }
            lastSysByCharRef.current.set(cid, loc.solar_system_id);
          }
        } catch {
          // ignore
        }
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
              const v = liveValuesRef.current;
              const newNet =
                res.bountyIsk +
                v.missionRewardIsk +
                v.lootIsk -
                (v.activityType === 'Abyssals' ? v.filamentCostIsk : 0);
              setHistory((h) => [...h, { elapsedSec: elapsed, totalIsk: newNet }]);
            }
            return res.bountyIsk;
          });
        }
      } catch {
        // ignore
      }
    };

    const pollEsiRewardsAndLp = async () => {
      let addedMissionIskTotal = 0;
      for (const cid of pollingCharacterIds) {
        try {
          const journal = await window.eveLens.esi.request<
            Array<{ id: number; date: string; ref_type: string; amount?: number }>
          >(`/characters/${cid}/wallet/journal`, { characterId: cid });
          if (Array.isArray(journal)) {
            for (const entry of journal) {
              const key = `${cid}:${entry.id}`;
              if (seenJournalKeysRef.current.has(key)) continue;
              seenJournalKeysRef.current.add(key);
              const entryTime = Date.parse(entry.date);
              if (!Number.isFinite(entryTime) || entryTime < startedAt) continue;
              if (
                MISSION_REWARD_REF_TYPES.has(entry.ref_type) &&
                typeof entry.amount === 'number' &&
                entry.amount > 0
              ) {
                addedMissionIskTotal += entry.amount;
              }
            }
          }
        } catch {
          // ignore if wallet scope missing or transient ESI error
        }
      }

      if (addedMissionIskTotal > 0) {
        setMissionRewardIsk((prev) => {
          const nextMission = prev + addedMissionIskTotal;
          const elapsed = Math.max(1, Math.floor((Date.now() - startedAt) / 1000));
          const v = liveValuesRef.current;
          const newNet =
            v.esiBountyIsk +
            nextMission +
            v.lootIsk -
            (v.activityType === 'Abyssals' ? v.filamentCostIsk : 0);
          setHistory((h) => [...h, { elapsedSec: elapsed, totalIsk: newNet }]);
          return nextMission;
        });
      }

      let totalLpGained = 0;
      let anyLpRead = false;
      const lpByCorp = new Map<number, number>();
      for (const cid of pollingCharacterIds) {
        try {
          const lpRows = await window.eveLens.esi.request<
            Array<{ corporation_id: number; loyalty_points: number }>
          >(`/characters/${cid}/loyalty/points`, { characterId: cid });
          if (Array.isArray(lpRows)) {
            anyLpRead = true;
            let base = lpBaselineRef.current.get(cid);
            if (!base) {
              base = new Map<number, number>();
              for (const row of lpRows) {
                base.set(row.corporation_id, row.loyalty_points);
              }
              lpBaselineRef.current.set(cid, base);
            } else {
              for (const row of lpRows) {
                const startVal = base.get(row.corporation_id) ?? 0;
                if (row.loyalty_points > startVal) {
                  const delta = row.loyalty_points - startVal;
                  totalLpGained += delta;
                  lpByCorp.set(row.corporation_id, (lpByCorp.get(row.corporation_id) ?? 0) + delta);
                }
              }
            }
          }
        } catch {
          // ignore if loyalty scope missing or transient ESI error
        }
      }
      if (anyLpRead) {
        setLpEarned((prev) => Math.max(prev, totalLpGained));
        if (lpByCorp.size > 0) {
          const entries: LpCorpEntry[] = await Promise.all(
            Array.from(lpByCorp.entries()).map(async ([corporationId, lp]) => ({
              corporationId,
              corporationName: await resolveCorpName(corporationId),
              lp
            }))
          );
          entries.sort((a, b) => b.lp - a.lp);
          setLpBreakdown(entries);
        }
      }
    };

    void pollLoc();
    void pollGamelogs();
    void pollEsiRewardsAndLp();
    const locTimer = window.setInterval(() => void pollLoc(), 20_000);
    const gamelogTimer = window.setInterval(() => void pollGamelogs(), 15_000);
    const esiTimer = window.setInterval(() => void pollEsiRewardsAndLp(), 60_000);
    return () => {
      window.clearInterval(locTimer);
      window.clearInterval(gamelogTimer);
      window.clearInterval(esiTimer);
    };
  }, [running, startedAt, pollingCharacterIds, gamelogsFolder, resolveCorpName]);

  // Post-save ESI reconciliation: catches delayed ESI wallet journal (up to 60m cache) & LP updates for 65 minutes after a session ends
  useEffect(() => {
    const reconcileTimer = window.setInterval(() => {
      const now = Date.now();
      pendingReconcilesRef.current = pendingReconcilesRef.current.filter((p) => now <= p.expiresAt);
      if (pendingReconcilesRef.current.length === 0) return;

      void (async () => {
        for (const pending of pendingReconcilesRef.current) {
          let lateMissionIsk = 0;
          for (const cid of pending.characterIds) {
            try {
              const journal = await window.eveLens.esi.request<
                Array<{ id: number; date: string; ref_type: string; amount?: number }>
              >(`/characters/${cid}/wallet/journal`, { characterId: cid });
              if (Array.isArray(journal)) {
                for (const entry of journal) {
                  const key = `${cid}:${entry.id}`;
                  if (pending.seenJournalKeys.has(key)) continue;
                  pending.seenJournalKeys.add(key);
                  const entryTime = Date.parse(entry.date);
                  if (!Number.isFinite(entryTime) || entryTime < pending.startedAt || entryTime > pending.endedAt) {
                    continue;
                  }
                  if (
                    MISSION_REWARD_REF_TYPES.has(entry.ref_type) &&
                    typeof entry.amount === 'number' &&
                    entry.amount > 0
                  ) {
                    lateMissionIsk += entry.amount;
                  }
                }
              }
            } catch {
              // ignore
            }
          }

          let lateLpTotal: number | null = null;
          let lateLpBreakdown: LpCorpEntry[] | null = null;
          if (pending.trackLp) {
            let lpSum = 0;
            let anyRead = false;
            const lpByCorp = new Map<number, number>();
            for (const cid of pending.characterIds) {
              try {
                const lpRows = await window.eveLens.esi.request<
                  Array<{ corporation_id: number; loyalty_points: number }>
                >(`/characters/${cid}/loyalty/points`, { characterId: cid });
                if (Array.isArray(lpRows)) {
                  anyRead = true;
                  const base = pending.lpBaseline.get(cid);
                  if (base) {
                    for (const row of lpRows) {
                      const startVal = base.get(row.corporation_id) ?? 0;
                      if (row.loyalty_points > startVal) {
                        const delta = row.loyalty_points - startVal;
                        lpSum += delta;
                        lpByCorp.set(row.corporation_id, (lpByCorp.get(row.corporation_id) ?? 0) + delta);
                      }
                    }
                  }
                }
              } catch {
                // ignore
              }
            }
            if (anyRead) {
              lateLpTotal = lpSum;
              if (lpByCorp.size > 0) {
                lateLpBreakdown = await Promise.all(
                  Array.from(lpByCorp.entries()).map(async ([corporationId, lp]) => ({
                    corporationId,
                    corporationName: await resolveCorpName(corporationId),
                    lp
                  }))
                );
                lateLpBreakdown.sort((a, b) => b.lp - a.lp);
              }
            }
          }

          if (lateMissionIsk > 0 || lateLpTotal !== null) {
            setSessions((prev) =>
              prev.map((s) => {
                if (s.id !== pending.sessionId) return s;
                const nextMission = (s.missionRewardIsk ?? 0) + lateMissionIsk;
                const nextLp = lateLpTotal !== null ? Math.max(s.lpEarned ?? 0, lateLpTotal) : (s.lpEarned ?? 0);
                const nextBreakdown =
                  lateLpBreakdown && lateLpTotal !== null && lateLpTotal >= (s.lpEarned ?? 0)
                    ? lateLpBreakdown
                    : s.lpBreakdown;
                if (
                  nextMission === (s.missionRewardIsk ?? 0) &&
                  nextLp === (s.lpEarned ?? 0) &&
                  nextBreakdown === s.lpBreakdown
                ) {
                  return s;
                }
                const nextNet = s.bountyIsk + nextMission + s.lootIsk - s.filamentCostIsk;
                const nextHistory =
                  lateMissionIsk > 0
                    ? [...s.history, { elapsedSec: s.durationSec, totalIsk: nextNet }]
                    : s.history;
                const updated = {
                  ...s,
                  missionRewardIsk: nextMission,
                  lpEarned: nextLp,
                  lpBreakdown: nextBreakdown,
                  history: nextHistory
                };
                setViewingSession((v) => (v?.id === updated.id ? updated : v));
                return updated;
              })
            );
          }
        }
      })();
    }, 30_000);
    return () => window.clearInterval(reconcileTimer);
  }, [characterIds, resolveCorpName]);

  const netIsk = esiBountyIsk + missionRewardIsk + lootIsk - (activityType === 'Abyssals' ? filamentCostIsk : 0);
  const iskPerHour = elapsedSec > 0 ? (netIsk / elapsedSec) * 3600 : 0;
  const plex500Cost = plexPrice * 500;
  const hoursTo500Plex = iskPerHour > 0 ? plex500Cost / iskPerHour : null;

  useEffect(() => {
    try {
      localStorage.setItem(
        'eveLens:farmingLive',
        JSON.stringify({
          running,
          activityType,
          sessionName,
          sessionNote,
          elapsedSec,
          bountyIsk: esiBountyIsk,
          missionRewardIsk,
          lpEarned,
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
  }, [running, activityType, sessionName, sessionNote, elapsedSec, esiBountyIsk, missionRewardIsk, lpEarned, netIsk, iskPerHour, runsCount, highestHitDealt, highestHitReceived, shipsKilled, totalJumps, history]);

  const parseAndAppraiseText = useCallback(async (text: string) => {
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      return { total: 0, items: [] as Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }> };
    }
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
    return { total, items: Array.from(itemMap.values()) };
  }, []);

  const appraiseLoot = async (text: string) => {
    setLootPaste(text);
    if (!text.trim()) {
      setLootPreviewIsk(null);
      setLootPreviewItems([]);
      return;
    }
    setLootAppraising(true);
    try {
      const { total, items } = await parseAndAppraiseText(text);
      setLootPreviewIsk(total);
      setLootPreviewItems(items);
    } finally {
      setLootAppraising(false);
    }
  };

  const commitLootToTotals = useCallback(
    (addedIsk: number, addedItems: Array<{ typeId?: number; name: string; quantity: number; totalIsk: number }>) => {
      if (addedIsk <= 0) return;
      setLootIsk((prevLoot) => {
        const nextLoot = prevLoot + addedIsk;
        const nextNet = esiBountyIsk + missionRewardIsk + nextLoot - (activityType === 'Abyssals' ? filamentCostIsk : 0);
        setHistory((prevH) => [...prevH, { elapsedSec, totalIsk: nextNet }]);
        return nextLoot;
      });
      if (addedItems.length > 0) {
        setLootItems((prev) => {
          const map = new Map(prev.map((it) => [it.name.toLowerCase(), { ...it }]));
          for (const it of addedItems) {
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
    },
    [activityType, elapsedSec, esiBountyIsk, missionRewardIsk, filamentCostIsk]
  );

  // Per-pilot ESI wallet journal (bounties + mission rewards) and LP polling for Multibox mode
  const multiboxLpBaselineRef = useRef<Map<number, number>>(new Map());
  useEffect(() => {
    if (!running) {
      multiboxLpBaselineRef.current.clear();
      return;
    }
    let cancelled = false;
    const pollMultibox = async () => {
      let ids: number[] = [];
      try {
        const raw = localStorage.getItem('eveLens:farmingMultibox');
        if (raw) {
          const parsed = JSON.parse(raw) as { enabled?: boolean; slots?: Array<number | null> };
          if ((parsed.enabled || trackerTab === 'multibox') && Array.isArray(parsed.slots)) {
            ids = Array.from(new Set(parsed.slots.filter((id): id is number => typeof id === 'number')));
          }
        }
      } catch {
        // ignore
      }
      if (ids.length === 0 || !startedAt) return;

      await Promise.all(
        ids.map(async (cid) => {
          try {
            const [journal, lpRows] = await Promise.all([
              window.eveLens.esi
                .request<Array<{ date: string; ref_type: string; amount?: number }>>(
                  `/characters/${cid}/wallet/journal/`,
                  { characterId: cid }
                )
                .catch(() => []),
              window.eveLens.esi
                .request<Array<{ corporation_id: number; loyalty_points: number }>>(
                  `/characters/${cid}/loyalty/points/`,
                  { characterId: cid }
                )
                .catch(() => [])
            ]);
            if (cancelled) return;

            let bounties = 0;
            let missions = 0;
            if (Array.isArray(journal)) {
              for (const row of journal) {
                const ts = Date.parse(row.date);
                if (!Number.isFinite(ts) || ts < startedAt) continue;
                const amt = Number(row.amount ?? 0);
                if (amt <= 0) continue;
                if (row.ref_type === 'bounty_prizes') bounties += amt;
                else if (MISSION_REWARD_REF_TYPES.has(row.ref_type)) missions += amt;
              }
            }

            let lpDelta = 0;
            if (Array.isArray(lpRows)) {
              const totalLp = lpRows.reduce((sum, r) => sum + (r.loyalty_points || 0), 0);
              if (!multiboxLpBaselineRef.current.has(cid)) {
                multiboxLpBaselineRef.current.set(cid, totalLp);
              } else {
                lpDelta = Math.max(0, totalLp - (multiboxLpBaselineRef.current.get(cid) ?? totalLp));
              }
            }

            setPerPilotStats((prev) => {
              const cur = prev[cid] ?? {
                bountiesIsk: 0,
                missionRewardIsk: 0,
                lpEarned: 0,
                lootIsk: 0,
                runsCount: 0,
                highestHitDealt: 0,
                highestHitReceived: 0,
                shipsKilled: 0,
                totalJumps: 0
              };
              return {
                ...prev,
                [cid]: {
                  ...cur,
                  bountiesIsk: bounties,
                  missionRewardIsk: missions,
                  lpEarned: lpDelta
                }
              };
            });
          } catch {
            // ignore
          }
        })
      );
    };

    if (!running || trackerTab !== 'multibox') return;
    void pollMultibox();
    const timer = window.setInterval(() => void pollMultibox(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [running, startedAt, trackerTab]);

  const handleStart = useCallback(() => {
    const now = Date.now();
    // Stop LP reconciliation on older sessions once a new session starts to prevent double-counting
    for (const p of pendingReconcilesRef.current) {
      p.trackLp = false;
    }
    seenJournalKeysRef.current = new Set();
    lpBaselineRef.current = new Map();
    lastSysByCharRef.current = new Map();
    setStartedAt(now);
    setElapsedSec(1);
    setEsiBountyIsk(0);
    setMissionRewardIsk(0);
    setLpEarned(0);
    setLpBreakdown([]);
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
  }, []);

  const overlayActionsRef = useRef({
    running,
    handleStart,
    handleStopAndSave: () => {},
    parseAndAppraiseText,
    commitLootToTotals
  });
  overlayActionsRef.current = {
    running,
    handleStart,
    handleStopAndSave: () => {
      setNamePromptOpen(true);
    },
    parseAndAppraiseText,
    commitLootToTotals
  };

  useEffect(() => {
    const applyActivity = (next: string | null) => {
      if (next && (FARMING_ACTIVITY_TYPES as readonly string[]).includes(next)) {
        setActivityType(next as FarmingActivityType);
      }
    };
    const handleOverlayPasteLoot = async (rawText: string) => {
      if (!overlayActionsRef.current.running || !rawText.trim()) return;
      try {
        const { total, items } = await overlayActionsRef.current.parseAndAppraiseText(rawText);
        if (total > 0) {
          overlayActionsRef.current.commitLootToTotals(total, items);
          localStorage.setItem('eveLens:farmingPasteResult', JSON.stringify({ ok: true, addedIsk: total, at: Date.now() }));
        } else {
          localStorage.setItem('eveLens:farmingPasteResult', JSON.stringify({ ok: false, error: 'No priced items found', at: Date.now() }));
        }
      } catch {
        localStorage.setItem('eveLens:farmingPasteResult', JSON.stringify({ ok: false, error: 'Appraisal failed', at: Date.now() }));
      }
      localStorage.setItem('eveLens:farmingPasteResultNonce', String(Date.now()));
      window.dispatchEvent(new Event('nel:farming-paste-result'));
    };

    const onAddRun = () => setRunsCount((r) => r + 1);
    const onSubRun = () => setRunsCount((r) => Math.max(0, r - 1));
    const onStartSession = () => overlayActionsRef.current.handleStart();
    const onStopSession = () => overlayActionsRef.current.handleStopAndSave();
    const onSetActivity = (e: Event) => applyActivity((e as CustomEvent<string>).detail);
    const onPasteLoot = (e: Event) => void handleOverlayPasteLoot((e as CustomEvent<string>).detail || '');

    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:farmingAddRunNonce') setRunsCount((r) => r + 1);
      if (e.key === 'eveLens:farmingSubRunNonce') setRunsCount((r) => Math.max(0, r - 1));
      if (e.key === 'eveLens:farmingStartNonce') overlayActionsRef.current.handleStart();
      if (e.key === 'eveLens:farmingStopNonce') overlayActionsRef.current.handleStopAndSave();
      if (e.key === 'eveLens:farmingSetActivityNonce') {
        applyActivity(localStorage.getItem('eveLens:farmingSetActivity'));
      }
      if (e.key === 'eveLens:farmingPasteLootNonce') {
        void handleOverlayPasteLoot(localStorage.getItem('eveLens:farmingPasteLoot') ?? '');
      }
    };

    window.addEventListener('nel:farming-add-run', onAddRun);
    window.addEventListener('nel:farming-sub-run', onSubRun);
    window.addEventListener('nel:farming-start-session', onStartSession);
    window.addEventListener('nel:farming-stop-session', onStopSession);
    window.addEventListener('nel:farming-set-activity', onSetActivity);
    window.addEventListener('nel:farming-paste-loot', onPasteLoot);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('nel:farming-add-run', onAddRun);
      window.removeEventListener('nel:farming-sub-run', onSubRun);
      window.removeEventListener('nel:farming-start-session', onStartSession);
      window.removeEventListener('nel:farming-stop-session', onStopSession);
      window.removeEventListener('nel:farming-set-activity', onSetActivity);
      window.removeEventListener('nel:farming-paste-loot', onPasteLoot);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const finalizeSave = (finalName: string, finalNote: string) => {
    if (!startedAt) return;
    const endedAt = Date.now();
    const dur = Math.max(1, Math.floor((endedAt - startedAt) / 1000));
    const finalHistory = [...history, { elapsedSec: dur, totalIsk: netIsk }];
    const saved: FarmingSession = {
      id: `${startedAt}`,
      mode: 'pve-combat',
      activityType,
      name: finalName.trim() || `${activityType} Session`,
      note: finalNote.trim(),
      startedAt,
      endedAt,
      durationSec: dur,
      bountyIsk: esiBountyIsk,
      missionRewardIsk,
      lpEarned,
      lpBreakdown,
      lootIsk,
      filamentCostIsk: activityType === 'Abyssals' ? filamentCostIsk : 0,
      runsCount,
      highestHitDealt,
      highestHitReceived,
      shipsKilled,
      totalJumps,
      history: finalHistory,
      topLootItems: [...lootItems].sort((a, b) => b.totalIsk - a.totalIsk).slice(0, 5),
      multiboxPilots: (() => {
        try {
          const mbRaw = localStorage.getItem('eveLens:farmingMultibox');
          if (!mbRaw) return undefined;
          const mb = JSON.parse(mbRaw) as { enabled?: boolean; slots?: Array<number | null> };
          if (trackerTab !== 'multibox' || !Array.isArray(mb.slots)) return undefined;
          const ids = mb.slots.filter((id): id is number => typeof id === 'number');
          if (ids.length === 0) return undefined;
          return ids.map((id) => {
            const ch = characters.find((c) => c.characterId === id);
            const ps = perPilotStats[id];
            const pNet = ps ? ps.bountiesIsk + ps.missionRewardIsk + ps.lootIsk : 0;
            return {
              characterId: id,
              characterName: ch?.characterName ?? `Pilot #${id}`,
              netIsk: ps ? pNet : 0,
              bountiesIsk: ps?.bountiesIsk ?? 0,
              missionRewardIsk: ps?.missionRewardIsk ?? 0,
              lpEarned: ps?.lpEarned ?? 0,
              lootIsk: ps?.lootIsk ?? 0,
              runsCount: ps?.runsCount ?? 0,
              highestHitDealt: ps?.highestHitDealt ?? 0,
              highestHitReceived: ps?.highestHitReceived ?? 0,
              shipsKilled: ps?.shipsKilled ?? 0,
              totalJumps: ps?.totalJumps ?? 0
            };
          });
        } catch {
          return undefined;
        }
      })()
    };
    setSessions((prev) => [saved, ...prev]);
    setPerPilotStats({});
    const clonedBaseline = new Map<number, Map<number, number>>();
    for (const [cid, m] of lpBaselineRef.current.entries()) {
      clonedBaseline.set(cid, new Map(m));
    }
    pendingReconcilesRef.current.push({
      sessionId: saved.id,
      startedAt,
      endedAt,
      expiresAt: endedAt + 65 * 60 * 1000,
      seenJournalKeys: new Set(seenJournalKeysRef.current),
      lpBaseline: clonedBaseline,
      characterIds: pollingCharacterIds,
      trackLp: true
    });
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

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      {/* Tab Bar */}
      <div className="flex items-center gap-1.5 border-b border-eve-border pb-2">
        {(
          [
            { id: 'solo', label: 'Solo Tracker' },
            { id: 'multibox', label: 'Multibox Tracker' },
            { id: 'saved', label: `Saved Sessions (${sessions.length})` }
          ] as const
        ).map((t) => {
          const isPulsing = running && trackerTab === t.id && (t.id === 'solo' || t.id === 'multibox');
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTrackerTab(t.id)}
              className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
                trackerTab === t.id
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              } ${isPulsing ? 'animate-pulse border-emerald-400 text-emerald-300' : ''}`}
            >
              {isPulsing && <span className="h-2 w-2 rounded-full bg-emerald-400" />}
              {t.label}
            </button>
          );
        })}
      </div>

      {trackerTab === 'multibox' && (
        <div className="space-y-3">
          <div className="photon-panel flex items-center justify-between gap-2 px-3 py-2">
            <span className="text-xs font-semibold text-eve-text">Multibox Farming Session</span>
            <div className="flex items-center gap-2">
              <select
                value={activityType}
                onChange={(e) => setActivityType(e.target.value as FarmingActivityType)}
                disabled={running}
                className="border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent disabled:opacity-60"
              >
                {FARMING_ACTIVITY_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {!running ? (
                <button
                  type="button"
                  onClick={handleStart}
                  className="inline-flex shrink-0 items-center gap-1.5 border border-emerald-500/60 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Play className="h-3.5 w-3.5" />
                  Start Session
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStopAndSave}
                  className="inline-flex shrink-0 items-center gap-1.5 border border-eve-danger/60 bg-eve-danger/15 px-3 py-1.5 text-xs font-semibold text-eve-danger hover:bg-eve-danger/25"
                >
                  <Square className="h-3.5 w-3.5" />
                  Stop &amp; Save
                </button>
              )}
            </div>
          </div>
          <MultiboxGridBar
            storageKey="eveLens:farmingMultibox"
            activeCharacterId={activeCharacterId}
            modeLabel="Farmer"
            isRunning={running}
            onAppraiseLoot={async (text) => (await parseAndAppraiseText(text)).total}
            onAddLoot={(charId, isk) => {
              const nextLoot = lootIsk + isk;
              setLootIsk(nextLoot);
              addHistoryPoint(esiBountyIsk + missionRewardIsk + nextLoot - filamentCostIsk);
              if (charId) {
                setPerPilotStats((prev) => {
                  const cur = prev[charId] ?? {
                    bountiesIsk: 0,
                    missionRewardIsk: 0,
                    lpEarned: 0,
                    lootIsk: 0,
                    runsCount: 0,
                    highestHitDealt: 0,
                    highestHitReceived: 0,
                    shipsKilled: 0,
                    totalJumps: 0
                  };
                  return { ...prev, [charId]: { ...cur, lootIsk: cur.lootIsk + isk } };
                });
              }
            }}
            onAdjustRuns={(charId, delta) => {
              if (!charId) return;
              setPerPilotStats((prev) => {
                const cur = prev[charId] ?? {
                  bountiesIsk: 0,
                  missionRewardIsk: 0,
                  lpEarned: 0,
                  lootIsk: 0,
                  runsCount: 0,
                  highestHitDealt: 0,
                  highestHitReceived: 0,
                  shipsKilled: 0,
                  totalJumps: 0
                };
                return { ...prev, [charId]: { ...cur, runsCount: Math.max(0, cur.runsCount + delta) } };
              });
            }}
            slotStats={Object.fromEntries(
              Object.entries(perPilotStats).map(([cid, st]) => {
                const net = st.bountiesIsk + st.missionRewardIsk + st.lootIsk;
                const hrs = Math.max(1 / 3600, elapsedSec / 3600);
                const rate = Math.round(net / hrs);
                return [
                  Number(cid),
                  {
                    net: formatIsk(net),
                    rate: `${formatIsk(rate)}/hr`,
                    hoursToPlex: rate > 0 && plexPrice > 0 ? `${((plexPrice * 500) / rate).toFixed(1)}h` : '-',
                    bounties: formatIsk(st.bountiesIsk),
                    missions: formatIsk(st.missionRewardIsk),
                    lp: `${st.lpEarned.toLocaleString()} LP`,
                    loot: formatIsk(st.lootIsk),
                    runs: String(st.runsCount),
                    maxHit: String(st.highestHitDealt),
                    maxTaken: String(st.highestHitReceived),
                    kills: String(st.shipsKilled),
                    jumps: String(st.totalJumps)
                  }
                ];
              })
            )}
          />
        </div>
      )}

      {trackerTab === 'solo' && (
        <>
      {/* Header Bar */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <p className="text-[11px] text-eve-muted">
          Note: Mission rewards and LP are not live and are calculated when the ESI catches up. The Rewards and LP will be added to the saved session when it comes in late (can take up to an hour to appear).
        </p>

        <div className="flex items-center gap-2">
          <span className="num-mono inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text">
            <Clock className="h-3.5 w-3.5 text-eve-accent" />
            {formatDuration(elapsedSec)}
          </span>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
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
          <div className="text-[10px] uppercase text-eve-muted">Mission Rewards</div>
          <div className="num-mono mt-0.5 text-base font-bold text-emerald-300">{formatIsk(missionRewardIsk)}</div>
        </div>
        <div className="photon-panel p-2.5">
          <div className="text-[10px] uppercase text-eve-muted">LP Earned</div>
          <div className="num-mono mt-0.5 text-base font-bold text-amber-300">{lpEarned.toLocaleString()} LP</div>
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
            <div className="flex flex-col gap-0.5">
              <button
                type="button"
                onClick={() => setRunsCount((r) => r + 1)}
                title="Add completed site / run"
                className="w-6 border border-eve-accent/60 bg-eve-accent-muted py-0.5 text-center text-[10px] font-bold text-eve-accent hover:bg-eve-accent/25"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => setRunsCount((r) => Math.max(0, r - 1))}
                title="Remove 1 site / run"
                className="w-6 border border-eve-danger/60 bg-eve-danger/15 py-0.5 text-center text-[10px] font-bold text-eve-danger hover:bg-eve-danger/25"
              >
                -
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* LP Rewards by Corporation (between KPI Strip and Loot Box / Income Progression) */}
      <div className="photon-panel flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
          LP by Corporation:
        </span>
        {lpBreakdown.length === 0 ? (
          <span className="text-[11px] text-eve-muted">No LP earned in this session yet</span>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {lpBreakdown.map((c) => (
              <span
                key={c.corporationId}
                className="inline-flex items-center gap-1.5 border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[11px]"
              >
                <span className="text-eve-text">{c.corporationName}</span>
                <strong className="num-mono text-amber-300">+{c.lp.toLocaleString()} LP</strong>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Main Grid (fixed compact height) */}
      <div className="grid grid-cols-1 gap-3 lg:h-[228px] lg:grid-cols-12">
        <div className="photon-panel flex flex-col justify-between gap-2 p-2.5 lg:col-span-4">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
            Session Details
          </div>
          {characters.length > 0 && (
            <select
              value={soloCharacterId ?? activeCharacterId ?? ''}
              disabled={running}
              onChange={(e) => setSoloCharacterId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Select pilot for solo session"
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text outline-none focus:border-eve-accent disabled:opacity-60"
            >
              {[...characters]
                .sort((a, b) =>
                  a.characterName.localeCompare(b.characterName, undefined, {
                    sensitivity: 'base'
                  })
                )
                .map((c) => (
                  <option key={c.characterId} value={c.characterId} className="bg-eve-bg text-eve-text">
                    {c.characterName}
                  </option>
                ))}
            </select>
          )}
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
            placeholder={activityType === 'Abyssals' ? 'Notes (ship, tier, weather)...' : 'Notes (ship, system)...'}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />

          <div className="flex items-center gap-2">
            <select
              value={activityType}
              disabled={running}
              onChange={(e) => setActivityType(e.target.value as FarmingActivityType)}
              className="min-w-0 flex-1 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs font-medium text-eve-text outline-none focus:border-eve-accent disabled:opacity-60"
            >
              {FARMING_ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            {!running ? (
              <button
                type="button"
                onClick={handleStart}
                className="inline-flex shrink-0 items-center gap-1.5 border border-emerald-500/60 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                <Play className="h-3.5 w-3.5" />
                Start Session
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopAndSave}
                className="inline-flex shrink-0 items-center gap-1.5 border border-eve-danger/60 bg-eve-danger/15 px-3 py-1.5 text-xs font-semibold text-eve-danger hover:bg-eve-danger/25"
              >
                <Square className="h-3.5 w-3.5" />
                Stop &amp; Save
              </button>
            )}
          </div>

          {activityType === 'Abyssals' && (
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
                  addHistoryPoint(esiBountyIsk + missionRewardIsk + lootIsk - nextFil);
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
                    setGlobalEveLogsFolder(chosen);
                    setGamelogsFolder(getGamelogsDir());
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
        <div className="photon-panel flex min-h-0 flex-col gap-1.5 p-2.5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
              Loot Box (Paste Cargo)
            </span>
            {lootAppraising && <span className="text-[10px] text-eve-muted">Appraising...</span>}
          </div>
          <textarea
            rows={3}
            value={lootPaste}
            onChange={(e) => void appraiseLoot(e.target.value)}
            placeholder="Paste cargo items here (Ctrl+C from EVE)..."
            className="min-h-0 w-full flex-1 resize-none border border-eve-border bg-eve-bg p-2 text-xs text-eve-text outline-none focus:border-eve-accent"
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
                commitLootToTotals(lootPreviewIsk, lootPreviewItems);
                setLootPaste('');
                setLootPreviewIsk(null);
                setLootPreviewItems([]);
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent disabled:opacity-40"
            >
              Add to Totals
            </button>
          </div>
        </div>

        {/* Income Progression Graph & Fun Facts */}
        <div className="photon-panel flex min-h-0 flex-col gap-1.5 p-2.5 lg:col-span-4">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
            <TrendingUp className="h-3.5 w-3.5" />
            Income Progression
          </div>
          <div className="min-h-[86px] w-full flex-1">
            <IncomeGraph history={history} />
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

      </>
      )}

      {trackerTab === 'saved' && (
        <>
      {/* Saved Sessions History */}
      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
          <span>Saved Sessions ({sessions.length})</span>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
              <tr className="border-b border-eve-border">
                <th className="px-3 py-1.5">Session Name</th>
                <th className="px-3 py-1.5">Mode</th>
                <th className="px-3 py-1.5">Activity</th>
                <th className="px-3 py-1.5">Date</th>
                <th className="px-3 py-1.5">Duration</th>
                <th className="px-3 py-1.5 text-right">Sites</th>
                <th className="px-3 py-1.5 text-right">Net ISK</th>
                <th className="px-3 py-1.5 text-right">ISK/H</th>
                <th className="w-16 px-3 py-1.5 text-right"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-eve-border/50">
              {sessions.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-3 py-8 text-center text-eve-muted">
                    No saved farming sessions yet.
                  </td>
                </tr>
              )}
              {sessions.map((s) => {
                const net = s.bountyIsk + (s.missionRewardIsk ?? 0) + s.lootIsk - s.filamentCostIsk;
                const hr = s.durationSec > 0 ? (net / s.durationSec) * 3600 : 0;
                return (
                  <tr
                    key={s.id}
                    onClick={() => setViewingSession(s)}
                    className="cursor-pointer hover:bg-eve-elevated/60"
                  >
                    <td className="px-3 py-1.5 font-medium text-eve-text">{s.name}</td>
                    <td className="px-3 py-1.5">
                      <span
                        className={`border px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          s.multiboxPilots && s.multiboxPilots.length > 0
                            ? 'border-purple-500/50 bg-purple-500/15 text-purple-300'
                            : 'border-sky-500/50 bg-sky-500/15 text-sky-300'
                        }`}
                      >
                        {s.multiboxPilots && s.multiboxPilots.length > 0 ? 'Multibox' : 'Solo'}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-[11px] text-eve-accent">{getSessionActivityLabel(s)}</td>
                    <td className="num-mono px-3 py-1.5 text-[11px] text-eve-muted">
                      {new Date(s.startedAt).toLocaleString()}
                    </td>
                    <td className="num-mono px-3 py-1.5 text-eve-muted">{formatDuration(s.durationSec)}</td>
                    <td className="num-mono px-3 py-1.5 text-right text-eve-text">{s.runsCount ?? 0}</td>
                    <td className="num-mono px-3 py-1.5 text-right text-eve-accent">{formatIsk(net)}</td>
                    <td className="num-mono px-3 py-1.5 text-right text-emerald-300">{formatIsk(hr)}/hr</td>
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

      </>
      )}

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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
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
                onClick={() => {
                  setNamePromptOpen(false);
                  setRunning(false);
                  setStartedAt(null);
                  setElapsedSec(0);
                  setSessionName('');
                  setSessionNote('');
                  setPerPilotStats({});
                }}
                className="border border-rose-500/50 bg-rose-500/15 px-3 py-1 text-xs font-semibold text-rose-300"
              >
                Don&apos;t Save
              </button>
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel max-h-[90vh] w-full max-w-xl space-y-3 overflow-y-auto p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-eve-accent">{viewingSession.name}</span>
                <span className="border border-eve-accent/50 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent">
                  {getSessionActivityLabel(viewingSession)}
                </span>
              </div>
              <span className="num-mono text-[11px] text-eve-muted">
                {new Date(viewingSession.startedAt).toLocaleString()}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-text">{formatDuration(viewingSession.durationSec)}</div>
                <div className="text-[10px] text-eve-muted">Duration</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-text">{viewingSession.runsCount ?? 0}</div>
                <div className="text-[10px] text-eve-muted">Sites</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-eve-accent">
                  {formatIsk(viewingSession.bountyIsk + (viewingSession.missionRewardIsk ?? 0) + viewingSession.lootIsk - viewingSession.filamentCostIsk)}
                </div>
                <div className="text-[10px] text-eve-muted">Net ISK</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">
                  {formatIsk(
                    viewingSession.durationSec > 0
                      ? ((viewingSession.bountyIsk + (viewingSession.missionRewardIsk ?? 0) + viewingSession.lootIsk - viewingSession.filamentCostIsk) /
                          viewingSession.durationSec) *
                          3600
                      : 0
                  )}
                  /hr
                </div>
                <div className="text-[10px] text-eve-muted">ISK / Hour</div>
              </div>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center text-xs">
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">{formatIsk(viewingSession.bountyIsk)}</div>
                <div className="text-[10px] text-eve-muted">Bounties ISK</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-emerald-300">{formatIsk(viewingSession.missionRewardIsk ?? 0)}</div>
                <div className="text-[10px] text-eve-muted">Mission Rewards</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-amber-300">{(viewingSession.lpEarned ?? 0).toLocaleString()} LP</div>
                <div className="text-[10px] text-eve-muted">LP Earned</div>
              </div>
              <div className="border border-eve-border bg-eve-bg p-2">
                <div className="num-mono font-bold text-sky-300">{formatIsk(viewingSession.lootIsk)}</div>
                <div className="text-[10px] text-eve-muted">Loot ISK</div>
              </div>
            </div>
            {viewingSession.multiboxPilots && viewingSession.multiboxPilots.length > 0 && (
              <div className="border border-purple-500/40 bg-purple-500/5 p-2.5 text-xs">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-purple-300">
                  Multibox Per-Pilot Breakdown ({viewingSession.multiboxPilots.length} Pilots)
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {viewingSession.multiboxPilots.map((p) => (
                    <div key={p.characterId} className="border border-eve-border bg-eve-bg p-2 text-[11px]">
                      <div className="font-semibold text-eve-text">{p.characterName}</div>
                      <div className="mt-1.5 grid grid-cols-3 gap-1.5 text-[10px]">
                        <div><div className="text-[9px] text-eve-muted">Net ISK</div><div className="whitespace-nowrap font-mono font-bold text-eve-accent">{formatIsk(p.netIsk)}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Bounties</div><div className="whitespace-nowrap font-mono font-bold text-emerald-300">{formatIsk(p.bountiesIsk)}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Loot Box</div><div className="whitespace-nowrap font-mono font-bold text-sky-300">{formatIsk(p.lootIsk)}</div></div>
                        <div><div className="text-[9px] text-eve-muted">LP</div><div className="whitespace-nowrap font-mono font-bold text-amber-300">{p.lpEarned.toLocaleString()}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Runs</div><div className="whitespace-nowrap font-mono font-bold text-eve-text">{p.runsCount}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Kills</div><div className="whitespace-nowrap font-mono font-bold text-eve-accent">{p.shipsKilled}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Max Hit</div><div className="whitespace-nowrap font-mono font-bold text-emerald-300">{p.highestHitDealt}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Max Taken</div><div className="whitespace-nowrap font-mono font-bold text-rose-300">{p.highestHitReceived}</div></div>
                        <div><div className="text-[9px] text-eve-muted">Jumps</div><div className="whitespace-nowrap font-mono font-bold text-eve-text">{p.totalJumps}</div></div>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-2 border border-eve-accent/40 bg-eve-bg p-2 text-[11px]">
                  <div className="font-semibold text-eve-accent">Grand Total</div>
                  <div className="mt-1 grid grid-cols-3 gap-1 text-[10px] text-eve-muted">
                    <span>Net ISK: <strong className="text-eve-accent">{formatIsk(viewingSession.multiboxPilots.reduce((s, p) => s + p.netIsk, 0))}</strong></span>
                    <span>Bounties: <strong className="text-emerald-300">{formatIsk(viewingSession.multiboxPilots.reduce((s, p) => s + p.bountiesIsk, 0))}</strong></span>
                    <span>Loot Box: <strong className="text-sky-300">{formatIsk(viewingSession.multiboxPilots.reduce((s, p) => s + p.lootIsk, 0))}</strong></span>
                    <span>LP: <strong className="text-amber-300">{viewingSession.multiboxPilots.reduce((s, p) => s + p.lpEarned, 0).toLocaleString()}</strong></span>
                    <span>Runs: <strong className="text-eve-text">{viewingSession.multiboxPilots.reduce((s, p) => s + p.runsCount, 0)}</strong></span>
                    <span>Kills: <strong className="text-eve-accent">{viewingSession.multiboxPilots.reduce((s, p) => s + p.shipsKilled, 0)}</strong></span>
                  </div>
                </div>
              </div>
            )}

            {viewingSession.lpBreakdown && viewingSession.lpBreakdown.length > 0 && (
              <div className="border border-eve-border bg-eve-bg p-2 text-xs">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                  LP Rewards by Corporation
                </div>
                <div className="space-y-1">
                  {viewingSession.lpBreakdown.map((c, idx) => (
                    <div key={`${c.corporationId}-${idx}`} className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-eve-text">
                        {idx + 1}. {c.corporationName}
                      </span>
                      <span className="num-mono shrink-0 text-amber-300">+{c.lp.toLocaleString()} LP</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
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
            {!(viewingSession.multiboxPilots && viewingSession.multiboxPilots.length > 0) &&
              viewingSession.history &&
              viewingSession.history.length >= 2 && (
                <div className="h-32 w-full">
                  <IncomeGraph history={viewingSession.history} />
                </div>
              )}
            <div className="border border-eve-border bg-eve-bg p-2 text-xs text-eve-muted">
              Note: <span className="text-eve-text">{viewingSession.note || '-'}</span>
            </div>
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
