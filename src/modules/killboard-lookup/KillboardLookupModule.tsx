import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  History,
  Loader2,
  Plus,
  Search,
  ShieldAlert,
  Skull,
  Swords,
  User,
  X
} from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type {
  HistoricalKillEntityKind,
  HistoricalKillboardResultDto
} from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { useTheme } from '@/core/contexts/ThemeContext';
import { formatDate, formatIsk, getSecurityColorClass } from '@/core/utils/format';

const KIND_OPTIONS: Array<{ value: HistoricalKillEntityKind; label: string }> = [
  { value: 'character', label: 'Character' },
  { value: 'corporation', label: 'Corporation' },
  { value: 'alliance', label: 'Alliance' },
  { value: 'ship_type', label: 'Ship Type' },
  { value: 'solar_system', label: 'Solar System' }
];

const PAGE_SIZE_OPTIONS = [25, 50, 100, 200] as const;

interface KillboardLookupProps extends ModuleProps {
  initialTarget?: {
    kind: HistoricalKillEntityKind;
    id: number;
    name?: string;
    nonce: number;
  } | null;
}

export function KillboardLookupModule({ activeCharacterId, initialTarget }: KillboardLookupProps) {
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
  const { settings } = useTheme();
  const [kind, setKind] = useState<HistoricalKillEntityKind>('character');
  const [query, setQuery] = useState('');
  const [candidates, setCandidates] = useState<Array<{ id: number; name: string }>>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);
  const [addedToTracker, setAddedToTracker] = useState(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const [selectedEntity, setSelectedEntity] = useState<{
    kind: HistoricalKillEntityKind;
    id: number;
    name: string;
  } | null>(null);
  const [mode, setMode] = useState<'all' | 'kills' | 'losses'>('all');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(50);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<HistoricalKillboardResultDto | null>(null);
  type LookupSortField = 'killmailTime' | 'victimShipName' | 'victim' | 'finalBlow' | 'solarSystemName' | 'totalValue';
  const [sortField, setSortField] = useState<LookupSortField>('killmailTime');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const handleSort = (field: LookupSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'killmailTime' || field === 'totalValue' ? 'desc' : 'asc');
    }
  };

  const sortedKills = useMemo(() => {
    const kills = result?.kills ?? [];
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...kills].sort((a, b) => {
      switch (sortField) {
        case 'victimShipName':
          return a.victimShipName.localeCompare(b.victimShipName) * dir;
        case 'victim':
          return (a.victimCharacterName ?? a.victimCorporationName ?? '').localeCompare(
            b.victimCharacterName ?? b.victimCorporationName ?? ''
          ) * dir;
        case 'finalBlow':
          return (a.finalBlowName ?? '').localeCompare(b.finalBlowName ?? '') * dir;
        case 'solarSystemName':
          return a.solarSystemName.localeCompare(b.solarSystemName) * dir;
        case 'totalValue':
          return (a.totalValue - b.totalValue) * dir;
        case 'killmailTime':
        default:
          return (a.killmailTime - b.killmailTime) * dir;
      }
    });
  }, [result, sortField, sortDir]);

  const loadSeqRef = useRef(0);
  const searchSeqRef = useRef(0);

  const loadEntity = useCallback(
    async (
      entityKind: HistoricalKillEntityKind,
      entityId: number,
      fetchMode: 'all' | 'kills' | 'losses',
      targetPage = 1,
      targetPageSize = pageSize
    ) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const data = await window.eveLens.killboard.lookupEntity(
          entityKind,
          entityId,
          fetchMode,
          targetPage,
          targetPageSize
        );
        if (seq !== loadSeqRef.current) return;
        setResult(data);
        setPage(data.page);
        setSelectedEntity({ kind: entityKind, id: entityId, name: data.entityName });
      } catch (err) {
        if (seq === loadSeqRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to load zKillboard history.');
        }
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [pageSize]
  );

  const runSearch = useCallback(
    async (q: string, targetKind: HistoricalKillEntityKind) => {
      const seq = ++searchSeqRef.current;
      const trimmed = q.trim();
      if (trimmed.length < 2) {
        setCandidates([]);
        return;
      }
      setSearching(true);
      try {
        if (targetKind === 'ship_type') {
          const hits = await window.eveLens.sde.searchTypes(trimmed, 12);
          if (seq !== searchSeqRef.current) return;
          setCandidates(hits.map((h) => ({ id: h.typeId, name: h.typeName })));
          setDropdownOpen(hits.length > 0);
        } else if (targetKind === 'solar_system') {
          const hits = await window.eveLens.sde.searchSystems(trimmed, 12);
          if (seq !== searchSeqRef.current) return;
          setCandidates(hits.map((h) => ({ id: h.solarSystemId, name: h.solarSystemName })));
          setDropdownOpen(hits.length > 0);
        } else {
          const hits = await window.eveLens.killboard.resolveEntityNames(targetKind, trimmed);
          if (seq !== searchSeqRef.current) return;
          const sliced = hits.slice(0, 12);
          setCandidates(sliced);
          setDropdownOpen(sliced.length > 0);
        }
      } catch {
        // ignore transient autocomplete error
      } finally {
        if (seq === searchSeqRef.current) {
          setSearching(false);
        }
      }
    },
    []
  );

  // Lazy debounced search as user types
  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setCandidates([]);
      return;
    }
    const timer = setTimeout(() => {
      void runSearch(trimmed, kind);
    }, 250);
    return () => clearTimeout(timer);
  }, [query, kind, runSearch]);

  useEffect(() => {
    if (!initialTarget) return;
    setKind(initialTarget.kind);
    if (initialTarget.name) setQuery(initialTarget.name);
    setDropdownOpen(false);
    setAddedToTracker(false);
    void loadEntity(initialTarget.kind, initialTarget.id, mode, 1, pageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTarget?.nonce]);

  const handleAddToTracker = async () => {
    if (!result) return;
    await window.eveLens.killboard.saveGroup({
      name: `Watch: ${result.entityName}`,
      description: `Added from Killboard Lookup (${result.entityKind})`,
      originSystemId: null,
      maxJumps: null,
      roleFilter: 'both',
      secFilter: 'all',
      activityFilter: 'all',
      entityMatchMode: 'any',
      minIsk: 0,
      audioAlert: false,
      desktopNotify: false,
      enabled: true,
      rules: [
        {
          matchKind: result.entityKind,
          targetId: result.entityId,
          targetName: result.entityName
        }
      ]
    });
    setAddedToTracker(true);
    setTimeout(() => setAddedToTracker(false), 3000);
  };

  const handleModeChange = (nextMode: 'all' | 'kills' | 'losses') => {
    setMode(nextMode);
    if (selectedEntity) {
      void loadEntity(selectedEntity.kind, selectedEntity.id, nextMode, 1, pageSize);
    }
  };

  const handlePageSizeChange = (nextSize: number) => {
    setPageSize(nextSize);
    if (selectedEntity) {
      void loadEntity(selectedEntity.kind, selectedEntity.id, mode, 1, nextSize);
    }
  };

  const zkbTypeSegment = (k: HistoricalKillEntityKind) => {
    if (k === 'ship_type') return 'ship';
    if (k === 'solar_system') return 'system';
    return k;
  };

  const renderEntityIcon = (k: HistoricalKillEntityKind, id: number, size = 40) => {
    if (k === 'character') return <EveIcon path={`characters/${id}/portrait?size=64`} size={size} />;
    if (k === 'corporation') return <EveIcon path={`corporations/${id}/logo?size=64`} size={size} />;
    if (k === 'alliance') return <EveIcon path={`alliances/${id}/logo?size=64`} size={size} />;
    if (k === 'ship_type') return <EveIcon path={`types/${id}/icon?size=64`} size={size} />;
    return <History className="w-8 h-8 text-eve-accent" />;
  };

  return (
    <div className="flex flex-col h-full gap-3 p-4 overflow-hidden">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
            <History className="h-4 w-4 text-eve-accent" />
            Historical Killboard Lookup
          </div>
          <p className="mt-0.5 text-[11px] text-eve-muted">
            Lazy-search any pilot, corporation, alliance, ship hull, or solar system to inspect zKillboard history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setSelectedCharId}
            label="Pilot"
          />
          {effectiveCharId && (
            <button
              type="button"
              onClick={() => {
                setKind('character');
                void loadEntity('character', effectiveCharId, mode, 1, pageSize);
              }}
              className="inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-text hover:border-eve-accent"
            >
              <User className="h-3.5 w-3.5 text-eve-accent" />
              {selectedPilotName ? `Load ${selectedPilotName}` : 'Load Pilot'}
            </button>
          )}
        </div>
      </div>

      {/* Search Bar */}
      <div className="photon-panel flex flex-wrap items-center gap-2 p-2.5">
        <select
          value={kind}
          onChange={(e) => {
            setKind(e.target.value as HistoricalKillEntityKind);
            setCandidates([]);
          }}
          className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
        >
          {KIND_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>

        <div ref={searchBoxRef} className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-eve-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onFocus={() => {
              if (candidates.length > 0) setDropdownOpen(true);
            }}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                if (candidates.length > 0) {
                  setDropdownOpen(false);
                  void loadEntity(kind, candidates[0].id, mode, 1, pageSize);
                } else {
                  void runSearch(query, kind);
                }
              } else if (e.key === 'Escape') {
                setDropdownOpen(false);
              }
            }}
            placeholder={`Type ${KIND_OPTIONS.find((o) => o.value === kind)?.label.toLowerCase()} name (e.g. sam)...`}
            className="w-full border border-eve-border bg-eve-bg pl-8 pr-7 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCandidates([]);
                setDropdownOpen(false);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {dropdownOpen && candidates.length > 0 && (
            <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-60 overflow-y-auto border border-eve-border-strong bg-eve-panel shadow-2xl">
              {candidates.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setDropdownOpen(false);
                    setQuery(c.name);
                    void loadEntity(kind, c.id, mode, 1, pageSize);
                  }}
                  className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-eve-elevated ${
                    selectedEntity?.id === c.id && selectedEntity?.kind === kind
                      ? 'bg-eve-accent-muted text-eve-accent'
                      : 'text-eve-text'
                  }`}
                >
                  <span className="truncate">{c.name}</span>
                  <span className="ml-2 num-mono text-[10px] text-eve-muted">#{c.id}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => void runSearch(query, kind)}
          disabled={searching || query.trim().length < 2}
          className="inline-flex items-center gap-1.5 border border-eve-accent bg-eve-accent-muted px-3.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-elevated disabled:opacity-50"
        >
          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          Search
        </button>

        <div className="flex items-center divide-x divide-eve-border border border-eve-border ml-auto">
          {(['all', 'kills', 'losses'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => handleModeChange(m)}
              className={`px-2.5 py-1 text-xs capitalize transition-colors ${
                mode === m ? 'bg-eve-accent-muted text-eve-accent font-semibold' : 'bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && (
        <div className="flex-1 flex items-center justify-center text-eve-muted text-xs gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-eve-accent" />
          Fetching zKillboard stats &amp; hydrating killmails...
        </div>
      )}

      {!loading && result && (
        <div className="flex-1 flex flex-col gap-3 min-h-0 overflow-hidden">
          {/* Entity Header & Stats */}
          <div className="photon-panel p-3 flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3 min-w-[200px]">
              {renderEntityIcon(result.entityKind, result.entityId, 44)}
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-eve-text">{result.entityName}</span>
                  <button
                    type="button"
                    onClick={() =>
                      void window.eveLens.app.openExternal(
                        `https://zkillboard.com/${zkbTypeSegment(result.entityKind)}/${result.entityId}/`
                      )
                    }
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-muted hover:border-eve-accent hover:text-eve-accent"
                    title="Open on zKillboard in default browser"
                  >
                    <ExternalLink className="w-3 h-3" />
                    zKillboard
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddToTracker()}
                    className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-medium ${
                      addedToTracker
                        ? 'border-eve-success bg-emerald-500/20 text-eve-success'
                        : 'border-eve-accent bg-eve-accent-muted text-eve-accent hover:bg-eve-elevated'
                    }`}
                    title="Add this entity as a Tracker Group in Live Killboard"
                  >
                    {addedToTracker ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    {addedToTracker ? 'Added to Tracker' : 'Add to Tracker'}
                  </button>
                </div>
                <span className="text-[11px] uppercase tracking-wider text-eve-muted">
                  {KIND_OPTIONS.find((o) => o.value === result.entityKind)?.label} #{result.entityId}
                </span>
              </div>
            </div>

            {result.stats && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 flex-1">
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">Destroyed</div>
                  <div className="num-mono text-xs font-semibold text-eve-success">
                    {result.stats.shipsDestroyed.toLocaleString()}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">Lost</div>
                  <div className="num-mono text-xs font-semibold text-eve-danger">
                    {result.stats.shipsLost.toLocaleString()}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">ISK Killed</div>
                  <div className="num-mono text-xs font-semibold text-emerald-300">
                    {formatIsk(result.stats.iskDestroyed)}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">ISK Lost</div>
                  <div className="num-mono text-xs font-semibold text-rose-300">
                    {formatIsk(result.stats.iskLost)}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">Danger</div>
                  <div className="num-mono text-xs font-semibold text-eve-warning">
                    {result.stats.dangerRatio !== null ? `${result.stats.dangerRatio}%` : '-'}
                  </div>
                </div>
                <div className="border border-eve-border bg-eve-bg px-2.5 py-1.5">
                  <div className="text-[10px] text-eve-muted uppercase">Solo Kills</div>
                  <div className="num-mono text-xs font-semibold text-eve-accent">
                    {result.stats.soloKills.toLocaleString()}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Killmails Table */}
          <div className="photon-panel flex-1 overflow-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-eve-panel text-eve-muted uppercase text-[10px] border-b border-eve-border">
                <tr>
                  <SortableHeader label="Time" field="killmailTime" activeField={sortField} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Victim Ship" field="victimShipName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Victim" field="victim" activeField={sortField} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Final Blow" field="finalBlow" activeField={sortField} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="System" field="solarSystemName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Value" field="totalValue" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                  <th className="py-2 px-3 text-right">zKB</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-eve-border">
                {sortedKills.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-eve-muted">
                      No killmails returned on this page.
                    </td>
                  </tr>
                ) : (
                  sortedKills.map((k) => {
                    const isLoss =
                      (result.entityKind === 'character' && k.victimCharacterId === result.entityId) ||
                      (result.entityKind === 'corporation' && k.victimCorporationId === result.entityId) ||
                      (result.entityKind === 'alliance' && k.victimAllianceId === result.entityId);
                    return (
                      <tr
                        key={k.killmailId}
                        className={
                          isLoss
                            ? 'bg-rose-950/35 hover:bg-rose-950/55 border-l-2 border-l-rose-500/80'
                            : 'bg-emerald-950/25 hover:bg-emerald-950/45 border-l-2 border-l-emerald-500/80'
                        }
                      >
                        <td className="py-2 px-3 text-eve-muted whitespace-nowrap num-mono text-[11px]">
                          {formatDate(k.killmailTime, settings?.dateFormat, true)}
                        </td>
                        <td className="py-2 px-3">
                          <div className="flex items-center gap-2">
                            <EveIcon path={`types/${k.victimShipTypeId}/icon?size=64`} size={24} alt={k.victimShipName} />
                            <div>
                              <div className="text-eve-text font-medium flex items-center gap-1.5">
                                {isLoss ? (
                                  <Skull className="w-3 h-3 text-rose-400 shrink-0" />
                                ) : (
                                  <Swords className="w-3 h-3 text-emerald-400 shrink-0" />
                                )}
                                {k.victimShipName}
                              </div>
                              <div className="flex items-center gap-1 mt-0.5">
                                {k.isSolo && (
                                  <span className="border border-eve-accent bg-eve-accent-muted px-1 py-0.5 text-eve-accent text-[9px]">
                                    SOLO
                                  </span>
                                )}
                                {k.isNpc && (
                                  <span className="border border-eve-warning bg-amber-500/20 px-1 py-0.5 text-amber-300 text-[9px]">
                                    NPC
                                  </span>
                                )}
                                {k.isAwox && (
                                  <span className="border border-eve-danger bg-rose-500/20 px-1 py-0.5 text-rose-300 text-[9px]">
                                    AWOX
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-3">
                          <div className="text-eve-text">
                            {k.victimCharacterName ?? k.victimCorporationName ?? 'Unknown'}
                          </div>
                          {k.victimCorporationName && (
                            <div className="text-[10px] text-eve-muted">{k.victimCorporationName}</div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          <div className="text-eve-text">{k.finalBlowName ?? 'Unknown'}</div>
                          <div className="text-[10px] text-eve-muted">
                            {k.finalBlowShipName ?? 'Unknown Ship'} ({k.attackerCount} inv)
                          </div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="text-eve-text">{k.solarSystemName}</span>{' '}
                          <span className={`text-[11px] num-mono ${getSecurityColorClass(k.security)}`}>
                            {k.security.toFixed(1)}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right num-mono text-eve-warning whitespace-nowrap">
                          {formatIsk(k.totalValue)}
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void window.eveLens.app.openExternal(`https://zkillboard.com/kill/${k.killmailId}/`)
                            }
                            className="p-1 text-eve-muted hover:bg-eve-elevated hover:text-eve-accent"
                            title="Open killmail on zKillboard"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination Footer */}
          <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
            <div className="flex items-center gap-2 text-eve-muted">
              <span>Results per page:</span>
              <select
                value={pageSize}
                onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <span className="text-eve-muted">
                Showing {result.kills.length} items on page {page}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() =>
                  selectedEntity && void loadEntity(selectedEntity.kind, selectedEntity.id, mode, page - 1, pageSize)
                }
                className="border border-eve-border bg-eve-bg px-2.5 py-1 text-eve-text hover:border-eve-accent disabled:opacity-40 flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Previous
              </button>
              <span className="num-mono text-eve-text px-1">Page {page}</span>
              <button
                type="button"
                disabled={!result.hasMore || loading}
                onClick={() =>
                  selectedEntity && void loadEntity(selectedEntity.kind, selectedEntity.id, mode, page + 1, pageSize)
                }
                className="border border-eve-border bg-eve-bg px-2.5 py-1 text-eve-text hover:border-eve-accent disabled:opacity-40 flex items-center gap-1"
              >
                Next
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {!loading && !result && (
        <div className="photon-panel flex-1 flex flex-col items-center justify-center text-eve-muted gap-2 border-dashed">
          <ShieldAlert className="w-8 h-8 text-eve-muted" />
          <p className="text-xs">Start typing a character, corporation, alliance, ship, or solar system above.</p>
        </div>
      )}
    </div>
  );
}
