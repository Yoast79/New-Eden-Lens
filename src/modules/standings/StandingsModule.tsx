import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Globe,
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
import { EveIcon } from '@/core/components/EveIcon';

type ScopeTab = 'all' | 'character' | 'corporation' | 'alliance' | 'manual';
type StandingTier = 'all' | 'excellent' | 'good' | 'neutral' | 'bad' | 'terrible';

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

export function StandingsModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [overview, setOverview] = useState<StandingsOverviewDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [scopeTab, setScopeTab] = useState<ScopeTab>('all');
  const [selectedOwnerId, setSelectedOwnerId] = useState<number | 'all'>('all');
  const [tierFilter, setTierFilter] = useState<StandingTier>('all');
  const [search, setSearch] = useState('');

  // Add / Write Standing modal
  const [addOpen, setAddOpen] = useState(false);
  const [targetName, setTargetName] = useState('');
  const [standingVal, setStandingVal] = useState('-10');
  const [writeToGame, setWriteToGame] = useState(false);
  const [writeCharId, setWriteCharId] = useState<number>(
    activeCharacterId ?? characters[0]?.characterId ?? 0
  );
  const [sourceLabel, setSourceLabel] = useState('Personal');
  const [notesInput, setNotesInput] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit Note modal
  const [editingEntry, setEditingEntry] = useState<StandingEntryDto | null>(null);
  const [editNoteText, setEditNoteText] = useState('');

  useEffect(() => {
    if (activeCharacterId && !writeCharId) {
      setWriteCharId(activeCharacterId);
    }
  }, [activeCharacterId, writeCharId]);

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

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (overview?.entries ?? []).filter((e) => {
      if (scopeTab !== 'all' && e.ownerKind !== scopeTab) return false;
      if (selectedOwnerId !== 'all' && e.ownerId !== selectedOwnerId) return false;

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
  }, [overview, scopeTab, selectedOwnerId, tierFilter, search]);

  const handleSaveStanding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const res = await window.eveLens.standings.writeStanding({
        writeToGame,
        characterId: writeToGame ? writeCharId : null,
        targetName: targetName.trim(),
        standing: Number(standingVal),
        sourceLabel: sourceLabel.trim() || 'In-App',
        notes: notesInput.trim()
      });
      setOverview(res);
      setAddOpen(false);
      setTargetName('');
      setNotesInput('');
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
        await window.eveLens.intel.upsertManualStanding({
          targetName: editingEntry.targetName,
          standing: editingEntry.standing,
          sourceLabel: editingEntry.ownerName,
          notes: editNoteText.trim()
        });
      } else if (editingEntry.targetId) {
        await window.eveLens.standings.saveNote(editingEntry.targetId, editNoteText.trim());
      }
      setEditingEntry(null);
      await loadStandings(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save note');
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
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
                { id: 'all', label: 'All', icon: Users },
                { id: 'character', label: 'Characters', icon: User },
                { id: 'corporation', label: 'Corporations', icon: Building2 },
                { id: 'alliance', label: 'Alliances', icon: Globe },
                { id: 'manual', label: 'In-App', icon: Shield }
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
              setWriteCharId(activeCharacterId ?? characters[0]?.characterId ?? 0);
              setAddOpen(true);
            }}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Set Standing
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadStandings(true)}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text hover:border-eve-accent disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Sync Standings
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger/60 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      <div className="photon-panel flex flex-wrap items-center gap-2 px-4 py-2 text-xs">
        {scopeTab === 'character' && (overview?.characters.length ?? 0) > 0 && (
          <select
            value={selectedOwnerId === 'all' ? 'all' : String(selectedOwnerId)}
            onChange={(e) =>
              setSelectedOwnerId(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="all">All Registered Characters</option>
            {overview?.characters.map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.characterName}
              </option>
            ))}
          </select>
        )}

        {scopeTab === 'corporation' && (overview?.corporations.length ?? 0) > 0 && (
          <select
            value={selectedOwnerId === 'all' ? 'all' : String(selectedOwnerId)}
            onChange={(e) =>
              setSelectedOwnerId(e.target.value === 'all' ? 'all' : Number(e.target.value))
            }
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            <option value="all">All Corporations</option>
            {overview?.corporations.map((c) => (
              <option key={c.corporationId} value={c.corporationId}>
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
            <option value="all">All Alliances</option>
            {overview?.alliances.map((a) => (
              <option key={a.allianceId} value={a.allianceId}>
                {a.allianceName}
              </option>
            ))}
          </select>
        )}

        <select
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value as StandingTier)}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
        >
          <option value="all">All Standings ({overview?.entries.length ?? 0})</option>
          <option value="excellent">Excellent (+5 to +10)</option>
          <option value="good">Good (+0.1 to +4.9)</option>
          <option value="neutral">Neutral (0)</option>
          <option value="bad">Bad (-0.1 to -4.9)</option>
          <option value="terrible">Terrible (-5 to -10)</option>
        </select>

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
                <th className="px-3 py-2">Target</th>
                <th className="px-3 py-2">Standing</th>
                <th className="px-3 py-2">Set By</th>
                <th className="px-3 py-2">Game Labels &amp; Notes</th>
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
                        ) : null}
                        <div>
                          <div className="font-semibold text-eve-text">{entry.targetName}</div>
                          <div className="text-[10px] uppercase text-eve-muted">{entry.targetType}</div>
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
                            onClick={() => void handleDeleteEntry(entry)}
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
      {addOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                Set Standing
              </span>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveStanding(e)} className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">
                  Target (Pilot / Corp / Alliance Name) *
                </span>
                <input
                  type="text"
                  required
                  value={targetName}
                  onChange={(e) => setTargetName(e.target.value)}
                  placeholder="Exact character, corporation, or alliance name..."
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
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
                    {characters.map((c) => (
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
          </div>
        </div>
      )}

      {/* Edit Note Modal */}
      {editingEntry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-sm space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                Note: {editingEntry.targetName}
              </span>
              <button
                type="button"
                onClick={() => setEditingEntry(null)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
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
                Save Note
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
