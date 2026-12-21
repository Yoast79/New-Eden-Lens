import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Check, ClipboardPaste, Copy, Link2, Pencil, Plus, Trash2, Users } from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type { FleetCompositionDto, FleetMemberDto, SavedFittingRow } from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useAccounts } from '@/core/contexts/AccountContext';

const FLEET_ROLES = [
  'FC',
  'DPS',
  'Logi',
  'Tackle',
  'Bridger',
  'Miner',
  'Salvager',
  'Booster',
  'Scout',
  'Cyno',
  'Hauler',
  'α Alpha',
  'Ω Omega'
] as const;

function getFleetLabelClass(label: string): string {
  switch (label.trim().toLowerCase()) {
    case 'dps':
      return 'border-red-500 bg-red-600/80 text-white';
    case 'fc':
      return 'border-purple-500 bg-purple-600/80 text-white';
    case 'logi':
      return 'border-sky-300 bg-sky-300 text-slate-950';
    case 'tackle':
      return 'border-orange-400 bg-orange-500 text-slate-950';
    case 'bridger':
      return 'border-slate-600 bg-black text-slate-100';
    case 'miner':
      return 'border-cyan-300 bg-cyan-400 text-slate-950';
    case 'salvager':
      return 'border-indigo-400 bg-indigo-500 text-white';
    case 'booster':
      return 'border-emerald-400 bg-emerald-600 text-white';
    case 'scout':
      return 'border-blue-700 bg-blue-900 text-blue-100';
    case 'cyno':
      return 'border-zinc-500 bg-zinc-700 text-zinc-100';
    case 'hauler':
      return 'border-indigo-700 bg-indigo-950 text-indigo-100';
    case 'α alpha':
    case 'alpha':
      return 'border-amber-600 bg-amber-700 text-white';
    case 'ω omega':
    case 'omega':
      return 'border-yellow-300 bg-yellow-400 text-slate-950';
    default:
      return 'border-pink-400 bg-pink-500 text-slate-950';
  }
}

