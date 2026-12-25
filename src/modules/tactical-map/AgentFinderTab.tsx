import { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Compass, Crosshair, MapPin, Navigation, RotateCcw, Search, UserCheck } from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';
import npcDirectory from '../../../data/npc_directory.json';

const EPIC_ARC_BY_AGENT: Record<number, { arcName: string; minStanding: number }> = {
  3019466: { arcName: 'Angel Sound', minStanding: 3.0 },
  3019467: { arcName: 'Angel Sound', minStanding: 3.0 },
  3019465: { arcName: 'Angel Sound', minStanding: 3.0 },
  3019460: { arcName: 'Angel Sound', minStanding: 3.0 },
  3020089: { arcName: 'Fractured Legacy', minStanding: 0.0 },
  3019396: { arcName: 'Penumbra', minStanding: 5.0 },
  3019415: { arcName: 'Right to Rule', minStanding: 5.0 },
  3019463: { arcName: 'Smash and Grab', minStanding: 3.0 },
  3019464: { arcName: 'Smash and Grab', minStanding: 3.0 },
  3019462: { arcName: 'Smash and Grab', minStanding: 3.0 },
  3019457: { arcName: 'Smash and Grab', minStanding: 3.0 },
  3019412: { arcName: 'Syndication', minStanding: 5.0 },
  3019356: { arcName: 'The Blood-Stained Stars', minStanding: 0.0 },
  3020233: { arcName: 'Visions of Greatness', minStanding: 0.0 },
  3019411: { arcName: 'Wildfire', minStanding: 5.0 }
};

const COSMOS_AND_DATACENTER_AGENTS: Record<
  string,
  { kind: 'cosmos' | 'datacenter'; label: string; location: string; note?: string }
> = {
  // Caldari COSMOS L1 (Okkelen)
  'kusan niemenen': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Airmia (Station Foundation Site beacon)' },
  'yoko pihrava': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Friggi (Bandit Hideout / space beacon)' },
  'hansu turu': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Ishisomo (NOH Recruitment Center beacon)' },
  'ryuki sakkaro': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Ishisomo (NOH Recruitment Center beacon)' },
  'taru kubona': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Otitoh (space beacon)' },
  'matani jitainen': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Sakkikainen (Frontier Stockade beacon)' },
  // Gallente COSMOS L1 (Algintal)
  'jannegiers estacan': { kind: 'cosmos', label: 'Gallente COSMOS L1 Starter', location: 'Audaerne (Natura Seminary beacon)', note: 'Requires 100x Fertilizer and 250 m³ cargo space.' },
  'damaged drone mind': { kind: 'cosmos', label: 'ORE COSMOS L1 Starter', location: 'Secret Drone Hive (space beacon)', note: 'Requires 1x Binary Transpositional Code.' },
  'pattok nortul': { kind: 'cosmos', label: 'Thukker COSMOS L1 Starter', location: 'Augnais (Nickel & Dime Store beacon)' },
  // Minmatar COSMOS L1 (Ani)
  'kraimir mork': { kind: 'cosmos', label: 'Minmatar COSMOS L1 Starter', location: 'Nakugard (space beacon)' },
  'fara bokh': { kind: 'cosmos', label: 'Minmatar COSMOS L1 Starter', location: 'Lanngisi (space beacon)', note: 'Does not grant faction standing.' },
  'tauma rikkiryo': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Inder (space beacon)' },
  'tzumi pokkolen': { kind: 'cosmos', label: 'Caldari COSMOS L1 Starter', location: 'Nakugard (space beacon)' },
  'beris nitrus': { kind: 'cosmos', label: 'SOE COSMOS L1 Starter', location: 'Lanngisi (space beacon)' },
  // Data Center Graduation Certificate & Chain Unlocks
  'hefaka chubid': { kind: 'datacenter', label: 'Amarr Data Center (Graduation Certificate)', location: 'Polfaly', note: 'Unlocks Arizam Gimit (Sehmy) 5-part COSMOS chain.' },
  'sevan fagided': { kind: 'datacenter', label: 'Amarr Data Center (Graduation Certificate)', location: 'Kudi', note: 'Unlocks Arizam Gimit (Sehmy) 5-part COSMOS chain.' },
  'shafra gulias': { kind: 'datacenter', label: 'Amarr Data Center (Graduation Certificate)', location: 'Ferira', note: 'Unlocks Arizam Gimit (Sehmy) 5-part COSMOS chain.' },
  'arizam gimit': { kind: 'cosmos', label: 'Amarr COSMOS Starter Chain', location: 'Sehmy', note: 'Unlocked by Amarr Graduation Certificate Data Centers.' },
  'korhonomi oti': { kind: 'datacenter', label: 'Caldari Data Center (Graduation Certificate)', location: 'Kamokor', note: 'Unlocks Aviekko Ta (Autama) 5-part COSMOS chain.' },
  'autaris pia': { kind: 'datacenter', label: 'Caldari Data Center (Graduation Certificate)', location: 'Saikanen', note: 'Unlocks Aviekko Ta (Autama) 5-part COSMOS chain.' },
  'aviekko ta': { kind: 'cosmos', label: 'Caldari COSMOS Starter Chain', location: 'Autama', note: 'Unlocked by Caldari Graduation Certificate Data Centers.' },
  'achen dur': { kind: 'datacenter', label: 'Gallente Data Center (Graduation Certificate)', location: 'Ekuenbiron', note: 'Unlocks Avrue Auz (Lirsautton) 5-part COSMOS chain.' },
  'avrue auz': { kind: 'cosmos', label: 'Gallente COSMOS Starter Chain', location: 'Lirsautton', note: 'Unlocked by Gallente Graduation Certificate Data Centers.' },
  'rilbedur tjar': { kind: 'datacenter', label: 'Minmatar Data Center (Graduation Certificate)', location: 'Emolgranlan', note: 'Unlocks Pinala Adala (Eram) 5-part COSMOS chain.' },
  'albedur vatzako': { kind: 'datacenter', label: 'Minmatar Data Center (Graduation Certificate)', location: 'Arlulf', note: 'Unlocks Pinala Adala (Eram) 5-part COSMOS chain.' },
  'west ludorim': { kind: 'datacenter', label: 'Minmatar Data Center (Graduation Certificate)', location: 'Engosi', note: 'Unlocks Pinala Adala (Eram) 5-part COSMOS chain.' },
  'pinala adala': { kind: 'cosmos', label: 'Minmatar COSMOS Starter Chain', location: 'Eram', note: 'Unlocked by Minmatar Graduation Certificate Data Centers.' }
};

