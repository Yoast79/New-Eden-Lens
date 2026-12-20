import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Building2, Loader2, Navigation, RefreshCw, Search, X } from 'lucide-react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import type { StationServiceInfoDto } from '@shared/types/modules-data';
import { getSecurityColorClass } from '@/core/utils/format';
import { useAccounts } from '@/core/contexts/AccountContext';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';

const SERVICE_FILTERS: Array<{ id: string; label: string; match: string[] }> = [
  { id: 'all', label: 'All Services', match: [] },
  { id: 'cloning', label: 'Clone Bay', match: ['cloning', 'jump-clone-facility', 'clone bay'] },
  { id: 'reprocessing', label: 'Reprocessing', match: ['reprocessing-plant', 'refinery', 'reprocessing'] },
  { id: 'research', label: 'Research Lab', match: ['labratory', 'research'] },
  { id: 'factory', label: 'Factory / Industry', match: ['factory', 'manufacturing'] },
  { id: 'lp', label: 'LP Store', match: ['loyalty-point-store'] },
  { id: 'market', label: 'Market', match: ['market'] },
  { id: 'repair', label: 'Repair', match: ['repair-facilities', 'repair'] },
  { id: 'offices', label: 'Offices', match: ['office-rental'] }
];

const SERVICE_BADGE_LABELS: Record<string, string> = {
  cloning: 'Clone Bay',
  'jump-clone-facility': 'Jump Clone',
  'reprocessing-plant': 'Reprocessing',
  refinery: 'Refinery',
  labratory: 'Research',
  factory: 'Factory',
  'loyalty-point-store': 'LP Store',
  market: 'Market',
  'repair-facilities': 'Repair',
  'office-rental': 'Offices',
  fitting: 'Fitting',
  insurance: 'Insurance'
};