export function FleetPlannerModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [selectedCharId, setSelectedCharId] = useState<number | null>(activeCharacterId);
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
  const [fleets, setFleets] = useState<FleetCompositionDto[]>([]);
  const [selectedFleetId, setSelectedFleetId] = useState<number | null>(null);
  const [savedFits, setSavedFits] = useState<SavedFittingRow[]>([]);

  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  // Add member form
  const [addMode, setAddMode] = useState<'saved' | 'eft'>('saved');
  const [selectedFitId, setSelectedFitId] = useState<string>('');
  const [eftText, setEftText] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['DPS']);
  const [customRole, setCustomRole] = useState('');
  const [sortBy, setSortBy] = useState<'shipName' | 'roleLabel' | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [labelFilter, setLabelFilter] = useState<string>('all');
  const [quantity, setQuantity] = useState('5');
  const [notes, setNotes] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<{ kind: 'fleet' | 'member'; id: number } | null>(null);

  // Modals & copy feedback
  const [editingFleet, setEditingFleet] = useState<{ id: number; name: string; description: string } | null>(null);
  const [editingMember, setEditingMember] = useState<{
    id: number;
    fitName: string;
    shipName: string;
    roles: string[];
    quantity: number;
    notes: string;
  } | null>(null);
  const [viewingMember, setViewingMember] = useState<FleetMemberDto | null>(null);
  const [copiedKind, setCopiedKind] = useState<'ships' | 'links' | null>(null);
  const [fleetImportMsg, setFleetImportMsg] = useState<string | null>(null);
  const [importingFleet, setImportingFleet] = useState(false);

  const handleImportCurrentFleet = async () => {
    if (!activeFleet || effectiveCharId === null) return;
    setImportingFleet(true);
    setFleetImportMsg(null);
    try {
      const res = await window.eveLens.nav.getFleetLocations(effectiveCharId);
      if (res.error) {
        setFleetImportMsg(res.error);
        return;
      }
      if (res.members.length === 0) {
        setFleetImportMsg('No fleet members found.');
        return;
      }
      const grouped = new Map<number, { shipName: string; count: number; isFc: boolean }>();
      for (const m of res.members) {
        const cur = grouped.get(m.shipTypeId);
        const isFc = m.role === 'fleet_commander' || m.role === 'wing_commander' || m.role === 'squad_commander';
        if (cur) {
          cur.count += 1;
          if (isFc) cur.isFc = true;
        } else {
          grouped.set(m.shipTypeId, { shipName: m.shipName, count: 1, isFc });
        }
      }
      let updated = fleets;
      for (const [shipTypeId, info] of grouped.entries()) {
        updated = await window.eveLens.fleets.addMember({
          fleetId: activeFleet.id,
          fittingId: null,
          shipTypeId,
          fitName: info.shipName,
          roleLabel: info.isFc ? 'FC' : 'DPS',
          quantity: info.count,
          notes: 'Imported from live ESI fleet'
        });
      }
      setFleets(updated);
    } finally {
      setImportingFleet(false);
    }
  };

  const refresh = useCallback(async () => {
    const [fleetList, fitsList] = await Promise.all([
      window.eveLens.fleets.list(),
      window.eveLens.fitting.list(effectiveCharId)
    ]);
    setFleets(fleetList);
    setSavedFits(fitsList);
    if (fleetList.length > 0 && selectedFleetId === null) {
      setSelectedFleetId(fleetList[0].id);
    }
    if (
      fitsList.length > 0 &&
      (!selectedFitId || !fitsList.some((f) => String(f.id) === selectedFitId))
    ) {
      setSelectedFitId(String(fitsList[0].id));
    } else if (fitsList.length === 0 && selectedFitId) {
      setSelectedFitId('');
    }
  }, [effectiveCharId, selectedFleetId, selectedFitId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const activeFleet = fleets.find((f) => f.id === selectedFleetId) ?? null;

  const handleCreateFleet = async (e: React.FormEvent) => {
    e.preventDefault();
    const updated = await window.eveLens.fleets.create(newName.trim(), newDesc.trim());
    setFleets(updated);
    if (updated[0]) setSelectedFleetId(updated[0].id);
    setNewName('');
    setNewDesc('');
  };

  const toggleRole = (role: string, list: string[], setter: (next: string[]) => void) => {
    if (list.includes(role)) {
      if (list.length > 1) setter(list.filter((r) => r !== role));
    } else {
      setter([...list, role]);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeFleet) return;
    const rolesList = customRole.trim()
      ? [...selectedRoles, ...customRole.split(',').map((r) => r.trim()).filter(Boolean)]
      : selectedRoles;
    const roleLabel = Array.from(new Set(rolesList)).join(', ');
    if (addMode === 'saved') {
      const fit = savedFits.find((f) => String(f.id) === selectedFitId);
      if (!fit) return;
      const updated = await window.eveLens.fleets.addMember({
        fleetId: activeFleet.id,
        fittingId: fit.id,
        shipTypeId: fit.shipTypeId,
        fitName: fit.name,
        roleLabel,
        quantity: Number(quantity) || 1,
        notes: notes.trim()
      });
      setFleets(updated);
      setNotes('');
    } else {
      if (!eftText.trim()) return;
      const parsed = await window.eveLens.fitting.parseEft(eftText);
      if (!parsed || !parsed.shipName) return;
      const hits = await window.eveLens.sde.searchTypes(parsed.shipName, 10);
      const hull = hits.find((h) => h.typeName.toLowerCase() === parsed.shipName.toLowerCase()) ?? hits[0];
      if (!hull) return;
      const updated = await window.eveLens.fleets.addMember({
        fleetId: activeFleet.id,
        fittingId: null,
        shipTypeId: hull.typeId,
        fitName: parsed.fitName || hull.typeName,
        roleLabel,
        quantity: Number(quantity) || 1,
        notes: notes.trim()
      });
      setFleets(updated);
      setEftText('');
      setNotes('');
    }
  };

  const copyFleetShips = () => {
    if (!activeFleet || activeFleet.members.length === 0) return;
    const text = `${activeFleet.name}: ${activeFleet.members
      .map((m) => `${m.quantity}x ${m.shipName} (${m.roleLabel})`)
      .join(', ')}`;
    void window.eveLens.clipboard.writeText(text);
    setCopiedKind('ships');
    setTimeout(() => setCopiedKind(null), 1500);
  };

  const copyFleetChatlinks = () => {
    if (!activeFleet || activeFleet.members.length === 0) return;
    const text = activeFleet.members
      .map((m) => `<url=showinfo:${m.shipTypeId}>${m.shipName}</url> x${m.quantity} (${m.roleLabel})`)
      .join(' | ');
    void window.eveLens.clipboard.writeText(text);
    setCopiedKind('links');
    setTimeout(() => setCopiedKind(null), 1500);
  };

  const totalPilots = activeFleet?.members.reduce((s, m) => s + m.quantity, 0) ?? 0;

  return (
    <div className="flex h-full flex-col gap-3 p-4 overflow-hidden">
      {/* Create Fleet Bar */}
      <form
        onSubmit={(e) => void handleCreateFleet(e)}
        className="photon-panel flex flex-wrap items-center gap-2 p-3 text-xs"
      >
        <Users className="h-4 w-4 text-eve-accent" />
        <input
          type="text"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New Fleet Name (e.g. Shield Fleet, Moon Mining)..."
          className="w-60 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
        />
        <input
          type="text"
          value={newDesc}
          onChange={(e) => setNewDesc(e.target.value)}
          placeholder="Description / Doctrine notes..."
          className="flex-1 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 font-semibold text-eve-accent"
        >
          <Plus className="h-3.5 w-3.5" />
          Create Fleet
        </button>
        <div className="ml-auto">
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setSelectedCharId}
            label="Pilot"
          />
        </div>
      </form>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Left: Fleet List */}
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-4">
          <div className="photon-header px-3 py-2 text-xs font-semibold uppercase tracking-wider">
            Fleet Compositions ({fleets.length})
          </div>
          <div className="flex-1 divide-y divide-eve-border/50 overflow-y-auto p-2">
            {fleets.length === 0 ? (
              <div className="p-6 text-center text-xs text-eve-muted">
                Create a fleet composition above to start assigning saved ship fits and roles.
              </div>
            ) : (
              fleets.map((f) => (
                <div
                  key={f.id}
                  className={`flex items-center justify-between px-2.5 py-2 text-xs ${
                    f.id === selectedFleetId ? 'bg-eve-accent-muted' : 'hover:bg-eve-elevated'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedFleetId(f.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-eve-text">{f.name}</div>
                    {f.description && (
                      <div className="truncate text-[10px] text-eve-muted">{f.description}</div>
                    )}
                  </button>
                  <div className="ml-2 flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setEditingFleet({ id: f.id, name: f.name, description: f.description })}
                      className="p-1 text-eve-muted hover:text-eve-accent"
                      title="Edit fleet name & info"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const updated = await window.eveLens.fleets.duplicate(f.id);
                        setFleets(updated);
                        if (updated[0]) setSelectedFleetId(updated[0].id);
                      }}
                      className="p-1 text-eve-muted hover:text-eve-accent"
                      title="Duplicate fleet"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ kind: 'fleet', id: f.id })}
                      className="p-1 text-eve-muted hover:text-eve-danger"
                      title="Delete fleet"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Active Fleet Members */}
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-8">
          <div className="photon-header flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs font-semibold uppercase tracking-wider">
            <span>
              {activeFleet ? `${activeFleet.name} - ${totalPilots} Pilots` : 'Select a Fleet'}
            </span>
            {activeFleet && (
              <div className="flex items-center gap-1.5 font-normal normal-case">
                {effectiveCharId !== null && (
                  <button
                    type="button"
                    disabled={importingFleet}
                    onClick={() => void handleImportCurrentFleet()}
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:border-eve-accent/60 hover:text-eve-text disabled:opacity-40"
                    title="Import live fleet composition from ESI (requires Fleet Boss)"
                  >
                    <Users className="h-3 w-3" />
                    {importingFleet ? 'Importing...' : 'Import Current Fleet'}
                  </button>
                )}
                {activeFleet.members.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={copyFleetShips}
                      className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] text-eve-muted hover:border-eve-accent/60 hover:text-eve-text"
                      title="Copy plain text ship summary for chat"
                    >
                      {copiedKind === 'ships' ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      {copiedKind === 'ships' ? 'Copied' : 'Copy Ships'}
                    </button>
                    <button
                      type="button"
                      onClick={copyFleetChatlinks}
                      className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                      title="Copy rich EVE links for notepad or fleet MOTD"
                    >
                      {copiedKind === 'links' ? <Check className="h-3 w-3 text-emerald-400" /> : <Link2 className="h-3 w-3" />}
                      {copiedKind === 'links' ? 'Copied' : 'Copy Chatlinks'}
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {fleetImportMsg && (
            <div className="border-b border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] text-amber-300">
              {fleetImportMsg}
            </div>
          )}

          {activeFleet && (
            <form
              onSubmit={(e) => void handleAddMember(e)}
              className="space-y-2 border-b border-eve-border bg-eve-bg/50 p-2.5 text-xs"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex border border-eve-border bg-eve-panel text-[10px] font-semibold uppercase">
                  <button
                    type="button"
                    onClick={() => setAddMode('saved')}
                    className={`px-2 py-1 ${addMode === 'saved' ? 'bg-eve-accent-muted text-eve-accent' : 'text-eve-muted hover:text-eve-text'}`}
                  >
                    Saved Fit
                  </button>
                  <button
                    type="button"
                    onClick={() => setAddMode('eft')}
                    className={`inline-flex items-center gap-1 px-2 py-1 ${addMode === 'eft' ? 'bg-eve-accent-muted text-eve-accent' : 'text-eve-muted hover:text-eve-text'}`}
                  >
                    <ClipboardPaste className="h-3 w-3" />
                    Paste EFT
                  </button>
                </div>

                {addMode === 'saved' ? (
                  <select
                    value={selectedFitId}
                    onChange={(e) => setSelectedFitId(e.target.value)}
                    className="min-w-[180px] flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  >
                    {savedFits.length === 0 ? (
                      <option value="">Save a fit in Ship Fitter or use Paste EFT</option>
                    ) : (
                      savedFits.map((fit) => (
                        <option key={fit.id} value={fit.id}>
                          {fit.name} ({fit.shipName})
                        </option>
                      ))
                    )}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={eftText}
                    onChange={(e) => setEftText(e.target.value)}
                    placeholder="Paste EFT fitting block here (e.g. [Ferox, Fleet])..."
                    className="min-w-[200px] flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  />
                )}

                <input
                  type="number"
                  min={1}
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className="num-mono w-16 border border-eve-border bg-eve-panel px-2 py-1 text-center text-xs text-eve-text"
                  title="Target ship count"
                />

                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Label notes..."
                  className="w-36 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                />

                <button
                  type="submit"
                  disabled={addMode === 'saved' ? savedFits.length === 0 : !eftText.trim()}
                  className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 font-semibold text-eve-accent disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Fit
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[10px] uppercase text-eve-muted">Labels:</span>
                {FLEET_ROLES.map((r) => {
                  const active = selectedRoles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => toggleRole(r, selectedRoles, setSelectedRoles)}
                      className={`border px-1.5 py-0.5 text-[10px] font-semibold ${
                        active
                          ? getFleetLabelClass(r)
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
                <input
                  type="text"
                  value={customRole}
                  onChange={(e) => setCustomRole(e.target.value)}
                  placeholder="custom"
                  className="w-24 border border-eve-border bg-eve-panel px-1.5 py-0.5 text-[10px] text-eve-text outline-none focus:border-eve-accent"
                />
              </div>
            </form>
          )}

          <div className="flex-1 overflow-auto">
            {activeFleet && activeFleet.members.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-3 py-1.5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] uppercase text-eve-muted">Filter Label:</span>
                  <select
                    value={labelFilter}
                    onChange={(e) => setLabelFilter(e.target.value)}
                    className="border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                  >
                    <option value="all">All Labels</option>
                    {Array.from(
                      new Set([
                        ...FLEET_ROLES,
                        ...activeFleet.members.flatMap((m) =>
                          m.roleLabel
                            .split(',')
                            .map((r) => r.trim())
                            .filter(Boolean)
                        )
                      ])
                    ).map((lbl) => (
                      <option key={lbl} value={lbl}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            {!activeFleet || activeFleet.members.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
                Add saved ship fittings above and assign fleet labels (FC, DPS, Logi, Alpha, Omega, etc.).
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                  <tr className="border-b border-eve-border">
                    <th className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (sortBy === 'shipName') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          else {
                            setSortBy('shipName');
                            setSortDir('asc');
                          }
                        }}
                        className="inline-flex items-center gap-1 hover:text-eve-accent"
                      >
                        Ship / Fit
                        <ArrowUpDown className="h-3 w-3" />
                        {sortBy === 'shipName' && (sortDir === 'asc' ? '↑' : '↓')}
                      </button>
                    </th>
                    <th className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (sortBy === 'roleLabel') setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
                          else {
                            setSortBy('roleLabel');
                            setSortDir('asc');
                          }
                        }}
                        className="inline-flex items-center gap-1 hover:text-eve-accent"
                      >
                        Label
                        <ArrowUpDown className="h-3 w-3" />
                        {sortBy === 'roleLabel' && (sortDir === 'asc' ? '↑' : '↓')}
                      </button>
                    </th>
                    <th className="px-3 py-2 text-right">Count</th>
                    <th className="px-3 py-2">Notes</th>
                    <th className="px-3 py-2 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border/50">
                  {activeFleet.members
                    .filter((m) => {
                      if (labelFilter === 'all') return true;
                      return m.roleLabel
                        .split(',')
                        .map((r) => r.trim())
                        .includes(labelFilter);
                    })
                    .slice()
                    .sort((a, b) => {
                      if (!sortBy) return 0;
                      const mult = sortDir === 'asc' ? 1 : -1;
                      if (sortBy === 'shipName') return a.shipName.localeCompare(b.shipName) * mult;
                      return a.roleLabel.localeCompare(b.roleLabel) * mult;
                    })
                    .map((m) => (
                    <tr key={m.id} className="hover:bg-eve-elevated/50">
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setViewingMember(m)}
                          className="flex items-center gap-2 text-left hover:text-eve-accent"
                          title="Click to view ship fit"
                        >
                          <EveIcon path={`types/${m.shipTypeId}/icon?size=64`} size={24} alt={m.shipName} />
                          <div>
                            <div className="font-semibold text-eve-text hover:text-eve-accent">{m.fitName}</div>
                            <div className="text-[10px] text-eve-muted">{m.shipName}</div>
                          </div>
                        </button>
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {m.roleLabel
                            .split(',')
                            .map((r) => r.trim())
                            .filter(Boolean)
                            .map((r) => (
                              <span
                                key={r}
                                className={`border px-2 py-0.5 text-[10px] font-bold uppercase ${getFleetLabelClass(r)}`}
                              >
                                {r}
                              </span>
                            ))}
                        </div>
                      </td>
                      <td className="num-mono px-3 py-2 text-right font-bold text-eve-text">
                        x{m.quantity}
                      </td>
                      <td className="px-3 py-2 text-eve-muted">{m.notes || '-'}</td>
                      <td className="px-3 py-2 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingMember({
                                id: m.id,
                                fitName: m.fitName,
                                shipName: m.shipName,
                                roles: m.roleLabel
                                  .split(',')
                                  .map((r) => r.trim())
                                  .filter(Boolean),
                                quantity: m.quantity,
                                notes: m.notes
                              })
                            }
                            className="p-1 text-eve-muted hover:text-eve-accent"
                            title="Edit ship label & count"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete({ kind: 'member', id: m.id })}
                            className="p-1 text-eve-muted hover:text-eve-danger"
                            title="Remove ship"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {editingFleet && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setFleets(await window.eveLens.fleets.update(editingFleet.id, editingFleet.name, editingFleet.description));
              setEditingFleet(null);
            }}
            className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
              <span>Edit Fleet</span>
              <button type="button" onClick={() => setEditingFleet(null)} className="text-eve-muted hover:text-eve-text">
                ×
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Fleet Name</span>
              <input
                type="text"
                value={editingFleet.name}
                onChange={(e) => setEditingFleet({ ...editingFleet, name: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Description / Info</span>
              <input
                type="text"
                value={editingFleet.description}
                onChange={(e) => setEditingFleet({ ...editingFleet, description: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingFleet(null)}
                className="border border-eve-border px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {editingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setFleets(
                await window.eveLens.fleets.updateMember(editingMember.id, {
                  fitName: editingMember.fitName,
                  roleLabel: editingMember.roles.join(', ') || 'DPS',
                  quantity: editingMember.quantity,
                  notes: editingMember.notes
                })
              );
              setEditingMember(null);
            }}
            className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
              <span>Edit {editingMember.shipName}</span>
              <button type="button" onClick={() => setEditingMember(null)} className="text-eve-muted hover:text-eve-text">
                ×
              </button>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Fit Name</span>
              <input
                type="text"
                value={editingMember.fitName}
                onChange={(e) => setEditingMember({ ...editingMember, fitName: e.target.value })}
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
              />
            </label>
            <div className="space-y-1 text-xs">
              <span className="text-[10px] uppercase text-eve-muted">Roles</span>
              <div className="flex flex-wrap gap-1">
                {FLEET_ROLES.map((r) => {
                  const active = editingMember.roles.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        toggleRole(r, editingMember.roles, (next) =>
                          setEditingMember({ ...editingMember, roles: next })
                        )
                      }
                      className={`border px-1.5 py-0.5 text-[10px] font-semibold ${
                        active
                          ? getFleetLabelClass(r)
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {r}
                    </button>
                  );
                })}
                <input
                  type="text"
                  value={editingMember.roles.filter((r) => !(FLEET_ROLES as readonly string[]).includes(r)).join(', ')}
                  onChange={(e) => {
                    const presetRoles = editingMember.roles.filter((r) => (FLEET_ROLES as readonly string[]).includes(r));
                    const custom = e.target.value.split(',').map((r) => r.trim()).filter(Boolean);
                    setEditingMember({ ...editingMember, roles: [...presetRoles, ...custom] });
                  }}
                  placeholder="custom"
                  className="w-24 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text outline-none focus:border-eve-accent"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Count</span>
                <input
                  type="number"
                  min={1}
                  value={editingMember.quantity}
                  onChange={(e) => setEditingMember({ ...editingMember, quantity: Math.max(1, Number(e.target.value) || 1) })}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Notes</span>
                <input
                  type="text"
                  value={editingMember.notes}
                  onChange={(e) => setEditingMember({ ...editingMember, notes: e.target.value })}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="border border-eve-border px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Save
              </button>
            </div>
          </form>
        </div>
      )}

      {viewingMember && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onClick={() => setViewingMember(null)}>
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <div className="flex items-center gap-2">
                <EveIcon path={`types/${viewingMember.shipTypeId}/icon?size=64`} size={24} alt={viewingMember.shipName} />
                <div>
                  <div className="text-xs font-semibold text-eve-text">{viewingMember.fitName}</div>
                  <div className="text-[10px] text-eve-muted">{viewingMember.shipName} · x{viewingMember.quantity} · {viewingMember.roleLabel}</div>
                </div>
              </div>
              <button type="button" onClick={() => setViewingMember(null)} className="text-eve-muted hover:text-eve-text">
                ×
              </button>
            </div>
            {(() => {
              const saved = viewingMember.fittingId ? savedFits.find((f) => f.id === viewingMember.fittingId) : null;
              if (!saved || saved.items.length === 0) {
                return (
                  <div className="py-4 text-center text-xs text-eve-muted">
                    {viewingMember.notes ? `Notes: ${viewingMember.notes}` : 'No saved module list attached to this entry.'}
                  </div>
                );
              }
              return (
                <div className="max-h-64 space-y-1 overflow-y-auto text-xs">
                  {saved.items.map((it, idx) => (
                    <div key={idx} className="flex justify-between border-b border-eve-border/30 py-1">
                      <span className="text-eve-text">{it.typeName}</span>
                      <span className="num-mono text-eve-muted uppercase">{it.slot} x{it.quantity}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDelete !== null}
        title={confirmDelete?.kind === 'fleet' ? 'Delete Fleet Composition' : 'Remove Ship from Fleet'}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          if (confirmDelete.kind === 'fleet') {
            const updated = await window.eveLens.fleets.delete(confirmDelete.id);
            setFleets(updated);
            if (selectedFleetId === confirmDelete.id) setSelectedFleetId(updated[0]?.id ?? null);
          } else {
            setFleets(await window.eveLens.fleets.removeMember(confirmDelete.id));
          }
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}

