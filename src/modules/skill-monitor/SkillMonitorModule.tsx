import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Cpu,
  GraduationCap,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  X
} from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type { SkillMonitorDto } from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { EveSkillPips } from '@/core/components/EveSkillPips';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { useTheme } from '@/core/contexts/ThemeContext';
import { formatDate, formatSp } from '@/core/utils/format';

function formatCountdown(ms: number): string {
  if (ms <= 0) return 'Done';
  const totalSec = Math.floor(ms / 1000);
  const d = Math.floor(totalSec / 86400);
  const h = Math.floor((totalSec % 86400) / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (d > 0) return `${d}d ${h}h ${m}m ${s}s`;
  if (h > 0) return `${h}h ${m}m ${s}s`;
  return `${m}m ${s}s`;
}

export function SkillMonitorModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const { settings } = useTheme();
  const [selectedCharId, setSelectedCharId] = useSyncedPilot();
  useEffect(() => {
    if (selectedCharId === null && (activeCharacterId !== null || characters.length > 0)) {
      setSelectedCharId(activeCharacterId ?? characters[0]?.characterId ?? null);
    }
  }, [activeCharacterId, characters, selectedCharId]);
  const effectiveCharId = selectedCharId ?? activeCharacterId ?? characters[0]?.characterId ?? null;
  const [data, setData] = useState<SkillMonitorDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [tab, setTab] = useState<'queue' | 'skills'>('queue');
  const [filterMode, setFilterMode] = useState<'all' | 'trained' | 'untrained' | 'level5' | 'training'>('trained');
  const [groupFilter, setGroupFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  type SkillSortField = 'skillName' | 'groupName' | 'rank' | 'trainedLevel' | 'skillpointsInSkill';
  const [sortField, setSortField] = useState<SkillSortField>('skillName');
  const [sortDir, setSortDir] = useState<SortDirection>('asc');

  const handleSort = (field: SkillSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'skillName' || field === 'groupName' ? 'asc' : 'desc');
    }
  };

  const loadMonitor = useCallback(async () => {
    if (!effectiveCharId) {
      setData(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await window.eveLens.skills.getSkillMonitor(effectiveCharId);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load skill monitor.');
    } finally {
      setLoading(false);
    }
  }, [effectiveCharId]);

  useEffect(() => {
    void loadMonitor();
  }, [loadMonitor]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const activeSkill = useMemo(() => {
    if (!data || data.queue.length === 0) return null;
    return data.queue.find((q) => !q.finishDate || Date.parse(q.finishDate) > nowMs) ?? data.queue[0];
  }, [data, nowMs]);

  const queueEndMs = useMemo(() => {
    if (!data || data.queue.length === 0) return null;
    let maxMs = 0;
    for (const q of data.queue) {
      if (q.finishDate) {
        const ms = Date.parse(q.finishDate);
        if (ms > maxMs) maxMs = ms;
      }
    }
    return maxMs > 0 ? maxMs : null;
  }, [data]);

  const groups = useMemo(() => {
    if (!data) return [];
    return Array.from(new Set(data.skills.map((s) => s.groupName))).sort();
  }, [data]);

  const filteredSkills = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.skills.filter((s) => {
      if (filterMode === 'trained' && s.trainedLevel === 0) return false;
      if (filterMode === 'untrained' && s.trainedLevel > 0) return false;
      if (filterMode === 'level5' && s.trainedLevel < 5) return false;
      if (filterMode === 'training' && !s.isTraining) return false;
      if (groupFilter !== 'all' && s.groupName !== groupFilter) return false;
      if (q && !s.skillName.toLowerCase().includes(q) && !s.groupName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [data, filterMode, groupFilter, search]);

  const sortedSkills = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...filteredSkills].sort((a, b) => {
      switch (sortField) {
        case 'groupName':
          return a.groupName.localeCompare(b.groupName) * dir;
        case 'rank':
          return (a.rank - b.rank) * dir;
        case 'trainedLevel':
          return (a.trainedLevel - b.trainedLevel) * dir;
        case 'skillpointsInSkill':
          return (a.skillpointsInSkill - b.skillpointsInSkill) * dir;
        case 'skillName':
        default:
          return a.skillName.localeCompare(b.skillName) * dir;
      }
    });
  }, [filteredSkills, sortField, sortDir]);

  if (!effectiveCharId) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-xs text-eve-muted">
        Add a pilot in Account Management to monitor their trained skills, active queue, and implants.
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
            <GraduationCap className="h-4 w-4 text-eve-accent" />
            Skill Monitor
          </div>
          <p className="mt-0.5 text-[11px] text-eve-muted">
            Live skill queue countdown, trained &amp; untrained skill catalog, attributes, and active implants.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <PilotSelector
            characters={characters}
            value={effectiveCharId}
            onChange={setSelectedCharId}
            label="Pilot"
          />
          <button
            type="button"
            onClick={() => void loadMonitor()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-eve-accent bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-elevated disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Skills
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-eve-muted">
          <Loader2 className="h-4 w-4 animate-spin text-eve-accent" />
          Syncing skills, queue, attributes, and implants...
        </div>
      ) : data ? (
        <>
          {/* Top KPI & Implants Grid */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
            {/* Active Training Card */}
            <div className="photon-panel p-3 lg:col-span-5">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                  Active Training
                </span>
                <span className="num-mono text-[11px] text-eve-accent">
                  {formatSp(data.totalSp)}
                  {data.unallocatedSp > 0 && (
                    <span className="ml-2 text-eve-warning">
                      (+{data.unallocatedSp.toLocaleString()} unallocated)
                    </span>
                  )}
                </span>
              </div>
              {activeSkill ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-eve-text">
                      {activeSkill.skillName} {activeSkill.finishedLevel}
                    </span>
                    <span className="num-mono text-xs font-semibold text-eve-success">
                      {activeSkill.finishDate
                        ? formatCountdown(Date.parse(activeSkill.finishDate) - nowMs)
                        : 'Paused'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-eve-muted">
                    <span>
                      Finishes:{' '}
                      {activeSkill.finishDate
                        ? formatDate(activeSkill.finishDate, settings?.dateFormat, true)
                        : 'Queue Paused'}
                    </span>
                    {queueEndMs && (
                      <span>
                        Queue Total: {formatCountdown(queueEndMs - nowMs)} (
                        {data.queue.length} queued)
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="py-2 text-xs text-eve-warning">
                  No skill currently in training queue.
                </div>
              )}
            </div>

            {/* Attributes Card */}
            <div className="photon-panel p-3 lg:col-span-3">
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                <Cpu className="h-3.5 w-3.5 text-eve-accent" />
                Neural Attributes
              </div>
              <div className="grid grid-cols-5 gap-1 text-center text-xs">
                {[
                  ['INT', data.attributes.intelligence],
                  ['MEM', data.attributes.memory],
                  ['PER', data.attributes.perception],
                  ['WIL', data.attributes.willpower],
                  ['CHA', data.attributes.charisma]
                ].map(([lbl, val]) => (
                  <div key={String(lbl)} className="border border-eve-border bg-eve-bg py-1">
                    <div className="text-[9px] text-eve-muted">{lbl}</div>
                    <div className="num-mono font-semibold text-eve-accent">{val}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Active Implants Card */}
            <div className="photon-panel p-3 lg:col-span-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                <Sparkles className="h-3.5 w-3.5 text-eve-warning" />
                Active Implants ({data.implants.length})
              </div>
              {data.implants.length === 0 ? (
                <div className="text-xs text-eve-muted">No active implants plugged in.</div>
              ) : (
                <div className="flex max-h-16 flex-wrap gap-1.5 overflow-y-auto">
                  {data.implants.map((imp) => {
                    const bonusList = [
                      imp.bonuses.intelligence ? `+${imp.bonuses.intelligence} INT` : '',
                      imp.bonuses.memory ? `+${imp.bonuses.memory} MEM` : '',
                      imp.bonuses.perception ? `+${imp.bonuses.perception} PER` : '',
                      imp.bonuses.willpower ? `+${imp.bonuses.willpower} WIL` : '',
                      imp.bonuses.charisma ? `+${imp.bonuses.charisma} CHA` : ''
                    ].filter(Boolean);
                    return (
                      <span
                        key={imp.typeId}
                        title={bonusList.join(' • ') || imp.name}
                        className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-text"
                      >
                        <EveIcon path={`types/${imp.typeId}/icon?size=32`} size={16} alt={imp.name} />
                        <span className="max-w-[140px] truncate">{imp.name}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border pb-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setTab('queue')}
                className={`flex items-center gap-1.5 border px-3 py-1 text-xs font-medium ${
                  tab === 'queue'
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-panel text-eve-muted hover:text-eve-text'
                }`}
              >
                <Clock className="h-3.5 w-3.5" />
                Skill Queue ({data.queue.length})
              </button>
              <button
                type="button"
                onClick={() => setTab('skills')}
                className={`flex items-center gap-1.5 border px-3 py-1 text-xs font-medium ${
                  tab === 'skills'
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-panel text-eve-muted hover:text-eve-text'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Skill Catalog ({data.skills.filter((s) => s.trainedLevel > 0).length} / {data.skills.length})
              </button>
            </div>

            {tab === 'skills' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center divide-x divide-eve-border overflow-hidden border border-eve-border">
                  {(
                    [
                      ['trained', 'Trained'],
                      ['untrained', 'Untrained'],
                      ['training', 'Training'],
                      ['level5', 'Level V'],
                      ['all', 'All']
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilterMode(id)}
                      className={`px-2.5 py-1 text-[11px] ${
                        filterMode === id
                          ? 'bg-eve-accent-muted font-semibold text-eve-accent'
                          : 'bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <select
                  value={groupFilter}
                  onChange={(e) => setGroupFilter(e.target.value)}
                  className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
                >
                  <option value="all">All Categories</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>

                <div className="relative w-48">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-eve-muted" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Filter skills..."
                    className="w-full border border-eve-border bg-eve-bg py-1 pl-8 pr-7 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <span className="ml-auto text-[11px] text-eve-muted">
                  Showing {Math.min(sortedSkills.length, 500).toLocaleString()} of {sortedSkills.length.toLocaleString()} skills{sortedSkills.length > 500 ? ' (showing first 500)' : ''}
                </span>
              </div>
            )}
          </div>

          {/* Content Table */}
          <div className="photon-panel flex-1 overflow-auto">
            {tab === 'queue' ? (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-eve-border bg-eve-panel text-[10px] uppercase text-eve-muted">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Skill</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Target Level</th>
                    <th className="px-3 py-2 text-right">SP Needed</th>
                    <th className="px-3 py-2">Finishes</th>
                    <th className="px-3 py-2 text-right">Remaining</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border">
                  {data.queue.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-eve-muted">
                        Skill queue is empty.
                      </td>
                    </tr>
                  ) : (
                    data.queue.map((q) => {
                      const remMs = q.finishDate ? Date.parse(q.finishDate) - nowMs : 0;
                      const isFirst = activeSkill?.queuePosition === q.queuePosition;
                      return (
                        <tr
                          key={`${q.queuePosition}-${q.skillId}-${q.finishedLevel}`}
                          className={isFirst ? 'bg-eve-accent-muted' : 'hover:bg-eve-elevated'}
                        >
                          <td className="px-3 py-2 num-mono text-eve-muted">{q.queuePosition + 1}</td>
                          <td className="px-3 py-2 font-medium text-eve-text">{q.skillName}</td>
                          <td className="px-3 py-2 text-eve-muted">{q.groupName}</td>
                          <td className="px-3 py-2 num-mono text-eve-warning">Level {q.finishedLevel}</td>
                          <td className="px-3 py-2 text-right num-mono text-eve-text">
                            {Math.max(0, q.levelEndSp - q.trainingStartSp).toLocaleString()}
                          </td>
                          <td className="px-3 py-2 num-mono text-[11px] text-eve-muted">
                            {q.finishDate ? formatDate(q.finishDate, settings?.dateFormat, true) : 'Paused'}
                          </td>
                          <td className="px-3 py-2 text-right num-mono text-eve-success">
                            {q.finishDate ? formatCountdown(remMs) : 'Paused'}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-eve-border bg-eve-panel text-[10px] uppercase text-eve-muted">
                  <tr>
                    <SortableHeader label="Skill" field="skillName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="Category" field="groupName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="Rank" field="rank" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                    <SortableHeader label="Level" field="trainedLevel" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="Skillpoints" field="skillpointsInSkill" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border">
                  {sortedSkills.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-8 text-center text-eve-muted">
                        No skills match your search filter.
                      </td>
                    </tr>
                  ) : sortedSkills.slice(0, 500).map((s) => (
                    <tr
                      key={s.skillId}
                      className={s.isTraining ? 'bg-eve-accent-muted' : 'hover:bg-eve-elevated'}
                    >
                      <td className="px-3 py-1.5 font-medium text-eve-text">
                        {s.skillName}
                        {s.isTraining && (
                          <span className="ml-2 border border-eve-warning bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-eve-warning">
                            Training → L{s.trainingToLevel}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 text-eve-muted">{s.groupName}</td>
                      <td className="px-3 py-1.5 text-right num-mono text-eve-muted">x{s.rank}</td>
                      <td className="px-3 py-1.5">
                        <EveSkillPips
                          trainedLevel={s.trainedLevel}
                          skillpointsInSkill={s.skillpointsInSkill}
                          rank={s.rank}
                          trainingToLevel={s.trainingToLevel}
                          isTraining={s.isTraining}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right num-mono text-eve-text">
                        {s.skillpointsInSkill.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