export function StructureBrowserTab({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [selectedCharId, setSelectedCharId] = useState<number | null>(activeCharacterId);
  useEffect(() => {
    if (selectedCharId === null && activeCharacterId !== null) {
      setSelectedCharId(activeCharacterId);
    }
  }, [activeCharacterId, selectedCharId]);
  const effectiveCharId = resolveTargetPilotId(selectedCharId, activeCharacterId, characters);
  const effectivePilotName = getPilotName(effectiveCharId, characters);
  const destTimerRef = useRef<number | null>(null);
  const [regions, setRegions] = useState<Array<{ regionId: number; regionName: string }>>([]);
  const [selectedRegionId, setSelectedRegionId] = useState<number>(10000043); // Domain
  const [sysQuery, setSysQuery] = useState('');
  const [sysHits, setSysHits] = useState<SolarSystemRow[]>([]);
  const [stations, setStations] = useState<StationServiceInfoDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [sortCol, setSortCol] = useState<'name' | 'system' | 'jumps' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const toggleSort = (col: 'name' | 'system' | 'jumps') => {
    if (sortCol === col) {
      if (sortDir === 'asc') setSortDir('desc');
      else setSortCol(null);
    } else {
      setSortCol(col);
      setSortDir('asc');
    }
  };
  const sortArrow = (col: 'name' | 'system' | 'jumps') =>
    sortCol === col ? (sortDir === 'asc' ? '▲' : '▼') : '⇅';
  const [jumpsBySystem, setJumpsBySystem] = useState<Record<number, number>>({});
  const [originSystemId, setOriginSystemId] = useState<number | null>(null);

  useEffect(() => {
    if (!effectiveCharId) {
      setOriginSystemId(null);
      return;
    }
    void window.eveLens.esi
      .request<{ solar_system_id?: number }>(`/characters/${effectiveCharId}/location/`, {
        characterId: effectiveCharId
      })
      .then((loc) => {
        if (loc?.solar_system_id) setOriginSystemId(loc.solar_system_id);
      })
      .catch(() => {});
  }, [effectiveCharId]);

  useEffect(() => {
    if (!originSystemId || stations.length === 0) {
      setJumpsBySystem({});
      return;
    }
    const sysIds = Array.from(new Set(stations.map((s) => s.solarSystemId)));
    void window.eveLens.sde
      .getJumpsFromSystem(originSystemId, sysIds)
      .then((res) => setJumpsBySystem(res))
      .catch(() => {});
  }, [originSystemId, stations]);
  const [serviceFilter, setServiceFilter] = useState('all');
  const [textFilter, setTextFilter] = useState('');
  const [destMsg, setDestMsg] = useState<{ text: string; isError?: boolean } | null>(null);

  useEffect(() => {
    return () => {
      if (destTimerRef.current !== null) {
        window.clearTimeout(destTimerRef.current);
      }
    };
  }, []);
  const [maxJumps, setMaxJumps] = useState<number>(5);

  useEffect(() => {
    void window.eveLens.nav.listRegions().then(setRegions);
  }, []);

  const loadRegion = useCallback(
    async (regionId: number) => {
      setLoading(true);
      try {
        const data = await window.eveLens.nav.scanRegionStations(regionId, effectiveCharId);
        setStations(data);
      } finally {
        setLoading(false);
      }
    },
    [effectiveCharId]
  );

  const loadSystem = async (sys: SolarSystemRow) => {
    setSysQuery(sys.solarSystemName);
    setSysHits([]);
    setLoading(true);
    try {
      const data = await window.eveLens.nav.getSystemStations(sys.solarSystemId, effectiveCharId);
      setStations(data);
    } finally {
      setLoading(false);
    }
  };

  const loadWithinJumps = async () => {
    if (!effectiveCharId) {
      setDestMsg({ text: 'Select an active pilot first to scan from your current location.', isError: true });
      return;
    }
    setLoading(true);
    try {
      const loc = await window.eveLens.esi.request<{ solar_system_id?: number }>(
        `/characters/${effectiveCharId}/location/`,
        { characterId: effectiveCharId }
      );
      const currentSysId = loc?.solar_system_id;
      if (!currentSysId) {
        setDestMsg({ text: 'Current pilot location is unavailable.', isError: true });
        return;
      }
      const data = await window.eveLens.nav.scanStationsWithinJumps(currentSysId, maxJumps);
      setStations(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRegion(selectedRegionId);
  }, [selectedRegionId, loadRegion]);

  const handleSysSearch = async (q: string) => {
    setSysQuery(q);
    if (q.trim().length < 2) {
      setSysHits([]);
      return;
    }
    const hits = await window.eveLens.sde.searchSystems(q.trim(), 10);
    setSysHits(hits);
  };

  const handleSetDest = async (systemId: number, name: string) => {
    if (!effectiveCharId) {
      setDestMsg({ text: 'Link or select a pilot first to set autopilot destination.', isError: true });
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(effectiveCharId, systemId, true);
      setDestMsg({ text: formatAutopilotStatus('destination', name, effectivePilotName) });
      if (destTimerRef.current !== null) {
        window.clearTimeout(destTimerRef.current);
      }
      destTimerRef.current = window.setTimeout(() => {
        destTimerRef.current = null;
        setDestMsg(null);
      }, 3500);
    } catch (err) {
      setDestMsg({
        text: err instanceof Error ? err.message : 'Failed to set destination.',
        isError: true
      });
    }
  };

  const filtered = useMemo(() => {
    const svcObj = SERVICE_FILTERS.find((f) => f.id === serviceFilter);
    const q = textFilter.trim().toLowerCase();
    return stations.filter((st) => {
      const svcs = Array.isArray(st.services) ? st.services : [];
      if (svcObj && svcObj.match.length > 0) {
        const lowerSvcs = svcs.map((s) => s.toLowerCase());
        const hasMatch = svcObj.match.some((m) => lowerSvcs.some((ls) => ls.includes(m)));
        if (!hasMatch) return false;
      }
      if (q) {
        return (
          st.name.toLowerCase().includes(q) ||
          st.solarSystemName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [stations, serviceFilter, textFilter]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold text-slate-100">
            <Building2 className="h-5 w-5 text-sky-400" />
            Station &amp; Structure Service Browser
          </h1>
          <p className="text-xs text-slate-400">
            Find NPC stations with Clone Bays, Reprocessing Plants, Research Labs, Factories, and LP Stores.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {characters.length > 0 && (
            <select
              value={effectiveCharId ?? ''}
              onChange={(e) => setSelectedCharId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Select character"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
            >
              {characters.map((c) => (
                <option key={c.characterId} value={c.characterId}>
                  {c.characterName}
                </option>
              ))}
            </select>
          )}
          <div className="inline-flex items-center gap-1">
            <button
              type="button"
              onClick={() => void loadWithinJumps()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 disabled:opacity-50"
            >
              Within {maxJumps} Jumps from current location
            </button>
            <select
              value={maxJumps}
              onChange={(e) => setMaxJumps(Number(e.target.value))}
              aria-label="Max jumps from current location"
              className="rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200"
            >
              {[1, 2, 3, 5, 8, 10, 15, 20].map((j) => (
                <option key={j} value={j}>
                  {j} {j === 1 ? 'jump' : 'jumps'}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => void loadRegion(selectedRegionId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Scan Region Stations
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-800 bg-slate-900/70 p-2.5">
        <select
          value={selectedRegionId}
          onChange={(e) => setSelectedRegionId(Number(e.target.value))}
          className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200"
        >
          {regions.map((r) => (
            <option key={r.regionId} value={r.regionId}>
              {r.regionName}
            </option>
          ))}
        </select>

        <div className="relative w-48">
          <input
            type="text"
            value={sysQuery}
            onChange={(e) => void handleSysSearch(e.target.value)}
            placeholder="Lookup exact system..."
            className="w-full rounded border border-slate-700 bg-slate-950 py-1.5 pl-2.5 pr-7 text-xs text-slate-100 placeholder-slate-500"
          />
          {sysQuery && (
            <button
              type="button"
              onClick={() => {
                setSysQuery('');
                setSysHits([]);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          {sysHits.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded border border-slate-700 bg-slate-950 shadow-xl">
              {sysHits.map((s) => (
                <button
                  key={s.solarSystemId}
                  type="button"
                  onClick={() => void loadSystem(s)}
                  className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-slate-800"
                >
                  <span className="text-slate-200">{s.solarSystemName}</span>
                  <span className={`font-mono ${getSecurityColorClass(s.security)}`}>
                    {s.security.toFixed(1)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1">
          {SERVICE_FILTERS.map((sf) => (
            <button
              key={sf.id}
              type="button"
              onClick={() => setServiceFilter(sf.id)}
              className={`rounded border px-2 py-1 text-[11px] ${
                serviceFilter === sf.id
                  ? 'border-sky-500/60 bg-sky-500/20 font-medium text-sky-200'
                  : 'border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200'
              }`}
            >
              {sf.label}
            </button>
          ))}
        </div>

        <div className="relative ml-auto min-w-[160px]">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={textFilter}
            onChange={(e) => setTextFilter(e.target.value)}
            placeholder="Filter station or system..."
            className="w-full rounded border border-slate-700 bg-slate-950 py-1.5 pl-8 pr-7 text-xs text-slate-100 placeholder-slate-500"
          />
          {textFilter && (
            <button
              type="button"
              onClick={() => setTextFilter('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {destMsg && (
        <div
          role="status"
          aria-live="polite"
          className={`rounded border px-3 py-1.5 text-xs ${
            destMsg.isError
              ? 'border-rose-800/70 bg-rose-950/60 text-rose-200'
              : 'border-sky-700/60 bg-sky-950/60 text-sky-200'
          }`}
        >
          {destMsg.text}
        </div>
      )}

      <div className="flex-1 overflow-auto rounded-lg border border-slate-800 bg-slate-900/50">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 border-b border-slate-800 bg-slate-950/95 text-[10px] uppercase text-slate-400">
            <tr>
              <th className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleSort('name')}
                  className="inline-flex items-center gap-1 uppercase hover:text-slate-200"
                >
                  <span>Station / Structure</span>
                  <span className="text-[9px]">{sortArrow('name')}</span>
                </button>
              </th>
              <th className="px-3 py-2">
                <button
                  type="button"
                  onClick={() => toggleSort('system')}
                  className="inline-flex items-center gap-1 uppercase hover:text-slate-200"
                >
                  <span>System</span>
                  <span className="text-[9px]">{sortArrow('system')}</span>
                </button>
              </th>
              <th className="px-3 py-2 text-right">
                <button
                  type="button"
                  onClick={() => toggleSort('jumps')}
                  className="inline-flex items-center gap-1 uppercase hover:text-slate-200"
                >
                  <span>Jumps</span>
                  <span className="text-[9px]">{sortArrow('jumps')}</span>
                </button>
              </th>
              <th className="px-3 py-2">Services</th>
              <th className="px-3 py-2 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {loading && stations.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-400">
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin text-sky-400" />
                  Scanning ESI station &amp; structure services...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-slate-500">
                  No stations/structures match this service filter. Click Scan Region Stations or search a specific system.
                </td>
              </tr>
            ) : (
              (sortCol
                ? [...filtered].sort((a, b) => {
                    const dir = sortDir === 'asc' ? 1 : -1;
                    if (sortCol === 'name') return a.name.localeCompare(b.name) * dir;
                    if (sortCol === 'system') return a.solarSystemName.localeCompare(b.solarSystemName) * dir;
                    const da = originSystemId === a.solarSystemId ? 0 : (jumpsBySystem[a.solarSystemId] ?? 9999);
                    const db = originSystemId === b.solarSystemId ? 0 : (jumpsBySystem[b.solarSystemId] ?? 9999);
                    return (da - db) * dir;
                  })
                : filtered
              ).map((st) => (
                <tr key={`${st.kind}-${st.id}`} className="hover:bg-slate-800/40">
                  <td className="px-3 py-2">
                    <div className="font-medium text-slate-100">{st.name}</div>
                    <div className="text-[10px] uppercase text-slate-400">
                      {st.kind === 'structure' ? st.typeName ?? 'Upwell Structure' : 'NPC Station'}
                    </div>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    <span className="text-slate-200">{st.solarSystemName}</span>{' '}
                    <span className={`font-mono text-[11px] ${getSecurityColorClass(st.security)}`}>
                      {st.security.toFixed(1)}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-mono text-slate-300">
                    {originSystemId === st.solarSystemId
                      ? '0'
                      : jumpsBySystem[st.solarSystemId] !== undefined
                        ? jumpsBySystem[st.solarSystemId]
                        : '—'}
                  </td>
                  <td className="px-3 py-2">
                    <div className="flex flex-wrap gap-1">
                      {(Array.isArray(st.services) ? st.services : [])
                        .filter((s) => SERVICE_BADGE_LABELS[s] || st.kind === 'structure')
                        .map((s) => (
                          <span
                            key={s}
                            className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-[10px] text-slate-300"
                          >
                            {SERVICE_BADGE_LABELS[s] ?? s}
                          </span>
                        ))}
                    </div>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      onClick={() => void handleSetDest(st.id, st.name)}
                      title={
                        effectivePilotName
                          ? `Set autopilot destination to ${st.name} for ${effectivePilotName}`
                          : `Set autopilot destination to ${st.name}`
                      }
                      className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-sky-600 hover:text-white"
                    >
                      <Navigation className="h-3 w-3" />
                      Set Dest
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

