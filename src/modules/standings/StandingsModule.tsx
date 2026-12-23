import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import npcHierarchy from './npc_hierarchy.json';
import {
  Bookmark,
  Building2,
  Globe,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  User,
  Users,
  X
} from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type { StandingEntryDto, StandingsOverviewDto } from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { EveIcon } from '@/core/components/EveIcon';
import { LoadingOverlay } from '@/core/components/LoadingOverlay';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { sortCharactersByName, useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { ModalShell } from '@/core/components/ModalShell';

type ScopeTab = 'character' | 'corporation' | 'alliance' | 'npc' | 'manual';
type StandingTier = 'all' | 'excellent' | 'good' | 'neutral' | 'bad' | 'terrible';

const EVE_STANDING_BUTTONS: Array<{
  tier: Exclude<StandingTier, 'all'>;
  value: number;
  label: string;
  baseCls: string;
  activeCls: string;
}> = [
  {
    tier: 'terrible',
    value: -10,
    label: '-10',
    baseCls: 'border-rose-500/40 bg-rose-950/35 text-rose-300/80 hover:border-rose-400',
    activeCls: 'border-rose-400 bg-rose-600/30 text-rose-100 ring-1 ring-rose-400'
  },
  {
    tier: 'bad',
    value: -5,
    label: '-5',
    baseCls: 'border-orange-500/40 bg-orange-950/35 text-orange-300/80 hover:border-orange-400',
    activeCls: 'border-orange-400 bg-orange-600/30 text-orange-100 ring-1 ring-orange-400'
  },
  {
    tier: 'neutral',
    value: 0,
    label: '0',
    baseCls: 'border-slate-500/40 bg-slate-800/50 text-slate-300/80 hover:border-slate-400',
    activeCls: 'border-slate-300 bg-slate-600/40 text-white ring-1 ring-slate-300'
  },
  {
    tier: 'good',
    value: 5,
    label: '+5',
    baseCls: 'border-sky-500/40 bg-sky-950/35 text-sky-300/80 hover:border-sky-400',
    activeCls: 'border-sky-400 bg-sky-600/30 text-sky-100 ring-1 ring-sky-400'
  },
  {
    tier: 'excellent',
    value: 10,
    label: '+10',
    baseCls: 'border-blue-500/40 bg-blue-950/45 text-blue-300/80 hover:border-blue-400',
    activeCls: 'border-blue-400 bg-blue-600/35 text-blue-100 ring-1 ring-blue-400'
  }
];

function getStandingBadge(standing: number): { label: string; cls: string } {
  if (standing >= 5) {
    return {
      label: `+${standing.toFixed(1)}`,
      cls: 'border-sky-500/60 bg-sky-500/20 text-sky-300'
    };
  }
  if (standing > 0) {
    return {
      label: `+${standing.toFixed(1)}`,
      cls: 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300'
    };
  }
  if (standing === 0) {
    return {
      label: '0.0',
      cls: 'border-eve-border bg-eve-bg text-eve-muted'
    };
  }
  if (standing > -5) {
    return {
      label: standing.toFixed(1),
      cls: 'border-amber-500/60 bg-amber-500/20 text-amber-300'
    };
  }
  return {
    label: standing.toFixed(1),
    cls: 'border-rose-500/60 bg-rose-500/20 text-rose-300'
  };
}

function getOwnerBadge(kind: StandingEntryDto['ownerKind']): { label: string; cls: string } {
  if (kind === 'character') {
    return { label: 'Pilot', cls: 'border-yellow-500/50 bg-yellow-500/15 text-yellow-200' };
  }
  if (kind === 'corporation') {
    return { label: 'Corp', cls: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200' };
  }
  if (kind === 'alliance') {
    return { label: 'Alliance', cls: 'border-sky-500/50 bg-sky-500/15 text-sky-200' };
  }
  return { label: 'In-App', cls: 'border-purple-500/50 bg-purple-500/15 text-purple-200' };
}

const EVE_FACTION_NAMES: Record<number, string> = {
  500001: 'Caldari State',
  500002: 'Minmatar Republic',
  500003: 'Amarr Empire',
  500004: 'Gallente Federation',
  500005: 'Jove Empire',
  500006: 'CONCORD Assembly',
  500007: 'Ammatar Mandate',
  500008: 'Khanid Kingdom',
  500009: 'The Syndicate',
  500010: 'Guristas Pirates',
  500011: 'Angel Cartel',
  500012: 'Blood Raider Covenant',
  500014: 'ORE',
  500015: 'Thukker Tribe',
  500016: 'Servant Sisters of EVE',
  500017: 'The Society of Conscious Thought',
  500018: "Mordu's Legion Command",
  500019: "Sansha's Nation",
  500020: 'Serpentis',
  500024: 'Drifters',
  500025: 'Rogue Drones',
  500026: 'Triglavian Collective'
};

interface NpcMetaCache {
  names: Record<string, string>;
  corpFaction: Record<string, number>;
  agentCorp: Record<string, number>;
  failedCorpIds?: number[];
  failedAgentIds?: number[];
}

function inferFactionIdFromCorpName(name: string): number | undefined {
  const n = name.toLowerCase();
  // Caldari State (500001)
  if (/caldari|state protectorate|cbd|hyasyoda|deep core|poksu|kaalakiota|nugoeihuvi|ishukone|zero-g|expert distribution|home guard|wiyrkomi|school of applied|science and trade|sukuuvestaa|lai dai|spacetech|corporate police|state war academy|house of records/.test(n)) return 500001;
  // Minmatar Republic (500002)
  if (/minmatar|tribal liberation|krusual|brutor|sebiestor|vherokior|republic|boundless creation|core complex|freedom extension|native freshfood|pator tech|urban management/.test(n)) return 500002;
  // Amarr Empire (500003)
  if (/amarr|24th imperial|ministry of|imperial|carthum|viziam|emperor family|royal amarr|hedion|kador|kor-azor|sarum|tash-murkon|araz|civic court|court chamberlain|theology council|inhabitants|heir/.test(n)) return 500003;
  // Gallente Federation (500004)
  if (/gallente|inner zone|astral mining|federal defense|roden|impetus|luminaire|federal |federation|astron|aliastra|duvolle|chemal|creodron|eifyr|garoun|genolution|material acquisition|pend insurance|poteque|transstellar|university of caille|center for advanced/.test(n)) return 500004;
  // CONCORD (500006)
  if (/concord|ded|directive enforcement|inner circle|secure commerce/.test(n)) return 500006;
  // Ammatar Mandate (500007)
  if (/ammatar|nefantar/.test(n)) return 500007;
  // Khanid Kingdom (500008)
  if (/khanid|royal khanid/.test(n)) return 500008;
  // Syndicate (500009)
  if (/syndicate|intaki/.test(n)) return 500009;
  // Guristas (500010)
  if (/guristas/.test(n)) return 500010;
  // Angel Cartel (500011)
  if (/angel|archangels|dominations|guardian angels|salvation angels/.test(n)) return 500011;
  // Blood Raiders (500012)
  if (/blood|amarrisk|crimson harvest/.test(n)) return 500012;
  // ORE (500014)
  if (/outer ring|ore /.test(n)) return 500014;
  // Thukker Tribe (500015)
  if (/thukker|trust partners/.test(n)) return 500015;
  // Sisters of EVE (500016)
  if (/sisters of eve|food relief|sanctuary/.test(n)) return 500016;
  // Society of Conscious Thought (500017)
  if (/conscious thought|genolution/.test(n)) return 500017;
  // Mordu's Legion (500018)
  if (/mordu/.test(n)) return 500018;
  // Sansha's Nation (500019)
  if (/sansha|true creations|true power/.test(n)) return 500019;
  // Serpentis (500020)
  if (/serpentis/.test(n)) return 500020;
  return undefined;
}

function loadNpcMetaCache(): NpcMetaCache {
  try {
    const raw = localStorage.getItem('eveLens:npcStandingsMeta');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<NpcMetaCache>;
      return {
        names: parsed.names ?? {},
        corpFaction: parsed.corpFaction ?? {},
        agentCorp: parsed.agentCorp ?? {},
        failedCorpIds: parsed.failedCorpIds ?? [],
        failedAgentIds: parsed.failedAgentIds ?? []
      };
    }
  } catch {
    // ignore
  }
  return { names: {}, corpFaction: {}, agentCorp: {}, failedCorpIds: [], failedAgentIds: [] };
}

function saveNpcMetaCache(cache: NpcMetaCache) {
  try {
    localStorage.setItem('eveLens:npcStandingsMeta', JSON.stringify(cache));
  } catch {
    // ignore
  }
}

export function StandingsModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [overview, setOverview] = useState<StandingsOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingDeleteEntry, setPendingDeleteEntry] = useState<StandingEntryDto | null>(null);

  const [scopeTab, setScopeTab] = useState<ScopeTab>(() => {
    try {
      const saved = localStorage.getItem('eveLens:standingsScopeTab');
      if (saved === 'character' || saved === 'corporation' || saved === 'alliance' || saved === 'npc' || saved === 'manual') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'character';
  });
  const [syncedOwnerId, setSyncedOwnerId] = useSyncedPilot({ defaultToAll: true });
  const selectedOwnerId: number | 'all' = syncedOwnerId === null ? 'all' : syncedOwnerId;
  const setSelectedOwnerId = (next: number | 'all') => {
    setSyncedOwnerId(next === 'all' ? null : next);
  };
  const [tierFilter, setTierFilter] = useState<StandingTier>('all');
  const [sortBy, setSortBy] = useState<'targetName' | 'standing' | 'ownerName' | 'source'>('standing');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const handleSort = (field: 'targetName' | 'standing' | 'ownerName' | 'source') => {
    if (sortBy === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortDir(field === 'standing' ? 'desc' : 'asc');
    }
  };
  const [npcTypeFilter, setNpcTypeFilter] = useState<'all' | 'faction' | 'npc_corp' | 'agent'>(() => {
    try {
      const saved = localStorage.getItem('eveLens:standingsNpcType');
      if (saved === 'all' || saved === 'faction' || saved === 'npc_corp' || saved === 'agent') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'all';
  });

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:standingsScopeTab', scopeTab);
    } catch {
      // ignore
    }
  }, [scopeTab]);

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:standingsNpcType', npcTypeFilter);
    } catch {
      // ignore
    }
  }, [npcTypeFilter]);
  const [search, setSearch] = useState('');

  // Add / Write Standing modal
  const [addOpen, setAddOpen] = useState(false);
  const [targetName, setTargetName] = useState('');
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null);
  const [standingVal, setStandingVal] = useState('-10');
  const [writeToGame, setWriteToGame] = useState(false);
  const [writeCharId, setWriteCharId] = useState<number>(
    activeCharacterId ?? sortCharactersByName(characters)[0]?.characterId ?? 0
  );
  const [sourceLabel, setSourceLabel] = useState('Personal');
  const [notesInput, setNotesInput] = useState('');
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Edit Note / Standing modal
  const [editingEntry, setEditingEntry] = useState<StandingEntryDto | null>(null);
  const [editNoteText, setEditNoteText] = useState('');
  const [editStandingVal, setEditStandingVal] = useState<number>(0);
  const [editTargetName, setEditTargetName] = useState('');

  // Fuzzy entity search for Set Standing & Edit modals
  const [searchCandidates, setSearchCandidates] = useState<Array<{ id: number; name: string; kind: string }>>([]);
  const [searchOpenFor, setSearchOpenFor] = useState<'add' | 'edit' | null>(null);

  const runEntityFuzzySearch = useCallback(async (query: string, target: 'add' | 'edit') => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchCandidates([]);
      setSearchOpenFor(null);
      return;
    }
    try {
      const [chars, corps, allies] = await Promise.all([
        window.eveLens.killboard.resolveEntityNames('character', q).catch(() => []),
        window.eveLens.killboard.resolveEntityNames('corporation', q).catch(() => []),
        window.eveLens.killboard.resolveEntityNames('alliance', q).catch(() => [])
      ]);
      const merged: Array<{ id: number; name: string; kind: string }> = [
        ...chars.slice(0, 4).map((x) => ({ ...x, kind: 'Pilot' })),
        ...corps.slice(0, 4).map((x) => ({ ...x, kind: 'Corp' })),
        ...allies.slice(0, 4).map((x) => ({ ...x, kind: 'Alliance' }))
      ];
      setSearchCandidates(merged);
      setSearchOpenFor(merged.length > 0 ? target : null);
    } catch {
      setSearchCandidates([]);
      setSearchOpenFor(null);
    }
  }, []);

  // NPC standings state
  const [npcEntries, setNpcEntries] = useState<StandingEntryDto[]>([]);
  const [npcLoading, setNpcLoading] = useState(false);
  const npcCacheRef = useRef<Map<string, StandingEntryDto[]>>(new Map());

  useEffect(() => {
    if (!writeCharId || !characters.some((c) => c.characterId === writeCharId)) {
      const fallback = activeCharacterId ?? sortCharactersByName(characters)[0]?.characterId ?? 0;
      if (fallback) setWriteCharId(fallback);
    }
  }, [activeCharacterId, characters, writeCharId]);

  const loadStandings = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const res = await window.eveLens.standings.getOverview(forceRefresh);
      setOverview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load standings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStandings(false);
  }, [loadStandings]);

  const loadNpcStandings = useCallback(async (forceRefresh = false) => {
    const scopeTargets =
      selectedOwnerId === 'all'
        ? characters
        : characters.filter((c) => c.characterId === selectedOwnerId);
    const targets = scopeTargets.filter((c) => c.scopes.includes('esi-characters.read_standings.v1'));
    if (targets.length === 0) {
      setNpcEntries([]);
      return;
    }
    const cacheKey = String(selectedOwnerId);
    if (!forceRefresh) {
      const cachedEntries = npcCacheRef.current.get(cacheKey);
      if (cachedEntries) {
        setNpcEntries(cachedEntries);
        return;
      }
    }
    setNpcLoading(true);
    try {
      const corpMap = new Map<number, string>();
      const npcCorps = await window.eveLens.market.listNpcCorporations().catch(() => []);
      for (const c of npcCorps) corpMap.set(c.id, c.name);

      const rawRows: Array<{
        charId: number;
        charName: string;
        fromId: number;
        fromType: 'agent' | 'npc_corp' | 'faction';
        standing: number;
      }> = [];
      const unresolvedIds = new Set<number>();

      for (let i = 0; i < targets.length; i += 2) {
        await Promise.all(
          targets.slice(i, i + 2).map(async (c) => {
            try {
              const rows = await window.eveLens.esi.request<
                Array<{ from_id: number; from_type: 'agent' | 'npc_corp' | 'faction'; standing: number }>
              >(`/characters/${c.characterId}/standings/`, { characterId: c.characterId });
              if (Array.isArray(rows)) {
                for (const r of rows) {
                  rawRows.push({
                    charId: c.characterId,
                    charName: c.characterName,
                    fromId: r.from_id,
                    fromType: r.from_type,
                    standing: r.standing
                  });
                  if (!corpMap.has(r.from_id)) unresolvedIds.add(r.from_id);
                }
              }
            } catch {
              // ignore missing scope or transient error
            }
          })
        );
      }

      const cache = loadNpcMetaCache();
      for (const [k, v] of Object.entries(EVE_FACTION_NAMES)) corpMap.set(Number(k), v);
      for (const [k, v] of Object.entries(npcHierarchy.factions)) corpMap.set(Number(k), v);
      for (const [k, v] of Object.entries(npcHierarchy.corpNames)) corpMap.set(Number(k), v);
      for (const [k, v] of Object.entries(cache.names)) corpMap.set(Number(k), v);

      const corpFactionMap = new Map<number, number>(
        Object.entries(cache.corpFaction).map(([k, v]) => [Number(k), v])
      );
      for (const [k, v] of Object.entries(npcHierarchy.corpToFaction)) {
        corpFactionMap.set(Number(k), v);
      }
      const agentCorpMap = new Map<number, number>(
        Object.entries(cache.agentCorp).map(([k, v]) => [Number(k), v])
      );
      const failedCorpIds = new Set<number>(cache.failedCorpIds ?? []);
      const failedAgentIds = new Set<number>(cache.failedAgentIds ?? []);

      const corpIds = Array.from(
        new Set(
          rawRows
            .filter((r) => r.fromType === 'npc_corp' && !corpFactionMap.has(r.fromId) && !failedCorpIds.has(r.fromId))
            .map((r) => r.fromId)
        )
      );
      const agentIds = Array.from(
        new Set(
          rawRows
            .filter((r) => r.fromType === 'agent' && !agentCorpMap.has(r.fromId) && !failedAgentIds.has(r.fromId))
            .map((r) => r.fromId)
        )
      );
      for (const cid of agentCorpMap.values()) {
        if (!corpFactionMap.has(cid) && !failedCorpIds.has(cid) && !corpIds.includes(cid)) {
          corpIds.push(cid);
        }
      }

      const seenCorpFetches = new Set<number>();
      for (let i = 0; i < corpIds.length; i += 3) {
        await Promise.all(
          corpIds.slice(i, i + 3).map(async (cid) => {
            if (seenCorpFetches.has(cid)) return;
            seenCorpFetches.add(cid);
            try {
              const info = await window.eveLens.esi.request<{ faction_id?: number }>(`/corporations/${cid}/`);
              if (info?.faction_id) {
                corpFactionMap.set(cid, info.faction_id);
                cache.corpFaction[String(cid)] = info.faction_id;
                if (!corpMap.has(info.faction_id)) unresolvedIds.add(info.faction_id);
              }
            } catch {
              failedCorpIds.add(cid);
            }
          })
        );
      }

      for (let i = 0; i < agentIds.length; i += 3) {
        await Promise.all(
          agentIds.slice(i, i + 3).map(async (aid) => {
            try {
              const info = await window.eveLens.esi.request<{ corporation_id?: number }>(`/characters/${aid}/`);
              if (info?.corporation_id) {
                agentCorpMap.set(aid, info.corporation_id);
                cache.agentCorp[String(aid)] = info.corporation_id;
                if (!corpMap.has(info.corporation_id)) unresolvedIds.add(info.corporation_id);
                if (
                  !corpFactionMap.has(info.corporation_id) &&
                  !failedCorpIds.has(info.corporation_id) &&
                  !seenCorpFetches.has(info.corporation_id)
                ) {
                  seenCorpFetches.add(info.corporation_id);
                  try {
                    const corpInfo = await window.eveLens.esi.request<{ faction_id?: number }>(
                      `/corporations/${info.corporation_id}/`
                    );
                    if (corpInfo?.faction_id) {
                      corpFactionMap.set(info.corporation_id, corpInfo.faction_id);
                      cache.corpFaction[String(info.corporation_id)] = corpInfo.faction_id;
                      if (!corpMap.has(corpInfo.faction_id)) unresolvedIds.add(corpInfo.faction_id);
                    }
                  } catch {
                    failedCorpIds.add(info.corporation_id);
                  }
                }
              }
            } catch {
              failedAgentIds.add(aid);
            }
          })
        );
      }

      const toResolve = Array.from(unresolvedIds).filter((id) => id > 0 && !corpMap.has(id));
      for (let i = 0; i < toResolve.length; i += 250) {
        const chunk = toResolve.slice(i, i + 250);
        try {
          const resolved = await window.eveLens.esi.request<Array<{ id: number; name: string }>>(
            '/universe/names/',
            { method: 'POST', body: chunk }
          );
          if (Array.isArray(resolved)) {
            for (const item of resolved) {
              corpMap.set(item.id, item.name);
              cache.names[String(item.id)] = item.name;
            }
          }
        } catch {
          // ignore
        }
      }

      cache.failedCorpIds = Array.from(failedCorpIds);
      cache.failedAgentIds = Array.from(failedAgentIds);
      saveNpcMetaCache(cache);

      const entries: StandingEntryDto[] = rawRows.map((r) => {
        const agentCorpId = r.fromType === 'agent' ? agentCorpMap.get(r.fromId) : undefined;
        const agentCorpName = agentCorpId ? corpMap.get(agentCorpId) : undefined;
        const targetCorpName = r.fromType === 'npc_corp' ? corpMap.get(r.fromId) : agentCorpName;
        const factionId =
          (r.fromType === 'npc_corp'
            ? corpFactionMap.get(r.fromId)
            : agentCorpId
              ? corpFactionMap.get(agentCorpId)
              : undefined) ?? (targetCorpName ? inferFactionIdFromCorpName(targetCorpName) : undefined);
        const factionName = factionId ? (EVE_FACTION_NAMES[factionId] ?? corpMap.get(factionId)) : undefined;
        const labels = [r.fromType === 'npc_corp' ? 'NPC Corp' : r.fromType === 'faction' ? 'Faction' : 'Agent'];
        if (agentCorpName) labels.push(agentCorpName);
        if (factionName) labels.push(factionName);
        return {
          id: `npc-${r.charId}-${r.fromId}`,
          source: 'esi',
          ownerKind: 'character',
          ownerId: r.charId,
          ownerName: r.charName,
          targetId: r.fromId,
          targetName: corpMap.get(r.fromId) ?? `${r.fromType} #${r.fromId}`,
          targetType: r.fromType === 'npc_corp' ? 'corporation' : r.fromType === 'faction' ? 'faction' : 'character',
          standing: r.standing,
          labels,
          notes: '',
          updatedAt: Date.now()
        };
      });
      npcCacheRef.current.set(cacheKey, entries);
      setNpcEntries(entries);
    } finally {
      setNpcLoading(false);
    }
  }, [selectedOwnerId, characters]);

  useEffect(() => {
    if (scopeTab === 'npc') {
      void loadNpcStandings();
    }
  }, [scopeTab, loadNpcStandings]);

  const scopeBaseEntries = useMemo(() => {
    const baseList = scopeTab === 'npc' ? npcEntries : (overview?.entries ?? []);
    return baseList.filter((e) => {
      if (scopeTab !== 'npc' && e.ownerKind !== scopeTab) return false;
      if (scopeTab === 'npc' && npcTypeFilter !== 'all') {
        if (npcTypeFilter === 'agent') {
          if (!e.labels.includes('Agent')) return false;
        } else {
          const expected = npcTypeFilter === 'faction' ? 'faction' : 'corporation';
          if (e.targetType !== expected) return false;
        }
      }
      if (selectedOwnerId !== 'all' && e.ownerId !== selectedOwnerId) return false;
      return true;
    });
  }, [overview, npcEntries, scopeTab, selectedOwnerId, npcTypeFilter]);

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopeBaseEntries.filter((e) => {
      if (tierFilter === 'excellent' && e.standing < 5) return false;
      if (tierFilter === 'good' && (e.standing <= 0 || e.standing >= 5)) return false;
      if (tierFilter === 'neutral' && e.standing !== 0) return false;
      if (tierFilter === 'bad' && (e.standing >= 0 || e.standing <= -5)) return false;
      if (tierFilter === 'terrible' && e.standing > -5) return false;

      if (q) {
        return (
          e.targetName.toLowerCase().includes(q) ||
          e.ownerName.toLowerCase().includes(q) ||
          e.notes.toLowerCase().includes(q) ||
          e.labels.some((l) => l.toLowerCase().includes(q))
        );
      }
      return true;
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortBy === 'targetName') return a.targetName.localeCompare(b.targetName) * dir;
      if (sortBy === 'ownerName') return a.ownerName.localeCompare(b.ownerName) * dir;
      if (sortBy === 'source') return a.source.localeCompare(b.source) * dir;
      return (a.standing - b.standing) * dir;
    });
  }, [scopeBaseEntries, tierFilter, search, sortBy, sortDir]);

  const handleSaveStanding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetName.trim()) return;
    setSaving(true);
    setError(null);
    const effectiveWriteCharId = writeCharId || sortCharactersByName(characters)[0]?.characterId || null;
    try {
      const res = await window.eveLens.standings.writeStanding({
        writeToGame,
        characterId: writeToGame ? effectiveWriteCharId : null,
        targetName: targetName.trim(),
        targetId: writeToGame ? selectedTargetId : null,
        standing: Number(standingVal),
        sourceLabel: sourceLabel.trim() || 'In-App',
        notes: notesInput.trim()
      });
      setOverview(res);
      setScopeTab(writeToGame ? 'character' : 'manual');
      setAddOpen(false);
      setTargetName('');
      setSelectedTargetId(null);
      setNotesInput('');
      setStatusMsg(writeToGame ? 'Standing saved and pushed to EVE Online.' : 'In-App standing saved.');
      window.setTimeout(() => setStatusMsg(null), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save standing');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteEntry = async (entry: StandingEntryDto) => {
    try {
      if (entry.source === 'manual' && entry.manualId !== undefined) {
        await window.eveLens.intel.deleteManualStanding(entry.manualId);
        await loadStandings(false);
      } else if (
        entry.source === 'esi' &&
        entry.ownerKind === 'character' &&
        entry.ownerId &&
        entry.targetId
      ) {
        const res = await window.eveLens.standings.deleteGameContact(entry.ownerId, entry.targetId);
        setOverview(res);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete standing');
    }
  };

  const handleSaveNote = async () => {
    if (!editingEntry) return;
    try {
      if (editingEntry.source === 'manual') {
        const nextName = editTargetName.trim() || editingEntry.targetName;
        if (nextName !== editingEntry.targetName && editingEntry.manualId !== undefined) {
          await window.eveLens.intel.deleteManualStanding(editingEntry.manualId);
        }
        const res = await window.eveLens.standings.writeStanding({
          writeToGame: false,
          characterId: null,
          targetName: nextName,
          standing: editStandingVal,
          sourceLabel: editingEntry.ownerName,
          notes: editNoteText.trim()
        });
        setOverview(res);
      } else if (editingEntry.targetId) {
        await window.eveLens.standings.saveNote(editingEntry.targetId, editNoteText.trim());
        await loadStandings(false);
      }
      setEditingEntry(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save');
    }
  };

  return (
    <div className="relative flex h-full flex-col gap-3 overflow-hidden p-4">
      {(loading || npcLoading) && (
        <LoadingOverlay label={npcLoading ? 'Loading NPC standings from ESI...' : 'Loading standings from ESI...'} />
      )}
      {/* Header */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Shield className="h-4 w-4 text-eve-accent" />
            Standings
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'character', label: 'Players', icon: User },
                { id: 'corporation', label: 'Corporations', icon: Building2 },
                { id: 'alliance', label: 'Alliances', icon: Globe },
                { id: 'npc', label: 'NPC', icon: Landmark },
                { id: 'manual', label: 'In-App', icon: Bookmark }
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setScopeTab(t.id);
                    setSelectedOwnerId('all');
                  }}
                  className={`inline-flex items-center gap-1 border px-2.5 py-1 text-xs font-semibold ${
                    scopeTab === t.id
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => {
              setWriteCharId(activeCharacterId ?? sortCharactersByName(characters)[0]?.characterId ?? 0);
              setSelectedTargetId(null);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs font-medium text-eve-text hover:border-eve-accent hover:text-eve-accent"
          >
            <Plus className="h-3.5 w-3.5" />
            Set Standing
          </button>
          {(scopeTab === 'character' || scopeTab === 'npc') && (
            <PilotSelector
              characters={characters}
              value={selectedOwnerId === 'all' ? null : selectedOwnerId}
              onChange={(id) => setSelectedOwnerId(id === null ? 'all' : id)}
              label="Pilot"
              allLabel="All Characters"
            />
          )}
          <button
            type="button"
            disabled={loading || npcLoading}
            onClick={() => {
              if (scopeTab === 'npc') {
                npcCacheRef.current.clear();
                void loadNpcStandings(true);
              } else {
                void loadStandings(true);
              }
            }}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || npcLoading ? 'animate-spin' : ''}`} />
            Sync Standings
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger/60 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-2 text-xs text-eve-accent">
          {statusMsg}
        </div>
      )}

      {/* Filter Bar */}
      <div className="photon-panel flex flex-wrap items-center gap-2 px-4 py-2 text-xs">
        {scopeTab === 'corporation' && (overview?.corporations.length ?? 0) > 0 && (
          <select
            value={selectedOwnerId === 'all' ? 'all' : String(selectedOwnerId)}
            onChange={(e) =>
              setSelectedOwnerId(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="all" className="bg-eve-bg text-eve-text">
              All Corporations
            </option>
            {[...(overview?.corporations ?? [])]
              .sort((a, b) =>
                a.corporationName.localeCompare(b.corporationName, undefined, {
                  sensitivity: 'base'
                })
              )
              .map((c) => (
                <option key={c.corporationId} value={c.corporationId} className="bg-eve-bg text-eve-text">
                  {c.corporationName}
                </option>
              ))}
          </select>
        )}

        {scopeTab === 'alliance' && (overview?.alliances.length ?? 0) > 0 && (
          <select
            value={selectedOwnerId === 'all' ? 'all' : String(selectedOwnerId)}
            onChange={(e) =>
              setSelectedOwnerId(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="all" className="bg-eve-bg text-eve-text">
              All Alliances
            </option>
            {[...(overview?.alliances ?? [])]
              .sort((a, b) =>
                a.allianceName.localeCompare(b.allianceName, undefined, {
                  sensitivity: 'base'
                })
              )
              .map((a) => (
                <option key={a.allianceId} value={a.allianceId} className="bg-eve-bg text-eve-text">
                  {a.allianceName}
                </option>
              ))}
          </select>
        )}

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={() => setTierFilter('all')}
            className={`border px-2 py-1 text-[11px] font-semibold ${
              tierFilter === 'all'
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            All ({scopeBaseEntries.length})
          </button>
          {EVE_STANDING_BUTTONS.map((b) => (
            <button
              key={b.tier}
              type="button"
              onClick={() => setTierFilter(b.tier)}
              className={`border px-2 py-1 text-[11px] font-bold ${
                tierFilter === b.tier ? b.activeCls : b.baseCls
              }`}
            >
              {b.label}
            </button>
          ))}
          {scopeTab === 'npc' && npcLoading && (
            <span className="ml-1 text-[10px] text-eve-muted">Loading NPC...</span>
          )}
        </div>

        {scopeTab === 'npc' && (
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'faction', label: 'Factions' },
                { id: 'npc_corp', label: 'Corporations' },
                { id: 'agent', label: 'Agents' }
              ] as const
            ).map((nt) => (
              <button
                key={nt.id}
                type="button"
                onClick={() => setNpcTypeFilter(nt.id)}
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  npcTypeFilter === nt.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {nt.label}
              </button>
            ))}
          </div>
        )}

        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1.5 h-3.5 w-3.5 text-eve-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search entity, setter name, label, or note..."
            className="w-full border border-eve-border bg-eve-bg py-1 pl-8 pr-2 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
        </div>
      </div>

      {/* Standings Table */}
      <div className="photon-panel min-h-0 flex-1 overflow-y-auto">
        {filteredEntries.length === 0 ? (
          <div className="p-8 text-center text-xs text-eve-muted">
            {loading ? 'Loading standings from ESI...' : 'No standings match the current filter.'}
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 bg-eve-panel text-[10px] uppercase text-eve-muted">
              <tr className="border-b border-eve-border">
                <SortableHeader label="Target" field="targetName" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                <SortableHeader label="Standing" field="standing" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                <SortableHeader label="Set By" field="ownerName" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                <SortableHeader label="Game Labels & Notes" field="source" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                <th className="px-3 py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-eve-border/40">
              {filteredEntries.map((entry) => {
                const stBadge = getStandingBadge(entry.standing);
                const ownerBadge = getOwnerBadge(entry.ownerKind);
                const canDelete =
                  entry.source === 'manual' ||
                  (entry.source === 'esi' && entry.ownerKind === 'character' && entry.targetId);
                return (
                  <tr key={entry.id} className="hover:bg-eve-elevated/35">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        {entry.targetId && entry.targetType === 'corporation' ? (
                          <EveIcon path={`corporations/${entry.targetId}/logo?size=32`} size={20} alt={entry.targetName} />
                        ) : entry.targetId && entry.targetType === 'alliance' ? (
                          <EveIcon path={`alliances/${entry.targetId}/logo?size=32`} size={20} alt={entry.targetName} />
                        ) : entry.targetId && entry.targetType === 'character' ? (
                          <EveIcon path={`characters/${entry.targetId}/portrait?size=32`} size={20} alt={entry.targetName} />
                        ) : entry.targetId && entry.targetType === 'faction' ? (
                          <EveIcon path={`corporations/${entry.targetId}/logo?size=32`} size={20} alt={entry.targetName} />
                        ) : null}
                        <div>
                          <div className="font-semibold text-eve-text">{entry.targetName}</div>
                          {entry.id.startsWith('npc-') ? (
                            entry.labels.length > 1 && (
                              <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px]">
                                {entry.labels.slice(1).map((lbl, idx) => {
                                  const isFaction = entry.targetType === 'corporation' || idx === 1;
                                  return (
                                    <span
                                      key={`${entry.id}-lbl-${idx}`}
                                      className={`border px-1.5 py-0.5 font-medium ${
                                        isFaction
                                          ? 'border-blue-500/50 bg-blue-500/15 text-blue-300'
                                          : 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                                      }`}
                                    >
                                      {lbl}
                                    </span>
                                  );
                                })}
                              </div>
                            )
                          ) : (
                            <div className="text-[10px] uppercase text-eve-muted">{entry.targetType}</div>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className={`num-mono border px-1.5 py-0.5 text-[11px] font-bold ${stBadge.cls}`}>
                        {stBadge.label}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`border px-1.5 py-0 text-[9px] font-semibold uppercase ${ownerBadge.cls}`}>
                          {ownerBadge.label}
                        </span>
                        <span className="text-eve-text">{entry.ownerName}</span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {entry.labels.map((lbl) => (
                          <span
                            key={lbl}
                            className="border border-eve-accent/40 bg-eve-accent-muted px-1.5 py-0 text-[9px] text-eve-accent"
                          >
                            {lbl}
                          </span>
                        ))}
                        {entry.notes && (
                          <span className="text-[11px] text-eve-muted">{entry.notes}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        {(entry.source === 'manual' || entry.targetId) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingEntry(entry);
                              setEditNoteText(entry.notes);
                              setEditStandingVal(entry.standing);
                              setEditTargetName(entry.targetName);
                              setSearchOpenFor(null);
                            }}
                            className="border border-eve-border p-1 text-eve-muted hover:border-eve-accent hover:text-eve-accent"
                            title="Edit Note"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteEntry(entry)}
                            className="border border-eve-border p-1 text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger"
                            title={
                              entry.source === 'manual'
                                ? 'Delete In-App Standing'
                                : 'Remove Contact in EVE Online'
                            }
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Add / Write Standing Modal */}
      <ModalShell
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Set Standing"
        maxWidthClass="max-w-md"
        bodyClassName="p-4"
      >
        <form onSubmit={(e) => void handleSaveStanding(e)} className="space-y-2.5 text-xs">
              <label className="relative block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">
                  Target (Pilot / Corp / Alliance Name) *
                </span>
                <input
                  type="text"
                  required
                  value={targetName}
                  onChange={(e) => {
                    const v = e.target.value;
                    setTargetName(v);
                    setSelectedTargetId(null);
                    void runEntityFuzzySearch(v, 'add');
                  }}
                  placeholder="Exact character, corporation, or alliance name..."
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
                {searchOpenFor === 'add' && searchCandidates.length > 0 && (
                  <div className="absolute left-0 right-0 top-full z-50 mt-0.5 max-h-40 overflow-y-auto border border-eve-border bg-eve-panel shadow-xl">
                    {searchCandidates.map((cand) => (
                      <button
                        key={`${cand.kind}-${cand.id}`}
                        type="button"
                        onClick={() => {
                          setTargetName(cand.name);
                          setSelectedTargetId(cand.id);
                          setSearchOpenFor(null);
                        }}
                        className="flex w-full items-center justify-between px-2.5 py-1 text-left text-xs hover:bg-eve-elevated"
                      >
                        <span className="text-eve-text">{cand.name}</span>
                        <span className="text-[10px] text-eve-muted">{cand.kind}</span>
                      </button>
                    ))}
                  </div>
                )}
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Standing</span>
                  <select
                    value={standingVal}
                    onChange={(e) => setStandingVal(e.target.value)}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                  >
                    <option value="10">+10 (Excellent)</option>
                    <option value="5">+5 (Good)</option>
                    <option value="0">0 (Neutral)</option>
                    <option value="-5">-5 (Bad)</option>
                    <option value="-10">-10 (Terrible)</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Destination</span>
                  <select
                    value={writeToGame ? 'game' : 'app'}
                    onChange={(e) => setWriteToGame(e.target.value === 'game')}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                  >
                    <option value="app">In-App Only</option>
                    <option value="game">Write to EVE Game (Character)</option>
                  </select>
                </label>
              </div>

              {writeToGame ? (
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Character to Write From</span>
                  <select
                    value={writeCharId}
                    onChange={(e) => setWriteCharId(Number(e.target.value))}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                  >
                    {sortCharactersByName(characters).map((c) => (
                      <option key={c.characterId} value={c.characterId}>
                        {c.characterName}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Source Label</span>
                  <input
                    type="text"
                    value={sourceLabel}
                    onChange={(e) => setSourceLabel(e.target.value)}
                    placeholder="Personal, Fleet, Alt..."
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Note</span>
                <textarea
                  rows={2}
                  value={notesInput}
                  onChange={(e) => setNotesInput(e.target.value)}
                  placeholder="Optional intel note..."
                  className="w-full border border-eve-border bg-eve-bg p-2 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent disabled:opacity-50"
                >
                  {saving ? 'Saving...' : writeToGame ? 'Save & Push to EVE' : 'Save In-App'}
                </button>
              </div>
            </form>
      </ModalShell>

      {/* Edit Note Modal */}
      <ModalShell
        open={Boolean(editingEntry)}
        onClose={() => setEditingEntry(null)}
        title={
          editingEntry
            ? `${editingEntry.source === 'manual' ? 'Edit In-App Standing' : 'Note'}: ${editingEntry.targetName}`
            : ''
        }
        maxWidthClass="max-w-sm"
        bodyClassName="space-y-3 p-4"
      >
            {editingEntry?.source === 'manual' && (
              <>
                <label className="relative block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Pilot / Corp / Alliance Name</span>
                  <input
                    type="text"
                    value={editTargetName}
                    onChange={(e) => {
                      const v = e.target.value;
                      setEditTargetName(v);
                      void runEntityFuzzySearch(v, 'edit');
                    }}
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  />
                  {searchOpenFor === 'edit' && searchCandidates.length > 0 && (
                    <div className="absolute left-0 right-0 top-full z-50 mt-0.5 max-h-40 overflow-y-auto border border-eve-border bg-eve-panel shadow-xl">
                      {searchCandidates.map((cand) => (
                        <button
                          key={`${cand.kind}-${cand.id}`}
                          type="button"
                          onClick={() => {
                            setEditTargetName(cand.name);
                            setSearchOpenFor(null);
                          }}
                          className="flex w-full items-center justify-between px-2.5 py-1 text-left text-xs hover:bg-eve-elevated"
                        >
                          <span className="text-eve-text">{cand.name}</span>
                          <span className="text-[10px] text-eve-muted">{cand.kind}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </label>
                <div className="space-y-1">
                  <div className="text-[10px] uppercase text-eve-muted">Standing</div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {EVE_STANDING_BUTTONS.map((b) => (
                      <button
                        key={b.tier}
                        type="button"
                        onClick={() => setEditStandingVal(b.value)}
                        className={`border py-1.5 text-[11px] font-bold ${
                          editStandingVal === b.value ? b.activeCls : b.baseCls
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            <textarea
              rows={3}
              value={editNoteText}
              onChange={(e) => setEditNoteText(e.target.value)}
              placeholder="Add intel or standing note..."
              className="w-full border border-eve-border bg-eve-bg p-2 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveNote()}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
      </ModalShell>

      <ConfirmModal
        open={Boolean(pendingDeleteEntry)}
        title={
          pendingDeleteEntry?.source === 'manual'
            ? 'Delete In-App Standing'
            : 'Remove Contact in EVE Online'
        }
        message={
          pendingDeleteEntry
            ? pendingDeleteEntry.source === 'manual'
              ? `Delete the in-app standing for ${pendingDeleteEntry.targetName}?`
              : `Permanently remove ${pendingDeleteEntry.targetName} from ${pendingDeleteEntry.ownerName}'s EVE Online contacts via ESI?`
            : ''
        }
        confirmLabel={pendingDeleteEntry?.source === 'manual' ? 'Delete' : 'Remove Contact'}
        variant="danger"
        onConfirm={() => {
          const target = pendingDeleteEntry;
          setPendingDeleteEntry(null);
          if (target) void handleDeleteEntry(target);
        }}
        onCancel={() => setPendingDeleteEntry(null)}
      />
    </div>
  );
}