interface FlatAgent {
  agent_id: number;
  name: string;
  level: number;
  division: string;
  type: string;
  is_locator: boolean;
  station_id: number | null;
  system_id: number | null;
  faction_id: number;
  faction_name: string;
  corporation_id: number;
  corporation_name: string;
  hq_station_id: number | null;
}

const STORAGE_KEY = 'eveLens:agentFinderState';

function loadAgentFinderState(): Partial<{
  levelFilter: number | 'ALL';
  factionFilter: number | 'ALL';
  corpFilter: number | 'ALL';
  divisionFilter: string;
  locatorOnly: boolean;
  specialOnly: boolean;
  specialType: 'ALL' | 'epic' | 'storyline' | 'cosmos' | 'datacenter';
  jumpsCharId: number | 'NONE';
  search: string;
  selectedId: number | null;
}> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function AgentFinderTab({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [saved] = useState(() => loadAgentFinderState());
  const [levelFilter, setLevelFilter] = useState<number | 'ALL'>(saved.levelFilter ?? 'ALL');
  const [factionFilter, setFactionFilter] = useState<number | 'ALL'>(saved.factionFilter ?? 'ALL');
  const [corpFilter, setCorpFilter] = useState<number | 'ALL'>(saved.corpFilter ?? 'ALL');
  const [divisionFilter, setDivisionFilter] = useState<string>(saved.divisionFilter ?? 'ALL');
  const [locatorOnly, setLocatorOnly] = useState(saved.locatorOnly ?? false);
  const [specialOnly, setSpecialOnly] = useState(saved.specialOnly ?? false);
  const [specialType, setSpecialType] = useState<'ALL' | 'epic' | 'storyline' | 'cosmos' | 'datacenter'>(saved.specialType ?? 'ALL');
  const [jumpsCharId, setJumpsCharId] = useState<number | 'NONE'>(saved.jumpsCharId ?? (activeCharacterId ?? 'NONE'));
  const [sortByDistance, setSortByDistance] = useState(false);
  const [sortingLoading, setSortingLoading] = useState(false);
  const [search, setSearch] = useState(saved.search ?? '');
  const [selectedId, setSelectedId] = useState<number | null>(saved.selectedId ?? null);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          levelFilter,
          factionFilter,
          corpFilter,
          divisionFilter,
          locatorOnly,
          specialOnly,
          specialType,
          jumpsCharId,
          search,
          selectedId
        })
      );
    } catch {
      // ignore
    }
  }, [levelFilter, factionFilter, corpFilter, divisionFilter, locatorOnly, specialOnly, specialType, jumpsCharId, search, selectedId]);

  const [currentSystemId, setCurrentSystemId] = useState<number | null>(null);
  const [jumpsMap, setJumpsMap] = useState<Map<number, number>>(new Map());
  const [systemNames, setSystemNames] = useState<Map<number, string>>(new Map());
  const [systemSecs, setSystemSecs] = useState<Map<number, number>>(new Map());
  const [stationNames, setStationNames] = useState<Map<number, string>>(new Map());
  const [destMsg, setDestMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [eligibleChars, setEligibleChars] = useState<Array<{ name: string; standing: number; source: string }>>([]);

  const allAgents = useMemo<FlatAgent[]>(() => {
    const out: FlatAgent[] = [];
    for (const f of npcDirectory.factions) {
      for (const c of f.corporations) {
        for (const a of c.agents) {
          out.push({
            ...a,
            faction_id: f.faction_id,
            faction_name: f.name,
            corporation_id: c.corporation_id,
            corporation_name: c.name,
            hq_station_id: c.hq_station_id
          });
        }
      }
    }
    return out;
  }, []);

  const factions = useMemo(
    () => npcDirectory.factions.map((f) => ({ id: f.faction_id, name: f.name })).sort((a, b) => a.name.localeCompare(b.name)),
    []
  );

  const corporations = useMemo(() => {
    const list: Array<{ id: number; name: string }> = [];
    for (const f of npcDirectory.factions) {
      if (factionFilter !== 'ALL' && f.faction_id !== factionFilter) continue;
      for (const c of f.corporations) {
        list.push({ id: c.corporation_id, name: c.name });
      }
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [factionFilter]);

  const divisions = useMemo(() => {
    const set = new Set<string>();
    for (const a of allAgents) set.add(a.division);
    return Array.from(set).sort();
  }, [allAgents]);

  useEffect(() => {
    setJumpsMap(new Map());
    if (jumpsCharId === 'NONE') {
      setCurrentSystemId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const loc = await window.eveLens.esi.request<{ solar_system_id?: number }>(
          `/characters/${jumpsCharId}/location/`,
          { characterId: jumpsCharId }
        );
        if (!cancelled && loc?.solar_system_id) {
          setCurrentSystemId(loc.solar_system_id);
          if (!systemNames.has(loc.solar_system_id)) {
            void window.eveLens.esi
              .request<{ name?: string }>(`/universe/systems/${loc.solar_system_id}/`)
              .then((res) => {
                if (res?.name) setSystemNames((prev) => new Map(prev).set(loc.solar_system_id!, res.name!));
              })
              .catch(() => {});
          }
        }
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [jumpsCharId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = allAgents.filter((a) => {
      if (levelFilter !== 'ALL' && a.level !== levelFilter) return false;
      if (factionFilter !== 'ALL' && a.faction_id !== factionFilter) return false;
      if (corpFilter !== 'ALL' && a.corporation_id !== corpFilter) return false;
      if (divisionFilter !== 'ALL' && a.division !== divisionFilter) return false;
      if (locatorOnly && !a.is_locator) return false;

      if (specialOnly) {
        const specialMeta = COSMOS_AND_DATACENTER_AGENTS[a.name.toLowerCase()];
        const isEpic = Boolean(EPIC_ARC_BY_AGENT[a.agent_id]) || a.type.toLowerCase().includes('epic');
        const isStory = a.type.toLowerCase().includes('storyline');
        const isCosmos = a.type.toLowerCase().includes('cosmos') || specialMeta?.kind === 'cosmos';
        const isDc = specialMeta?.kind === 'datacenter';
        if (specialType === 'ALL' && !isEpic && !isStory && !isCosmos && !isDc) return false;
        if (specialType === 'epic' && !isEpic) return false;
        if (specialType === 'storyline' && !isStory) return false;
        if (specialType === 'cosmos' && !isCosmos) return false;
        if (specialType === 'datacenter' && !isDc) return false;
      }

      if (q) {
        const hay = `${a.name} ${a.corporation_name} ${a.faction_name} ${a.division} ${a.type}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortByDistance && jumpsCharId !== 'NONE' && currentSystemId) {
      list.sort((a, b) => {
        const ja = a.system_id === currentSystemId ? 0 : (jumpsMap.get(a.system_id ?? -1) ?? 999);
        const jb = b.system_id === currentSystemId ? 0 : (jumpsMap.get(b.system_id ?? -1) ?? 999);
        return ja - jb;
      });
    }

    return list.slice(0, 300);
  }, [allAgents, levelFilter, factionFilter, corpFilter, divisionFilter, locatorOnly, specialOnly, specialType, search, sortByDistance, jumpsCharId, currentSystemId, jumpsMap]);

  const selected = filtered.find((a) => a.agent_id === selectedId) ?? filtered[0] ?? null;

  // Resolve system name, station names & jump distance for selected agent
  useEffect(() => {
    if (!selected) return;
    if (selected.system_id) {
      const sid = selected.system_id;
      if (!systemNames.has(sid) || !systemSecs.has(sid)) {
        void window.eveLens.esi
          .request<{ name?: string; security_status?: number }>(`/universe/systems/${sid}/`)
          .then((res) => {
            if (res?.name) setSystemNames((prev) => new Map(prev).set(sid, res.name!));
            if (typeof res?.security_status === 'number') {
              setSystemSecs((prev) => new Map(prev).set(sid, res.security_status!));
            }
          })
          .catch(() => {});
      }
      if (currentSystemId && !jumpsMap.has(sid)) {
        void window.eveLens.nav
          .findRoute({ originSystemId: currentSystemId, destinationSystemId: sid, securityMode: 'shortest' })
          .then((r) => {
            if (r?.totalJumps !== undefined) setJumpsMap((prev) => new Map(prev).set(sid, r.totalJumps));
          })
          .catch(() => {});
      }
    }
    for (const stId of [selected.station_id, selected.hq_station_id]) {
      if (stId && !stationNames.has(stId)) {
        void window.eveLens.esi
          .request<{ name?: string }>(`/universe/stations/${stId}/`)
          .then((res) => {
            if (res?.name) setStationNames((prev) => new Map(prev).set(stId, res.name!));
          })
          .catch(() => {});
      }
    }
  }, [selected, currentSystemId, systemNames, stationNames, jumpsMap]);

  // Resolve eligible registered characters for Epic Arc or Locator agents
  useEffect(() => {
    const arc = selected ? EPIC_ARC_BY_AGENT[selected.agent_id] : undefined;
    const locatorMinStanding =
      selected?.is_locator
        ? selected.level === 5
          ? 7.0
          : selected.level === 4
            ? 5.0
            : selected.level === 3
              ? 3.0
              : selected.level === 2
                ? 1.0
                : 0.0
        : null;
    const minReq = arc ? arc.minStanding : locatorMinStanding;
    if (!selected || minReq === null || characters.length === 0) {
      setEligibleChars([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const results: Array<{ name: string; standing: number; source: string }> = [];
      await Promise.all(
        characters.map(async (c) => {
          try {
            const rows = await window.eveLens.esi.request<Array<{ from_id: number; from_type: string; standing: number }>>(
              `/characters/${c.characterId}/standings/`,
              { characterId: c.characterId }
            );
            if (!Array.isArray(rows)) return;
            const agentRow = rows.find((r) => r.from_id === selected.agent_id);
            const corpRow = rows.find((r) => r.from_id === selected.corporation_id);
            const factionRow = rows.find((r) => r.from_id === selected.faction_id);
            const candidates = [
              agentRow ? { s: agentRow.standing, src: 'Agent' } : null,
              corpRow ? { s: corpRow.standing, src: 'Corp' } : null,
              factionRow ? { s: factionRow.standing, src: 'Faction' } : null
            ].filter((x): x is { s: number; src: string } => x !== null);
            const best = candidates.sort((a, b) => b.s - a.s)[0];
            if (minReq <= 0 || (best && best.s >= minReq)) {
              results.push({
                name: c.characterName,
                standing: best ? best.s : 0,
                source: best ? best.src : 'No standing required'
              });
            }
          } catch {
            // ignore
          }
        })
      );
      if (!cancelled) setEligibleChars(results.sort((a, b) => b.standing - a.standing));
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, characters]);

  const handleSortByDistance = async () => {
    if (!currentSystemId) return;
    setSortingLoading(true);
    try {
      const uniqueSystems = Array.from(
        new Set(filtered.map((a) => a.system_id).filter((id): id is number => id !== null && !jumpsMap.has(id)))
      );
      const nextMap = new Map(jumpsMap);
      for (let i = 0; i < uniqueSystems.length; i += 15) {
        await Promise.all(
          uniqueSystems.slice(i, i + 15).map(async (sid) => {
            try {
              const r = await window.eveLens.nav.findRoute({
                originSystemId: currentSystemId,
                destinationSystemId: sid,
                securityMode: 'shortest'
              });
              if (r?.totalJumps !== undefined) nextMap.set(sid, r.totalJumps);
            } catch {
              // ignore
            }
          })
        );
      }
      setJumpsMap(nextMap);
      setSortByDistance(true);
    } finally {
      setSortingLoading(false);
    }
  };

  const [targetCharId, setTargetCharId] = useSyncedPilot();
  useEffect(() => {
    setDestMsg(null);
  }, [selectedId]);
  const destTargetCharId = resolveTargetPilotId(
    targetCharId,
    activeCharacterId,
    characters
  );
  const destTargetPilotName = getPilotName(destTargetCharId, characters);

  const handleSetDestination = async (agent: FlatAgent) => {
    const targetId = agent.station_id ?? agent.system_id;
    if (!targetId) return;
    if (!destTargetCharId) {
      setDestMsg({ text: 'Select an active pilot first to set autopilot destination.', isError: true });
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(destTargetCharId, targetId, true);
      setDestMsg({
        text: formatAutopilotStatus('destination', `${agent.name}'s station`, destTargetPilotName)
      });
    } catch (err) {
      setDestMsg({
        text: err instanceof Error ? err.message : 'Failed to set destination.',
        isError: true
      });
    }
  };

  const resetFilters = () => {
    setLevelFilter('ALL');
    setFactionFilter('ALL');
    setCorpFilter('ALL');
    setDivisionFilter('ALL');
    setLocatorOnly(false);
    setSpecialOnly(false);
    setSpecialType('ALL');
    setJumpsCharId('NONE');
    setSearch('');
  };

  return (
    <div className="flex h-full flex-col overflow-hidden bg-eve-bg text-eve-text">
      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-eve-border bg-eve-panel/60 px-4 py-2 text-xs">
        <div className="flex items-center gap-1">
          {(['ALL', 1, 2, 3, 4, 5] as const).map((lvl) => (
            <button
              key={String(lvl)}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`border px-2 py-1 text-[11px] font-semibold ${
                levelFilter === lvl
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              {lvl === 'ALL' ? 'All Lvl' : `L${lvl}`}
            </button>
          ))}
        </div>

        <select
          value={factionFilter === 'ALL' ? 'ALL' : String(factionFilter)}
          onChange={(e) => {
            setFactionFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value));
            setCorpFilter('ALL');
          }}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
        >
          <option value="ALL">All Factions</option>
          {factions.map((f) => (
            <option key={f.id} value={f.id}>{f.name}</option>
          ))}
        </select>

        <select
          value={corpFilter === 'ALL' ? 'ALL' : String(corpFilter)}
          onChange={(e) => setCorpFilter(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}
          className="max-w-[200px] border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
        >
          <option value="ALL">All Corporations</option>
          {corporations.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <select
          value={divisionFilter}
          onChange={(e) => setDivisionFilter(e.target.value)}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
        >
          <option value="ALL">All Divisions</option>
          {divisions.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            setLocatorOnly((v) => {
              const next = !v;
              if (next) setSpecialOnly(false);
              return next;
            });
          }}
          className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-semibold ${
            locatorOnly ? 'border-amber-500/60 bg-amber-500/20 text-amber-300' : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Crosshair className="h-3 w-3" />
          Locator
        </button>

        <button
          type="button"
          onClick={() => {
            setSpecialOnly((v) => {
              const next = !v;
              if (next) setLocatorOnly(false);
              return next;
            });
          }}
          className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-semibold ${
            specialOnly ? 'border-purple-500/60 bg-purple-500/20 text-purple-300' : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <UserCheck className="h-3 w-3" />
          Special Missions
        </button>

        {specialOnly && (
          <select
            value={specialType}
            onChange={(e) => setSpecialType(e.target.value as 'ALL' | 'epic' | 'storyline' | 'cosmos' | 'datacenter')}
            className="border border-purple-500/50 bg-eve-bg px-2 py-1 text-xs text-purple-200"
          >
            <option value="ALL">All Special</option>
            <option value="epic">Epic Arc</option>
            <option value="storyline">Story Line</option>
            <option value="cosmos">Cosmos</option>
            <option value="datacenter">Data Center</option>
          </select>
        )}

        {jumpsCharId !== 'NONE' && (
          <button
            type="button"
            disabled={sortingLoading || !currentSystemId}
            onClick={() => void handleSortByDistance()}
            className="inline-flex items-center gap-1 border border-emerald-500/60 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
          >
            <ArrowUpDown className="h-3 w-3" />
            {sortingLoading ? 'Sorting...' : 'Sort by Distance'}
          </button>
        )}

        <button
          type="button"
          onClick={resetFilters}
          className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-muted hover:text-eve-text"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      {/* Split Pane */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {sortingLoading && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-eve-bg/70 backdrop-blur-[1px]">
            <div className="border border-eve-border bg-eve-panel px-4 py-2.5 text-xs font-semibold text-eve-accent shadow-xl">
              Calculating jump distances...
            </div>
          </div>
        )}
        <div className="flex w-96 shrink-0 flex-col border-r border-eve-border bg-eve-panel/40">
          <div className="border-b border-eve-border bg-eve-panel/80 p-2 space-y-1">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-eve-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search agent, corp, faction..."
                className="w-full border border-eve-border bg-eve-bg py-1 pl-7 pr-2 text-xs text-eve-text placeholder:text-eve-muted focus:border-eve-accent focus:outline-none"
              />
            </div>
            <div className="num-mono text-[10px] text-eve-muted">
              Showing {Math.min(filtered.length, 300).toLocaleString()} of {filtered.length.toLocaleString()} agents
              {filtered.length > 300 ? ' (capped at 300)' : ''}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="p-4 text-center text-xs text-eve-muted">No matching agents found.</div>
          ) : (
            filtered.map((a) => (
              <button
                key={a.agent_id}
                type="button"
                onClick={() => setSelectedId(a.agent_id)}
                className={`flex w-full items-center justify-between border-b border-eve-border/50 px-3 py-2 text-left ${
                  selected?.agent_id === a.agent_id ? 'bg-eve-accent-muted text-eve-accent' : 'hover:bg-eve-panel'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{a.name}</div>
                  <div className="truncate text-[10px] text-eve-muted">
                    {a.corporation_name} • {a.faction_name}
                  </div>
                </div>
                <div className="ml-2 flex shrink-0 items-center gap-1">
                  {(EPIC_ARC_BY_AGENT[a.agent_id] || a.type.toLowerCase().includes('epic')) && (
                    <span className="border border-purple-500/50 bg-purple-500/15 px-1.5 py-0.5 text-[9px] font-bold text-purple-300">
                      {EPIC_ARC_BY_AGENT[a.agent_id] ? 'Epic Arc Starter' : 'Epic Arc'}
                    </span>
                  )}
                  {a.type.toLowerCase().includes('storyline') && (
                    <span className="border border-emerald-500/50 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                      Story Line
                    </span>
                  )}
                  {(a.type.toLowerCase().includes('cosmos') || COSMOS_AND_DATACENTER_AGENTS[a.name.toLowerCase()]?.kind === 'cosmos') && (
                    <span className="border border-blue-500/50 bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-bold text-blue-300">
                      Cosmos
                    </span>
                  )}
                  {COSMOS_AND_DATACENTER_AGENTS[a.name.toLowerCase()]?.kind === 'datacenter' && (
                    <span className="border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                      Data Center
                    </span>
                  )}
                  {a.level === 5 && a.type.toLowerCase().includes('event') && (
                    <span className="border border-orange-500/50 bg-orange-500/15 px-1.5 py-0.5 text-[9px] font-bold text-orange-300">
                      Event Only
                    </span>
                  )}
                  {a.is_locator && (
                    <span className="border border-amber-500/50 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                      Locator
                    </span>
                  )}
                  <span className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] font-bold">
                    L{a.level}
                  </span>
                </div>
              </button>
              ))
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {selected ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between border-b border-eve-border pb-3">
                <div>
                  <div className="text-[11px] text-eve-muted">
                    {selected.faction_name} &gt; {selected.corporation_name} &gt; <span className="text-eve-text">{selected.name}</span>
                  </div>
                  <h2 className="mt-1 text-base font-bold text-eve-text">{selected.name}</h2>
                </div>
                <div className="flex items-center gap-2">
                  <PilotSelector
                    characters={characters}
                    value={destTargetCharId}
                    onChange={(id) => {
                      setTargetCharId(id);
                      setJumpsCharId(id ?? 'NONE');
                    }}
                    label="Send destination to"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSetDestination(selected)}
                    title={
                      destTargetPilotName
                        ? `Set autopilot destination for ${destTargetPilotName}`
                        : 'Set Destination'
                    }
                    className="inline-flex items-center gap-1.5 border border-eve-accent bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent hover:bg-eve-accent hover:text-eve-bg"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    Set Destination
                  </button>
                </div>
              </div>

              {destMsg && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`border px-3 py-2 text-xs ${
                    destMsg.isError
                      ? 'border-eve-danger/50 bg-eve-danger/10 text-eve-danger'
                      : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                  }`}
                >
                  {destMsg.text}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">Level &amp; Division</div>
                  <div className="mt-1 font-semibold text-eve-text">Level {selected.level} • {selected.division}</div>
                </div>
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">Agent Type</div>
                  <div className="mt-1 font-semibold text-eve-accent">{selected.type}</div>
                </div>
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">Locator Agent</div>
                  <div className="mt-1 font-semibold text-eve-text">{selected.is_locator ? 'Yes (Can locate pilots)' : 'No'}</div>
                </div>
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">System</div>
                  <div className="mt-1 flex items-center gap-1.5 font-semibold text-eve-text">
                    <MapPin className="h-3.5 w-3.5 text-eve-accent" />
                    <span>
                      {selected.system_id ? (systemNames.get(selected.system_id) ?? 'Resolving...') : 'Unknown'}
                      {selected.system_id && systemSecs.has(selected.system_id) && (() => {
                        const sec = systemSecs.get(selected.system_id)!;
                        const color =
                          sec >= 0.9 ? '#2FEFEF' :
                          sec >= 0.7 ? '#48F048' :
                          sec >= 0.5 ? '#A0F048' :
                          sec >= 0.3 ? '#F0A048' :
                          sec >= 0.1 ? '#F06030' : '#F03030';
                        return (
                          <span className="ml-1.5 font-mono font-bold" style={{ color }}>
                            {sec.toFixed(1)}
                          </span>
                        );
                      })()}
                      {selected.system_id && jumpsMap.has(selected.system_id)
                        ? ` (${jumpsMap.get(selected.system_id)} ${jumpsMap.get(selected.system_id) === 1 ? 'jump' : 'jumps'} from ${currentSystemId ? (systemNames.get(currentSystemId) ?? 'current location') : 'current location'})`
                        : ''}
                    </span>
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">Agent Station</div>
                  <div className="mt-1 font-semibold text-eve-text">
                    {selected.station_id ? (stationNames.get(selected.station_id) ?? 'Resolving...') : 'N/A'}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-panel p-3">
                  <div className="text-[10px] uppercase text-eve-muted">Corp HQ Station</div>
                  <div className="mt-1 font-semibold text-eve-text">
                    {selected.hq_station_id ? (stationNames.get(selected.hq_station_id) ?? 'Resolving...') : 'N/A'}
                  </div>
                </div>
              </div>

              {(selected.type.toLowerCase().includes('cosmos') || COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()]?.kind === 'cosmos') && (
                <div className="border border-rose-500/50 bg-rose-500/10 p-3 text-xs text-rose-200">
                  <div className="font-semibold text-rose-300">COSMOS Agent Warning (7-Day Lockout)</div>
                  <p className="mt-1">
                    Do not start a conversation with any COSMOS agent unless you are ready to run the mission immediately. Talking to them triggers a 7-day expiration timer.
                    <br />
                    If it expires or you fail/decline, that mission and its chain are permanently locked for your character.
                  </p>
                </div>
              )}

              {COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()] && (
                <div className="border border-blue-500/40 bg-blue-500/10 p-3 text-xs text-blue-200">
                  <div className="font-semibold text-blue-300">
                    {COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()].label}
                  </div>
                  <div className="mt-1">
                    Location / Beacon: {COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()].location}
                  </div>
                  {COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()].note && (
                    <div className="mt-1 text-amber-200">
                      {COSMOS_AND_DATACENTER_AGENTS[selected.name.toLowerCase()].note}
                    </div>
                  )}
                </div>
              )}

              {selected.type.toLowerCase().includes('storyline') && (
                <div className="border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                  <div className="font-semibold text-emerald-300">Storyline Agent (16-Mission Rule)</div>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      <strong>16-Mission Rule:</strong> Storyline missions are only offered after completing 16 regular missions of the same level for the same faction (any corp/agent).
                    </li>
                    <li>
                      <strong>Agent Selection:</strong> The closest available storyline agent of that faction sends an offer. Finish your 16th mission in High-Sec to ensure a High-Sec storyline agent, then travel to their station to accept.
                    </li>
                    <li>
                      <strong>Standing Impact:</strong> Grants a large corporation boost and moderate faction boost, but triggers derived standing changes (positive and negative) with allied and rival factions.
                    </li>
                  </ul>
                </div>
              )}

              {!EPIC_ARC_BY_AGENT[selected.agent_id] && selected.type.toLowerCase().includes('epic') && (
                <div className="border border-purple-500/40 bg-purple-500/10 p-3 text-xs text-purple-200">
                  <div className="font-semibold text-purple-300">Epic Arc Agent (Mid-Chain)</div>
                  <p className="mt-1">
                    This agent is part of an Epic Arc chain, but is <strong>not</strong> the starter agent.
                  </p>
                </div>
              )}

              {selected.level === 5 && selected.type.toLowerCase().includes('event') && (
                <div className="border border-orange-500/50 bg-orange-500/10 p-3 text-xs text-orange-200">
                  <div className="font-semibold text-orange-300">Event-Only Level 5 Agent</div>
                  <p className="mt-1">
                    This agent is only used for temporary EVE Online events and does <strong>not</strong> offer year-round Level 5 missions.
                  </p>
                </div>
              )}

              {selected.is_locator && (
                <div className="border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                  <div className="font-semibold text-amber-300">
                    Can Locate With (L{selected.level} Min Standing: {(selected.level === 5 ? 7 : selected.level === 4 ? 5 : selected.level === 3 ? 3 : selected.level === 2 ? 1 : 0).toFixed(1)})
                  </div>
                  {eligibleChars.length === 0 ? (
                    <div className="mt-1 text-[11px] text-eve-muted">None of your registered characters meet the standing requirement yet.</div>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {eligibleChars.map((ec) => (
                        <span key={ec.name} className="border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                          {ec.name} ({ec.standing.toFixed(1)} {ec.source})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {EPIC_ARC_BY_AGENT[selected.agent_id] && (
                <div className="border border-purple-500/40 bg-purple-500/10 p-3 text-xs">
                  <div className="font-semibold text-purple-300">
                    Epic Arc Starter: {EPIC_ARC_BY_AGENT[selected.agent_id].arcName} (Min Standing: {EPIC_ARC_BY_AGENT[selected.agent_id].minStanding.toFixed(1)})
                  </div>
                  <div className="mt-2 text-[11px] text-eve-muted">Eligible Registered Characters:</div>
                  {eligibleChars.length === 0 ? (
                    <div className="mt-1 text-[11px] text-eve-muted">None of your registered characters meet the standing requirement yet.</div>
                  ) : (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {eligibleChars.map((ec) => (
                        <span key={ec.name} className="border border-emerald-500/50 bg-emerald-500/15 px-2 py-0.5 text-[11px] text-emerald-300">
                          {ec.name} ({ec.standing.toFixed(1)} {ec.source})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="text-xs text-eve-muted">Select an agent from the list.</div>
          )}
        </div>
      </div>
    </div>
  );
}
