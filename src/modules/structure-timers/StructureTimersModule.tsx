import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Clock,
  Fuel,
  Navigation,
  Plus,
  RefreshCw,
  ShieldAlert,
  Pencil,
  Trash2
} from 'lucide-react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import type { StructureTimerRow } from '@shared/types/modules-data';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';
import { ModalShell } from '@/core/components/ModalShell';

const CUSTOM_STRUCTURE_TYPES = [
  'Astrahus',
  'Fortizar',
  'Keepstar',
  'Athanor',
  'Tatara',
  'Raitaru',
  'Azbel',
  'Sotiyo',
  'Metenox Moon Drill',
  'Ansiblex Jump Gate',
  'Orbital Skyhook',
  'Mobile Depot',
  'Customs Office (POCO)',
  'Control Tower (POS)',
  'Sovereignty Hub',
  'War HQ'
] as const;

const CUSTOM_TIMER_TYPES = [
  { value: 'Shield', label: 'Shield' },
  { value: 'Armor', label: 'Armor' },
  { value: 'Hull', label: 'Hull' },
  { value: 'Anchoring', label: 'Anchoring' },
  { value: 'War', label: 'War / Mutual' }
] as const;

type StructuresTab = 'my-structures' | 'custom-timers';

function formatCountdown(targetMs: number | null, nowMs: number): string {
  if (!targetMs) return '-';
  const diff = targetMs - nowMs;
  if (diff <= 0) return 'EXPIRED';
  const sec = Math.floor(diff / 1000);
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${d}d ${h}h ${m}m ${s}s`;
}

export function StructureTimersModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [destCharId, setDestCharId] = useSyncedPilot();
  const [activeTab, setActiveTab] = useState<StructuresTab>('my-structures');
  const [structures, setStructures] = useState<StructureTimerRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [structSortBy, setStructSortBy] = useState<'name' | 'typeName' | 'systemName' | 'state' | 'fuelExpires'>('name');
  const [structSortDir, setStructSortDir] = useState<SortDirection>('asc');
  const [customSortBy, setCustomSortBy] = useState<'structureName' | 'systemName' | 'timerType' | 'targetTime'>('targetTime');
  const [customSortDir, setCustomSortDir] = useState<SortDirection>('asc');

  const handleStructSort = (field: 'name' | 'typeName' | 'systemName' | 'state' | 'fuelExpires') => {
    if (structSortBy === field) setStructSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setStructSortBy(field);
      setStructSortDir('asc');
    }
  };

  const handleCustomSort = (field: 'structureName' | 'systemName' | 'timerType' | 'targetTime') => {
    if (customSortBy === field) setCustomSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setCustomSortBy(field);
      setCustomSortDir('asc');
    }
  };
  const notifiedAttacksRef = useRef(new Set<string>());
  const [lpFilter, setLpFilter] = useState<{ corpIds: number[]; itemName: string } | null>(() => {
    try {
      const raw = window.localStorage.getItem('nel:structuresLpFilter');
      return raw ? (JSON.parse(raw) as { corpIds: number[]; itemName: string }) : null;
    } catch {
      return null;
    }
  });
  const [lpStations, setLpStations] = useState<
    Array<{
      stationId: number;
      stationName: string;
      solarSystemId: number;
      solarSystemName: string;
      security: number;
      corporationId: number;
    }>
  >([]);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ corpIds: number[]; itemName: string }>).detail;
      if (detail?.corpIds?.length) setLpFilter(detail);
    };
    window.addEventListener('eveLens:openStructuresForLp', onOpen);
    return () => window.removeEventListener('eveLens:openStructuresForLp', onOpen);
  }, []);

  useEffect(() => {
    if (!lpFilter?.corpIds?.length) {
      setLpStations([]);
      return;
    }
    void window.eveLens.sde
      .getStationsByCorps(lpFilter.corpIds)
      .then((rows) => setLpStations(rows))
      .catch(() => setLpStations([]));
  }, [lpFilter]);

  // Manual war-target / custom timer form
  const [name, setName] = useState('');
  const [structureType, setStructureType] = useState('Astrahus');
  const [sysQuery, setSysQuery] = useState('');
  const [sysHits, setSysHits] = useState<SolarSystemRow[]>([]);
  const [selectedSystem, setSelectedSystem] = useState<SolarSystemRow | null>(null);
  const [timerKind, setTimerKind] = useState('Armor');
  const [expiresInput, setExpiresInput] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const list = await window.eveLens.structures.list(activeCharacterId);
      setStructures(list);
      for (const st of list) {
        if (st.source === 'esi' && st.isUnderAttack && !notifiedAttacksRef.current.has(st.id)) {
          notifiedAttacksRef.current.add(st.id);
          void window.eveLens.app.notify(
            `Structure Alert: ${st.name}`,
            `${st.structureType} in ${st.solarSystemName} is ${st.state.replace(/_/g, ' ')}!`
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [activeCharacterId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (sysQuery.length < 2) {
      setSysHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const hits = await window.eveLens.sde.searchSystems(sysQuery, 8);
      if (!cancelled) setSysHits(hits);
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [sysQuery]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const [editingTimer, setEditingTimer] = useState<{
    manualId: number;
    name: string;
    structureType: string;
    solarSystemId: number;
    solarSystemName: string;
    timerKind: string;
    expiresInput: string;
  } | null>(null);

  const handleEditManual = (s: (typeof structures)[number]) => {
    if (!s.manualId) return;
    let expiresInput = '';
    if (s.expiresAt) {
      const d = new Date(s.expiresAt);
      const pad = (n: number) => String(n).padStart(2, '0');
      expiresInput = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    const normalizedKind =
      s.timerKind && CUSTOM_TIMER_TYPES.some((t) => t.value === s.timerKind)
        ? s.timerKind
        : s.state === 'shield_vulnerable'
          ? 'Shield'
          : s.state === 'hull_reinforce'
            ? 'Hull'
            : 'Armor';
    setEditingTimer({
      manualId: s.manualId,
      name: s.name,
      structureType: s.structureType,
      solarSystemId: s.solarSystemId,
      solarSystemName: s.solarSystemName,
      timerKind: normalizedKind,
      expiresInput
    });
  };

  const handleSaveEditManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTimer || !editingTimer.name.trim() || !editingTimer.expiresInput) return;
    const expiresAt = Date.parse(editingTimer.expiresInput);
    if (!Number.isFinite(expiresAt)) return;

    await window.eveLens.structures.addManual({
      name: editingTimer.name.trim(),
      structureType: editingTimer.structureType,
      solarSystemId: editingTimer.solarSystemId,
      timerKind: editingTimer.timerKind,
      expiresAt
    });
    await window.eveLens.structures.deleteManual(editingTimer.manualId);
    setEditingTimer(null);
    await load();
  };

  const handleAddManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !selectedSystem || !expiresInput) return;
    const expiresAt = Date.parse(expiresInput);
    if (!Number.isFinite(expiresAt)) return;

    await window.eveLens.structures.addManual({
      name: name.trim(),
      structureType,
      solarSystemId: selectedSystem.solarSystemId,
      timerKind,
      expiresAt
    });
    setName('');
    setExpiresInput('');
    await load();
  };

  const effectiveCharId = resolveTargetPilotId(destCharId, activeCharacterId, characters);
  const effectivePilotName = getPilotName(effectiveCharId, characters);

  const handleSetDest = async (solarSystemId: number, systemName: string) => {
    if (!effectiveCharId) {
      setStatusMsg('Link or select a pilot first to set autopilot destination.');
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(effectiveCharId, solarSystemId, true, false);
      setStatusMsg(formatAutopilotStatus('destination', systemName, effectivePilotName));
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to set destination');
    }
  };

  const myStructures = structures.filter((s) => s.source === 'esi');
  const customTimers = structures.filter((s) => s.source === 'manual');
  const attackedStructures = myStructures.filter((s) => s.isUnderAttack);
  const lowFuelStructures = myStructures.filter((s) => s.isLowFuel);

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      {/* Header + Tabs */}
      {lpFilter && (
        <div className="photon-panel flex max-h-60 flex-col gap-2 border border-eve-accent/50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-eve-accent">
              LP Store Stations for &ldquo;{lpFilter.itemName}&rdquo; ({lpStations.length} stations)
            </span>
            <button
              type="button"
              onClick={() => {
                window.localStorage.removeItem('nel:structuresLpFilter');
                setLpFilter(null);
                setLpStations([]);
              }}
              className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-muted hover:text-eve-text"
            >
              Clear Filter
            </button>
          </div>
          <div className="overflow-y-auto">
            {lpStations.length === 0 ? (
              <div className="py-2 text-xs text-eve-muted">No NPC stations found for these corporations.</div>
            ) : (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-3">
                {lpStations.map((st) => (
                  <div
                    key={st.stationId}
                    className="flex items-center justify-between border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-eve-text" title={st.stationName}>
                      {st.stationName}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] text-eve-accent">
                      {st.solarSystemName} ({st.security.toFixed(1)})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Building2 className="h-4 w-4 text-eve-accent" />
            Structures
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveTab('my-structures')}
              className={`border px-2.5 py-1 text-xs font-semibold ${
                activeTab === 'my-structures'
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              My Structures ({myStructures.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('custom-timers')}
              className={`inline-flex items-center gap-1 border px-2.5 py-1 text-xs font-semibold ${
                activeTab === 'custom-timers'
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              <Clock className="h-3 w-3" />
              Custom Timers ({customTimers.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {statusMsg && (
            <span role="status" aria-live="polite" className="text-xs text-eve-accent">
              {statusMsg}
            </span>
          )}
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setDestCharId}
            label="Autopilot"
          />
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Structures
          </button>
        </div>
      </div>

      {/* Attack & Low Fuel Warnings */}
      {(attackedStructures.length > 0 || lowFuelStructures.length > 0) && (
        <div className="space-y-1.5">
          {attackedStructures.length > 0 && (
            <div className="flex items-center gap-2 border border-eve-danger/60 bg-eve-danger/15 px-3 py-2 text-xs text-eve-danger">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span className="font-semibold">
                STRUCTURE UNDER ATTACK / REINFORCED ({attackedStructures.length}):
              </span>
              <span className="truncate">
                {attackedStructures
                  .map((s) => `${s.name} (${s.solarSystemName} - ${s.state.replace(/_/g, ' ')})`)
                  .join(', ')}
              </span>
            </div>
          )}
          {lowFuelStructures.length > 0 && (
            <div className="flex items-center gap-2 border border-eve-warning/60 bg-eve-warning/10 px-3 py-2 text-xs text-eve-warning">
              <Fuel className="h-4 w-4 shrink-0" />
              <span className="font-semibold">
                LOW FUEL WARNING (&lt;7 days) ({lowFuelStructures.length}):
              </span>
              <span className="truncate">
                {lowFuelStructures
                  .map((s) => `${s.name} (${formatCountdown(s.fuelExpiresAt, nowMs)})`)
                  .join(', ')}
              </span>
            </div>
          )}
        </div>
      )}

      {activeTab === 'my-structures' ? (
        <div className="photon-panel flex min-h-0 flex-1 flex-col">
          <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
            <span>Corporation Owned Structures ({myStructures.length})</span>
            <span className="text-[10px] font-normal normal-case text-eve-muted">
              Requires Station Manager / Director role for ESI corp structure access
            </span>
          </div>
          <div className="flex-1 overflow-auto">
            {myStructures.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
                No corporation structures found for the active character. Ensure your character has corp structure permissions and click Sync Structures.
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                  <tr className="border-b border-eve-border">
                    <SortableHeader label="Structure" field="name" activeField={structSortBy} direction={structSortDir} onSort={handleStructSort} />
                    <th className="px-3 py-2">Owner</th>
                    <SortableHeader label="Type" field="typeName" activeField={structSortBy} direction={structSortDir} onSort={handleStructSort} />
                    <SortableHeader label="System" field="systemName" activeField={structSortBy} direction={structSortDir} onSort={handleStructSort} />
                    <SortableHeader label="State & Reinforce" field="state" activeField={structSortBy} direction={structSortDir} onSort={handleStructSort} />
                    <th className="px-3 py-2">Timer</th>
                    <SortableHeader label="Fuel Monitor" field="fuelExpires" activeField={structSortBy} direction={structSortDir} onSort={handleStructSort} />
                    <th className="px-3 py-2">Services</th>
                    <th className="px-3 py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border/50">
                  {[...myStructures].sort((a, b) => {
                    const dir = structSortDir === 'asc' ? 1 : -1;
                    if (structSortBy === 'typeName') return a.structureType.localeCompare(b.structureType) * dir;
                    if (structSortBy === 'systemName') return a.solarSystemName.localeCompare(b.solarSystemName) * dir;
                    if (structSortBy === 'state') return a.state.localeCompare(b.state) * dir;
                    if (structSortBy === 'fuelExpires') return ((a.fuelExpiresAt ?? Number.MAX_SAFE_INTEGER) - (b.fuelExpiresAt ?? Number.MAX_SAFE_INTEGER)) * dir;
                    return a.name.localeCompare(b.name) * dir;
                  }).map((s) => (
                    <tr
                      key={s.id}
                      className={`hover:bg-eve-elevated/50 ${s.isUnderAttack ? 'bg-eve-danger/5' : ''}`}
                    >
                      <td className="px-3 py-2 font-semibold text-eve-text">
                        <div className="flex items-center gap-2">
                          {s.isUnderAttack && (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-eve-danger" />
                          )}
                          <span>{s.name}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-eve-muted">{s.corporationName ?? 'My Corp'}</td>
                      <td className="px-3 py-2 text-eve-muted">{s.structureType}</td>
                      <td className="px-3 py-2 text-eve-text">{s.solarSystemName}</td>
                      <td className="px-3 py-2">
                        <div
                          className={`text-[11px] font-semibold uppercase ${
                            s.isUnderAttack ? 'text-eve-danger' : 'text-eve-accent'
                          }`}
                        >
                          {s.state.replace(/_/g, ' ')}
                        </div>
                        {s.reinforceHour !== undefined && (
                          <div className="text-[10px] text-eve-muted">
                            RF: {String(s.reinforceHour).padStart(2, '0')}:00 EVE
                          </div>
                        )}
                      </td>
                      <td className="num-mono px-3 py-2 font-semibold text-eve-text">
                        {formatCountdown(s.expiresAt, nowMs)}
                      </td>
                      <td className="num-mono px-3 py-2">
                        {s.fuelExpiresAt ? (
                          <span
                            className={`inline-flex items-center gap-1 ${
                              s.isLowFuel ? 'font-semibold text-eve-warning' : 'text-eve-success'
                            }`}
                          >
                            <Fuel className="h-3 w-3" />
                            {formatCountdown(s.fuelExpiresAt, nowMs)}
                          </span>
                        ) : (
                          <span className="text-eve-muted">Low Power / No Fuel</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex max-w-[220px] flex-wrap gap-1">
                          {(s.services ?? []).length === 0 ? (
                            <span className="text-[10px] text-eve-muted">None</span>
                          ) : (
                            (s.services ?? []).map((svc) => (
                              <span
                                key={svc.name}
                                className={`border px-1 py-0 text-[9px] ${
                                  svc.state === 'online'
                                    ? 'border-eve-accent/40 bg-eve-bg text-eve-accent'
                                    : 'border-eve-border bg-eve-bg text-eve-muted line-through'
                                }`}
                              >
                                {svc.name}
                              </span>
                            ))
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSetDest(s.solarSystemId, s.solarSystemName)}
                          title={
                            effectivePilotName
                              ? `Set destination for ${effectivePilotName}`
                              : 'Set destination'
                          }
                          className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] text-eve-accent hover:bg-eve-accent/25"
                        >
                          <Navigation className="h-3 w-3" />
                          Set Dest
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Add Manual War / Custom Timer */}
          <form
            onSubmit={(e) => void handleAddManual(e)}
            className="photon-panel relative z-30 flex flex-wrap items-end gap-2 p-3 text-xs"
          >
            <label className="space-y-1">
              <span className="text-[10px] uppercase text-eve-muted">Structure / Target Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Hostile Fortizar"
                className="w-44 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>

            <label className="space-y-1">
              <span className="text-[10px] uppercase text-eve-muted">Hull Type</span>
              <select
                value={structureType}
                onChange={(e) => setStructureType(e.target.value)}
                className="border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
              >
                {CUSTOM_STRUCTURE_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>

            <div className="relative space-y-1">
              <span className="text-[10px] uppercase text-eve-muted">System</span>
              <input
                type="text"
                value={sysQuery}
                onChange={(e) => setSysQuery(e.target.value)}
                placeholder="System name..."
                className="w-36 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
              {sysHits.length > 0 && (
                <div className="photon-panel absolute left-0 right-0 top-full z-30 max-h-40 overflow-y-auto shadow-xl">
                  {sysHits.map((s) => (
                    <button
                      key={s.solarSystemId}
                      type="button"
                      onClick={() => {
                        setSelectedSystem(s);
                        setSysQuery(s.solarSystemName);
                        setSysHits([]);
                      }}
                      className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                    >
                      {s.solarSystemName}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <label className="space-y-1">
              <span className="text-[10px] uppercase text-eve-muted">Timer Type</span>
              <select
                value={timerKind}
                onChange={(e) => setTimerKind(e.target.value)}
                className="border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
              >
                <option value="Shield">Shield</option>
                <option value="Armor">Armor</option>
                <option value="Hull">Hull</option>
                <option value="Anchoring">Anchoring</option>
                <option value="War">War / Mutual</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[10px] uppercase text-eve-muted">Timer Exit (Local)</span>
              <input
                type="datetime-local"
                value={expiresInput}
                onChange={(e) => setExpiresInput(e.target.value)}
                className="border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
              />
            </label>

            <button
              type="submit"
              disabled={!name.trim() || !selectedSystem || !expiresInput}
              className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 font-semibold text-eve-accent disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Custom Timer
            </button>
          </form>

          {/* Custom Timers Table */}
          <div className="photon-panel flex min-h-0 flex-1 flex-col">
            <div className="photon-header px-3 py-2 text-xs font-semibold uppercase tracking-wider">
              Custom &amp; War Timers ({customTimers.length})
            </div>
            <div className="flex-1 overflow-auto">
              {customTimers.length === 0 ? (
                <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
                  No custom timers added yet. Add a war or structure timer above.
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                    <tr className="border-b border-eve-border">
                      <SortableHeader label="Target" field="structureName" activeField={customSortBy} direction={customSortDir} onSort={handleCustomSort} />
                      <th className="px-3 py-2">Type</th>
                      <SortableHeader label="Location" field="systemName" activeField={customSortBy} direction={customSortDir} onSort={handleCustomSort} />
                      <SortableHeader label="Timer Type" field="timerType" activeField={customSortBy} direction={customSortDir} onSort={handleCustomSort} />
                      <SortableHeader label="Countdown" field="targetTime" activeField={customSortBy} direction={customSortDir} onSort={handleCustomSort} />
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-eve-border/50">
                    {[...customTimers].sort((a, b) => {
                      const dir = customSortDir === 'asc' ? 1 : -1;
                      if (customSortBy === 'systemName') return a.solarSystemName.localeCompare(b.solarSystemName) * dir;
                      if (customSortBy === 'timerType') return a.timerKind.localeCompare(b.timerKind) * dir;
                      if (customSortBy === 'targetTime') return ((a.expiresAt ?? Number.MAX_SAFE_INTEGER) - (b.expiresAt ?? Number.MAX_SAFE_INTEGER)) * dir;
                      return a.name.localeCompare(b.name) * dir;
                    }).map((s) => (
                      <tr key={s.id} className="hover:bg-eve-elevated/50">
                        <td className="px-3 py-2 font-semibold text-eve-text">{s.name}</td>
                        <td className="px-3 py-2 text-eve-muted">{s.structureType}</td>
                        <td className="px-3 py-2 text-eve-text">{s.solarSystemName}</td>
                        <td className="px-3 py-2 font-semibold uppercase text-[11px] text-eve-accent">
                          {s.timerKind}
                        </td>
                        <td className="num-mono px-3 py-2 font-semibold text-eve-text">
                          {formatCountdown(s.expiresAt, nowMs)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSetDest(s.solarSystemId, s.solarSystemName)}
                              title={
                                effectivePilotName
                                  ? `Set destination for ${effectivePilotName}`
                                  : 'Set destination'
                              }
                              className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] text-eve-accent hover:bg-eve-accent/25"
                            >
                              <Navigation className="h-3 w-3" />
                              Set Dest
                            </button>
                            {s.manualId && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleEditManual(s)}
                                  className="border border-eve-border p-1 text-eve-muted hover:text-eve-accent"
                                  title="Edit timer"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(s.manualId!)}
                                  className="border border-eve-border p-1 text-eve-muted hover:text-eve-danger"
                                  title="Delete timer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      {editingTimer && (
        <ModalShell
          onClose={() => setEditingTimer(null)}
          title={`Edit Custom Timer (${editingTimer.solarSystemName})`}
          maxWidthClass="max-w-md"
          bodyClassName="p-4"
        >
          <form
            onSubmit={(e) => void handleSaveEditManual(e)}
            className="space-y-3"
          >
            <div className="space-y-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Structure / Target Name</span>
                <input
                  type="text"
                  value={editingTimer.name}
                  onChange={(e) => setEditingTimer({ ...editingTimer, name: e.target.value })}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  required
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Hull Type</span>
                  <select
                    value={editingTimer.structureType}
                    onChange={(e) => setEditingTimer({ ...editingTimer, structureType: e.target.value })}
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    {!CUSTOM_STRUCTURE_TYPES.includes(
                      editingTimer.structureType as (typeof CUSTOM_STRUCTURE_TYPES)[number]
                    ) && (
                      <option value={editingTimer.structureType}>{editingTimer.structureType}</option>
                    )}
                    {CUSTOM_STRUCTURE_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Timer Type</span>
                  <select
                    value={editingTimer.timerKind}
                    onChange={(e) =>
                      setEditingTimer({
                        ...editingTimer,
                        timerKind: e.target.value
                      })
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    {CUSTOM_TIMER_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Timer Exit (Local)</span>
                <input
                  type="datetime-local"
                  value={editingTimer.expiresInput}
                  onChange={(e) => setEditingTimer({ ...editingTimer, expiresInput: e.target.value })}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  required
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingTimer(null)}
                className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
              >
                Save Changes
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      <ConfirmModal
        open={confirmDeleteId !== null}
        title="Delete Custom Timer"
        onCancel={() => setConfirmDeleteId(null)}
        onConfirm={async () => {
          if (confirmDeleteId !== null) {
            await window.eveLens.structures.deleteManual(confirmDeleteId);
            await load();
          }
          setConfirmDeleteId(null);
        }}
      />
    </div>
  );
}
