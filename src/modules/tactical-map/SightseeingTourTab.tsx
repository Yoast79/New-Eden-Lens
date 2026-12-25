import { useEffect, useId, useMemo, useState } from 'react';
import { Flag, Navigation, Search, User } from 'lucide-react';
import rawTourText from '../../../resources/New_Eden_Sightseeing_Tour.txt?raw';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';

interface TourPoi {
  id: string;
  category: string;
  name: string;
  systemName: string;
  regionName: string;
  description: string;
}

function parseTour(raw: string): TourPoi[] {
  const pois: TourPoi[] = [];
  let currentCategory = 'General';
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].replace(/[\uE000-\uF8FF]/g, '').trim();
    if (!line) continue;
    if (/^\d+\.\s+/.test(line)) {
      currentCategory = line.replace(/^\d+\.\s+/, '').trim();
      continue;
    }
    const m = line.match(/^(.+?)\s*\(([^,()]+),\s*([^()]+)\)\s*[–-]\s*(.+)$/);
    if (m) {
      pois.push({
        id: `poi-${i}`,
        category: currentCategory,
        name: m[1].trim(),
        systemName: m[2].trim(),
        regionName: m[3].trim(),
        description: m[4].trim()
      });
    }
  }
  return pois;
}

function getWarpHint(p: TourPoi): string {
  const n = p.name.toLowerCase();
  if (n.includes('cemetery')) return 'Warp to Molea II - Moon 1 (containers on grid)';
  if (n.includes('jita') && n.includes('memorial')) return 'Warp to Jita IV - Moon 4 beacon';
  if (n.includes('chribba') || n.includes('veldnaught')) return 'Warp to Amarr VIII (Oris) / beacon';
  if (n.includes('titanomachy') || n.includes('steve') || n.includes('monument') || n.includes('memorial')) {
    return 'Warp to Beacon / Monument on overview';
  }
  if (n.includes('gate') || n.includes('stargate')) return 'At Stargate / Warp to Gate';
  if (n.includes('station') || n.includes('hub')) return 'Warp to Station on overview';
  if (n.includes('sun') || n.includes('star')) return 'Warp to Star / Sun';
  if (p.category.toLowerCase().includes('wormhole') || p.regionName.toLowerCase().includes('anoikis')) {
    return 'Scan Cosmic Signatures / Wormhole';
  }
  return 'Warp to Celestial / Beacon on overview';
}

