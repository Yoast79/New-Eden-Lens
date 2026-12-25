import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Compass, Copy, Loader2, Navigation, RefreshCw, Search, User, X } from 'lucide-react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import type { TheraTurnurConnectionDto } from '@shared/types/modules-data';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { useTheme } from '@/core/contexts/ThemeContext';
import { formatDate, getSecurityColorClass } from '@/core/utils/format';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';

const QUICK_SYSTEMS: Array<{ id: number; name: string }> = [
  { id: 30000142, name: 'Jita' },
  { id: 30002187, name: 'Amarr' },
  { id: 30002659, name: 'Dodixie' },
  { id: 30002510, name: 'Rens' },
  { id: 30002053, name: 'Hek' }
];

type SortKey =
  | 'sourceSystem'
  | 'whType'
  | 'maxShipSize'
  | 'inSystemName'
  | 'inRegionName'
  | 'jumpsFromOrigin'
  | 'jumpsFromJita'
  | 'createdAt'
  | 'remainingHours';

function formatAge(iso: string): string {
  if (!iso) return '-';
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms) || ms < 0) return '-';
  const mins = Math.floor(ms / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function TheraTurnurModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const pilotSelectId = useId();
  const { settings } = useTheme();
  const [targetCharId, setTargetCharId] = useSyncedPilot();
  const destFeedbackTimerRef = useRef<number | null>(null);
  const [connections, setConnections] = useState<TheraTurnurConnectionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [sourceFilter, setSourceFilter] = useState<'all' | 'Thera' | 'Turnur'>('all');
  const [shipFilter, setShipFilter] = useState<string>('all');
  const [spaceFilter, setSpaceFilter] = useState<'all' | 'high' | 'low' | 'null' | 'wh'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [sortKey, setSortKey] = useState<SortKey>('jumpsFromOrigin');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const [originId, setOriginId] = useState<number>(30000142);
  const [originName, setOriginName] = useState<string>('Jita');
  const [originSearch, setOriginSearch] = useState('');
  const [originHits, setOriginHits] = useState<SolarSystemRow[]>([]);
  const [destFeedback, setDestFeedback] = useState<{ text: string; isError?: boolean } | null>(null);

  const fetchConnections = useCallback(async (sysId: number) => {
    setLoading(true);
    setError(null);
    try {
      const data = await window.eveLens.wh.fetchTheraTurnur(sysId);
      setConnections(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch EVE-Scout connections.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchConnections(originId);
  }, [fetchConnections, originId]);

  useEffect(() => {
    setTargetCharId(activeCharacterId);
  }, [activeCharacterId]);

  useEffect(() => {
    return () => {
      if (destFeedbackTimerRef.current !== null) {
        window.clearTimeout(destFeedbackTimerRef.current);
      }
    };
  }, []);

  const effectiveCharId = resolveTargetPilotId(targetCharId, activeCharacterId, characters);
  const effectivePilotName = getPilotName(effectiveCharId, characters);

  const handleOriginSearch = async (q: string) => {
    setOriginSearch(q);
    if (q.trim().length < 2) {
      setOriginHits([]);
      return;
    }
    const hits = await window.eveLens.sde.searchSystems(q.trim(), 8);
    setOriginHits(hits);
  };

  const handleSetDestination = async (systemId: number, systemName: string) => {
    if (!effectiveCharId) {
      setDestFeedback({ text: 'Link or select a pilot first to set autopilot destination.', isError: true });
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(effectiveCharId, systemId, true);
      setDestFeedback({ text: formatAutopilotStatus('destination', systemName, effectivePilotName) });
      if (destFeedbackTimerRef.current !== null) {
        window.clearTimeout(destFeedbackTimerRef.current);
      }
      destFeedbackTimerRef.current = window.setTimeout(() => {
        destFeedbackTimerRef.current = null;
        setDestFeedback(null);
      }, 3500);
    } catch (err) {
      setDestFeedback({
        text: err instanceof Error ? err.message : 'Failed to set destination.',
        isError: true
      });
    }
  };

  const handleSort = (key: string) => {
    const k = key as SortKey;
    if (sortKey === k) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(k);
      setSortDir(k === 'createdAt' || k === 'remainingHours' ? 'desc' : 'asc');
    }
  };

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = connections.filter((c) => {
      if (sourceFilter !== 'all' && c.sourceSystem !== sourceFilter) return false;
      if (shipFilter !== 'all' && c.maxShipSize.toLowerCase() !== shipFilter) return false;
      if (spaceFilter === 'wh' && !c.inSystemClass.toLowerCase().startsWith('c')) return false;
      if (spaceFilter === 'high' && (c.security === null || c.security < 0.45)) return false;
      if (spaceFilter === 'low' && (c.security === null || c.security >= 0.45 || c.security <= 0)) return false;
      if (
        spaceFilter === 'null' &&
        (c.security === null || c.security > 0 || c.inSystemClass.toLowerCase().startsWith('c'))
      ) {
        return false;
      }
      if (q) {
        return (
          c.inSystemName.toLowerCase().includes(q) ||
          c.inRegionName.toLowerCase().includes(q) ||
          c.outSignature.toLowerCase().includes(q) ||
          c.inSignature.toLowerCase().includes(q)
        );
      }
      return true;
    });

    const mul = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortKey === 'sourceSystem') return a.sourceSystem.localeCompare(b.sourceSystem) * mul;
      if (sortKey === 'whType') return a.whType.localeCompare(b.whType) * mul;
      if (sortKey === 'maxShipSize') return a.maxShipSize.localeCompare(b.maxShipSize) * mul;
      if (sortKey === 'inSystemName') return a.inSystemName.localeCompare(b.inSystemName) * mul;
      if (sortKey === 'inRegionName') {
        return (a.inRegionName || a.inSystemClass).localeCompare(b.inRegionName || b.inSystemClass) * mul;
      }
      if (sortKey === 'jumpsFromOrigin') {
        return ((a.jumpsFromOrigin ?? 9999) - (b.jumpsFromOrigin ?? 9999)) * mul;
      }
      if (sortKey === 'jumpsFromJita') {
        return ((a.jumpsFromJita ?? 9999) - (b.jumpsFromJita ?? 9999)) * mul;
      }
      if (sortKey === 'createdAt') {
        return ((Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)) * mul;
      }
      return (a.remainingHours - b.remainingHours) * mul;
    });

    return list;
  }, [connections, sourceFilter, shipFilter, spaceFilter, searchQuery, sortKey, sortDir]);

  return (
    <div className="flex flex-col h-full gap-3 p-4 overflow-hidden">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
            <Compass className="h-4 w-4 text-eve-accent" />
            Thera / Turnur Connections
          </div>
          <p className="mt-0.5 text-[11px] text-eve-muted">
            Live EVE-Scout wormhole connections for Thera &amp; Turnur with jump distances from {originName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setTargetCharId}
            label="Send destination to"
            emptyText="No linked pilot"
          />

          <button
            type="button"
            onClick={() => void fetchConnections(originId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-eve-accent bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-elevated disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh EVE-Scout
          </button>
        </div>
      </div>

      {/* Origin & Filters */}
      <div className="photon-panel flex flex-wrap items-center gap-2 p-2.5">
        <div className="relative">
          <input
            type="text"
            value={originSearch}
            onChange={(e) => void handleOriginSearch(e.target.value)}
            placeholder={`Origin: ${originName}`}
            className="w-44 border border-eve-border bg-eve-bg pl-2.5 pr-7 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
          />
          {originSearch && (
            <button
              type="button"
              onClick={() => {
                setOriginSearch('');
                setOriginHits([]);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {originHits.length > 0 && (
            <div className="absolute z-20 left-0 mt-1 w-56 border border-eve-border-strong bg-eve-panel shadow-xl max-h-48 overflow-auto">
              {originHits.map((s) => (
                <button
                  key={s.solarSystemId}
                  type="button"
                  onClick={() => {
                    setOriginId(s.solarSystemId);
                    setOriginName(s.solarSystemName);
                    setOriginSearch('');
                    setOriginHits([]);
                  }}
                  className="w-full text-left px-2.5 py-1.5 text-xs hover:bg-eve-elevated flex items-center justify-between"
                >
                  <span className="text-eve-text">{s.solarSystemName}</span>
                  <span className={`num-mono ${getSecurityColorClass(s.security)}`}>
                    {s.security.toFixed(1)}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="num-mono text-[11px] text-eve-muted">
            {filtered.length.toLocaleString()} connections
          </span>
          {QUICK_SYSTEMS.map((q) => (
            <button
              key={q.id}
              type="button"
              onClick={() => {
                setOriginId(q.id);
                setOriginName(q.name);
              }}
              className={`px-2 py-1 text-[11px] border ${
                originId === q.id
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent font-semibold'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              {q.name}
            </button>
          ))}
        </div>

        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'all' | 'Thera' | 'Turnur')}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
        >
          <option value="all">Thera + Turnur</option>
          <option value="Thera">Thera Only</option>
          <option value="Turnur">Turnur Only</option>
        </select>

        <select
          value={shipFilter}
          onChange={(e) => setShipFilter(e.target.value)}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
        >
          <option value="all">Any Ship Size</option>
          <option value="small">Small</option>
          <option value="medium">Medium</option>
          <option value="large">Large</option>
          <option value="xlarge">Extra Large</option>
        </select>

        <select
          value={spaceFilter}
          onChange={(e) => setSpaceFilter(e.target.value as 'all' | 'high' | 'low' | 'null' | 'wh')}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
        >
          <option value="all">All Space</option>
          <option value="high">Highsec</option>
          <option value="low">Lowsec</option>
          <option value="null">Nullsec</option>
          <option value="wh">Wormhole</option>
        </select>

        <div className="relative flex-1 min-w-[160px]">
          <Search className="w-3.5 h-3.5 text-eve-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter system, region, sig..."
            className="w-full border border-eve-border bg-eve-bg pl-8 pr-7 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {destFeedback && (
        <div
          role="status"
          aria-live="polite"
          className={`border px-3 py-1.5 text-xs ${
            destFeedback.isError
              ? 'border-eve-danger/60 bg-eve-danger/10 text-eve-danger'
              : 'border-eve-accent bg-eve-accent-muted text-eve-accent'
          }`}
        >
          {destFeedback.text}
        </div>
      )}

      {error && (
        <div className="border border-eve-danger bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="photon-panel flex-1 overflow-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 bg-eve-panel text-eve-muted uppercase text-[10px] border-b border-eve-border">
            <tr>
              <SortableHeader label="Hub" field="sourceSystem" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <th className="py-2 px-3">Out / In Sig</th>
              <SortableHeader label="WH Type" field="whType" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <SortableHeader label="Max Ship" field="maxShipSize" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <SortableHeader label="System" field="inSystemName" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <SortableHeader label="Region / Class" field="inRegionName" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <SortableHeader label={`Jumps (${originName})`} field="jumpsFromOrigin" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <SortableHeader label="Jita" field="jumpsFromJita" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <SortableHeader label="Posted" field="createdAt" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <SortableHeader label="TTL" field="remainingHours" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <th className="py-2 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-eve-border">
            {loading && connections.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-10 text-center text-eve-muted">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-eve-accent" />
                  Loading EVE-Scout signatures...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={11} className="py-8 text-center text-eve-muted">
                  No matching wormhole connections found.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.id} className="hover:bg-eve-elevated">
                  <td className="py-2 px-3">
                    <span
                      className={`border px-1.5 py-0.5 text-[10px] font-medium ${
                        c.sourceSystem === 'Turnur'
                          ? 'border-eve-warning bg-amber-500/20 text-amber-300'
                          : 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      }`}
                    >
                      {c.sourceSystem}
                    </span>
                  </td>
                  <td className="py-2 px-3 num-mono text-eve-text whitespace-nowrap">
                    {c.outSignature} ↔ {c.inSignature}
                  </td>
                  <td className="py-2 px-3 num-mono text-eve-text">{c.whType}</td>
                  <td className="py-2 px-3 capitalize text-eve-text">{c.maxShipSize}</td>
                  <td className="py-2 px-3 whitespace-nowrap">
                    <span className="text-eve-text font-medium">{c.inSystemName}</span>{' '}
                    {c.security !== null && (
                      <span className={`num-mono text-[11px] ${getSecurityColorClass(c.security)}`}>
                        {c.security.toFixed(1)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-3 text-eve-muted">
                    {c.inRegionName || c.inSystemClass.toUpperCase()}
                  </td>
                  <td className="py-2 px-3 text-right num-mono text-eve-accent">
                    {c.jumpsFromOrigin !== null ? c.jumpsFromOrigin : '-'}
                  </td>
                  <td className="py-2 px-3 text-right num-mono text-eve-muted">
                    {c.jumpsFromJita !== null ? c.jumpsFromJita : '-'}
                  </td>
                  <td
                    className="py-2 px-3 text-right text-eve-muted whitespace-nowrap"
                    title={c.createdAt ? formatDate(c.createdAt, settings?.dateFormat, true) : undefined}
                  >
                    {formatAge(c.createdAt)}
                  </td>
                  <td
                    className="py-2 px-3 text-right num-mono text-eve-text whitespace-nowrap"
                    title="Time To Live (estimated remaining hours before wormhole collapses)"
                  >
                    {c.remainingHours.toFixed(1)}h
                  </td>
                  <td className="py-2 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void window.eveLens.clipboard.writeText(`${c.outSignature} ${c.inSystemName}`)}
                        className="p-1 text-eve-muted hover:bg-eve-elevated hover:text-eve-text"
                        title="Copy signature & system"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSetDestination(c.inSystemId, c.inSystemName)}
                        className="border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent hover:text-eve-accent inline-flex items-center gap-1"
                        title={
                          effectivePilotName
                            ? `Set Autopilot Destination for ${effectivePilotName}`
                            : 'Set Autopilot Destination'
                        }
                      >
                        <Navigation className="w-3 h-3" />
                        Set Dest
                      </button>
                    </div>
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