export function SightseeingTourTab({ activeCharacterId }: { activeCharacterId: number | null }) {
  const { characters } = useAccounts();
  const pilotSelectId = useId();
  const [targetCharId, setTargetCharId] = useSyncedPilot();
  const allPois = useMemo(() => parseTour(rawTourText), []);
  const categories = useMemo(
    () => ['All', ...Array.from(new Set(allPois.map((p) => p.category)))],
    [allPois]
  );

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [orderedPois, setOrderedPois] = useState<TourPoi[]>(allPois);
  const [sortField, setSortField] = useState<'name' | 'systemName' | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  useEffect(() => {
    setTargetCharId(activeCharacterId);
  }, [activeCharacterId]);

  const effectiveCharId = resolveTargetPilotId(targetCharId, activeCharacterId, characters);
  const effectivePilotName = getPilotName(effectiveCharId, characters);

  // Pre-sort POIs in shortest nearest-neighbor tour order starting from Jita
  useEffect(() => {
    let cancelled = false;
    void window.eveLens.nav.getMapData(null).then((mapData) => {
      if (cancelled) return;
      const byName = new Map(mapData.systems.map((s) => [s.solarSystemName.toLowerCase(), s]));
      const jita = byName.get('jita');
      let curX = jita?.x ?? 0;
      let curY = jita?.y ?? 0;
      let curZ = jita?.z ?? 0;

      const remaining = [...allPois];
      const sorted: TourPoi[] = [];
      while (remaining.length > 0) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let i = 0; i < remaining.length; i++) {
          const s = byName.get(remaining[i].systemName.toLowerCase());
          const d = s ? Math.hypot(s.x - curX, s.y - curY, s.z - curZ) : Infinity;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = i;
          }
        }
        const picked = remaining.splice(bestIdx, 1)[0];
        sorted.push(picked);
        const ps = byName.get(picked.systemName.toLowerCase());
        if (ps) {
          curX = ps.x;
          curY = ps.y;
          curZ = ps.z;
        }
      }
      setOrderedPois(sorted);
    });
    return () => {
      cancelled = true;
    };
  }, [allPois]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orderedPois.filter((p) => {
      if (category !== 'All' && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.systemName.toLowerCase().includes(q) ||
        p.regionName.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [orderedPois, category, query]);

  const sorted = useMemo(() => {
    if (!sortField) return filtered;
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => a[sortField].localeCompare(b[sortField]) * dir);
  }, [filtered, sortField, sortDir]);

  const handleSort = (field: 'name' | 'systemName') => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const handleWaypoint = async (systemName: string, clearOther: boolean) => {
    if (!effectiveCharId) {
      setStatusMsg('Select a pilot first to set autopilot destination.');
      return;
    }
    try {
      const hits = await window.eveLens.sde.searchSystems(systemName, 5);
      const exact = hits.find((h) => h.solarSystemName.toLowerCase() === systemName.toLowerCase()) ?? hits[0];
      if (!exact) {
        setStatusMsg(`System "${systemName}" not found in SDE.`);
        return;
      }
      await window.eveLens.nav.setAutopilotWaypoint(effectiveCharId, exact.solarSystemId, clearOther);
      setStatusMsg(
        formatAutopilotStatus(clearOther ? 'destination' : 'waypoint', exact.solarSystemName, effectivePilotName)
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to update autopilot.');
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-eve-muted" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search POI, system, region..."
              className="w-56 border border-eve-border bg-eve-bg py-1 pl-7 pr-2 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <span className="text-[11px] text-eve-muted">{filtered.length} spots</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setTargetCharId}
            label="Send destination to"
          />
          {statusMsg && (
            <span role="status" aria-live="polite" className="text-[11px] text-eve-accent">
              {statusMsg}
            </span>
          )}
        </div>
      </div>

      <div className="photon-panel min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
            <tr className="border-b border-eve-border">
              <SortableHeader label="Point of Interest" field="name" activeField={sortField} direction={sortDir} onSort={handleSort} />
              <SortableHeader label="System (Region)" field="systemName" activeField={sortField} direction={sortDir} onSort={handleSort} />
              <th className="px-3 py-2">Description</th>
              <th className="w-40 px-3 py-2 text-right">Autopilot</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-eve-border/50">
            {sorted.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-eve-muted">
                  No landmarks match your search.
                </td>
              </tr>
            ) : sorted.map((p) => (
              <tr key={p.id} className="hover:bg-eve-elevated/60">
                <td className="px-3 py-2 font-semibold text-eve-text">{p.name}</td>
                <td className="px-3 py-2">
                  <div>
                    <span className="font-medium text-eve-accent">{p.systemName}</span>{' '}
                    <span className="text-eve-muted">({p.regionName})</span>
                  </div>
                  <div className="text-[10px] text-eve-muted">{getWarpHint(p)}</div>
                </td>
                <td className="px-3 py-2 text-eve-muted">{p.description}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  <div className="inline-flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleWaypoint(p.systemName, true)}
                      title={effectivePilotName ? `Set destination for ${effectivePilotName}` : 'Set destination'}
                      className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                    >
                      <Navigation className="h-2.5 w-2.5" />
                      Set Dest
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleWaypoint(p.systemName, false)}
                      title={effectivePilotName ? `Add waypoint for ${effectivePilotName}` : 'Add waypoint'}
                      className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-text hover:border-eve-accent"
                    >
                      <Flag className="h-2.5 w-2.5" />
                      + Waypoint
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
