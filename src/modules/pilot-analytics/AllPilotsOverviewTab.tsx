import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { LoadingOverlay } from '@/core/components/LoadingOverlay';
import { useAccounts } from '@/core/contexts/AccountContext';

interface PilotOverviewRow {
  characterId: number;
  characterName: string;
  accountGroup: string;
  systemName: string;
  docked: boolean;
  shipName: string;
  walletIsk: number | null;
  queueSkills: string[];
}

const OMEGA_STORAGE_KEY = 'eveLens:omegaExpiries';
const OMEGA_WARN_DAYS_KEY = 'eveLens:omegaWarnDays';
const CACHE_TTL_MS = 3 * 60 * 1000;

let cachedRows: PilotOverviewRow[] | null = null;
let cachedAt = 0;

function formatIsk(v: number | null): string {
  if (v === null) return '-';
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} M`;
  return v.toLocaleString();
}

export function AllPilotsOverviewTab() {
  const { characters, accounts } = useAccounts();
  const [rows, setRows] = useState<PilotOverviewRow[]>(() => cachedRows ?? []);
  const [refreshing, setRefreshing] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('');
  const [omegaDates, setOmegaDates] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(OMEGA_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });
  const [warnDays, setWarnDays] = useState<number>(() => {
    const n = Number(localStorage.getItem(OMEGA_WARN_DAYS_KEY));
    return Number.isFinite(n) && n >= 1 ? n : 7;
  });

  useEffect(() => {
    const syncOmega = () => {
      try {
        const raw = localStorage.getItem(OMEGA_STORAGE_KEY);
        setOmegaDates(raw ? (JSON.parse(raw) as Record<string, string>) : {});
      } catch {
        setOmegaDates({});
      }
    };
    window.addEventListener('eveLens:omegaExpiriesUpdated', syncOmega);
    window.addEventListener('storage', syncOmega);
    return () => {
      window.removeEventListener('eveLens:omegaExpiriesUpdated', syncOmega);
      window.removeEventListener('storage', syncOmega);
    };
  }, []);

  useEffect(() => {
    localStorage.setItem(OMEGA_WARN_DAYS_KEY, String(warnDays));
  }, [warnDays]);

  const loadAll = useCallback(
    async (force = false) => {
      if (characters.length === 0) {
        setRows([]);
        return;
      }
      if (!force && cachedRows && Date.now() - cachedAt < CACHE_TTL_MS) {
        setRows(cachedRows);
        return;
      }
      setRefreshing(true);
      const total = characters.length;
      let completed = 0;
      setLoadProgress(0);
      setLoadLabel(`Loading pilots (0/${total})...`);
      try {
        const results = await Promise.all(
          characters.map(async (c): Promise<PilotOverviewRow> => {
            let systemName = 'Unknown';
            let docked = false;
            let shipName = 'Unknown';
            let walletIsk: number | null = null;
            let queueSkills: string[] = [];

            try {
              const [loc, ship, wallet, queue] = await Promise.all([
                window.eveLens.esi
                  .request<{ solar_system_id: number; station_id?: number; structure_id?: number }>(
                    `/characters/${c.characterId}/location`,
                    { characterId: c.characterId }
                  )
                  .catch(() => null),
                window.eveLens.esi
                  .request<{ ship_type_id: number; ship_name?: string }>(
                    `/characters/${c.characterId}/ship`,
                    { characterId: c.characterId }
                  )
                  .catch(() => null),
                window.eveLens.esi
                  .request<number>(`/characters/${c.characterId}/wallet`, {
                    characterId: c.characterId
                  })
                  .catch(() => null),
                window.eveLens.esi
                  .request<Array<{ skill_id: number; finished_level: number }>>(
                    `/characters/${c.characterId}/skillqueue`,
                    { characterId: c.characterId }
                  )
                  .catch(() => [])
              ]);

              if (typeof wallet === 'number') walletIsk = wallet;

              if (loc?.solar_system_id) {
                docked = Boolean(loc.station_id || loc.structure_id);
                const sys = await window.eveLens.esi
                  .request<{ name: string }>(`/universe/systems/${loc.solar_system_id}/`)
                  .catch(() => null);
                if (sys?.name) systemName = sys.name;
              }

              if (ship?.ship_type_id) {
                const t = await window.eveLens.esi
                  .request<{ name: string }>(`/universe/types/${ship.ship_type_id}/`)
                  .catch(() => null);
                shipName = t?.name ?? ship.ship_name ?? `Type ${ship.ship_type_id}`;
              }

              if (Array.isArray(queue) && queue.length > 0) {
                const top5 = queue.slice(0, 5);
                queueSkills = await Promise.all(
                  top5.map(async (q) => {
                    const t = await window.eveLens.esi
                      .request<{ name: string }>(`/universe/types/${q.skill_id}/`)
                      .catch(() => null);
                    return `${t?.name ?? `Skill ${q.skill_id}`} ${q.finished_level}`;
                  })
                );
              }
            } catch {
              // ignore per-pilot errors
            } finally {
              completed += 1;
              setLoadProgress(Math.round((completed / total) * 100));
              setLoadLabel(`Synced ${completed}/${total} pilots (${c.characterName})`);
            }

            const acc = accounts.find((a) => a.id === (c as { accountId?: number }).accountId);
            const accGroup = acc?.label?.trim() || (c as { accountName?: string }).accountName?.trim() || 'Default Account';
            return {
              characterId: c.characterId,
              characterName: c.characterName,
              accountGroup: accGroup,
              systemName,
              docked,
              shipName,
              walletIsk,
              queueSkills
            };
          })
        );
        cachedRows = results;
        cachedAt = Date.now();
        setRows(results);
      } finally {
        setLoadProgress(100);
        setRefreshing(false);
      }
    },
    [characters]
  );

  // Do not auto-load on mount; user clicks Load Data when ready

  const grouped = useMemo(() => {
    const byAcc = new Map<string, PilotOverviewRow[]>();
    for (const r of rows) {
      const list = byAcc.get(r.accountGroup) ?? [];
      list.push(r);
      byAcc.set(r.accountGroup, list);
    }
    const ordered: Array<[string, PilotOverviewRow[]]> = [];
    const seen = new Set<string>();
    for (const acc of accounts) {
      const label = acc.label?.trim() || 'Default Account';
      if (seen.has(label)) continue;
      const list = byAcc.get(label);
      if (list && list.length > 0) {
        ordered.push([label, list]);
        seen.add(label);
      }
    }
    for (const [label, list] of byAcc.entries()) {
      if (!seen.has(label)) ordered.push([label, list]);
    }
    return ordered;
  }, [rows, accounts]);

  const now = Date.now();

  return (
    <div className="flex flex-col gap-3">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex items-center gap-3 text-xs">
          <span className="font-semibold uppercase tracking-wider text-eve-accent">
            All Pilots Overview ({rows.length})
          </span>
        </div>
        <button
          type="button"
          onClick={() => void loadAll(true)}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
        >
          <RefreshCw className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          {refreshing ? 'Loading...' : rows.length > 0 ? 'Refresh All' : 'Load Data'}
        </button>
      </div>

      {refreshing && rows.length > 0 && (
        <div className="photon-panel space-y-1.5 px-3 py-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="truncate font-semibold text-eve-accent">
              {loadLabel || 'Refreshing pilots...'}
            </span>
            <span className="num-mono shrink-0 text-eve-muted">{loadProgress}%</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden bg-eve-bg">
            <div
              className="h-full bg-eve-accent transition-all duration-200"
              style={{ width: `${Math.min(100, Math.max(2, loadProgress))}%` }}
            />
          </div>
        </div>
      )}

      <div className="space-y-3">
        {refreshing && rows.length === 0 && (
          <LoadingOverlay
            variant="panel"
            label={loadLabel || 'Loading pilots...'}
            progressPct={loadProgress}
            showSpinner={false}
          />
        )}
        {rows.length === 0 && !refreshing && (
          <div className="photon-panel flex h-full min-h-[260px] flex-col items-center justify-center gap-3 p-6">
            <div className="text-xs text-eve-muted">
              Click Load Data to fetch live locations, ships, ISK balances, and skill queues for all pilots.
            </div>
            <button
              type="button"
              onClick={() => void loadAll(true)}
              className="inline-flex items-center gap-2 border border-eve-accent/60 bg-eve-accent-muted px-4 py-2 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Load Data
            </button>
          </div>
        )}
        {grouped.map(([accountName, pilots]) => {
          const expStr = omegaDates[accountName] ?? '';
          const expMs = expStr ? new Date(expStr).getTime() : null;
          const daysLeft = expMs ? Math.ceil((expMs - now) / (1000 * 60 * 60 * 24)) : null;
          const hasOmega = Boolean(expStr);
          const isExpiring = daysLeft !== null && daysLeft <= warnDays;
          return (
          <div key={accountName} className="border-2 border-eve-border-strong bg-eve-panel overflow-hidden">
            <div className="photon-header flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
              <div className="flex items-center gap-2">
                <span>{accountName} ({pilots.length})</span>
                {hasOmega && (
                  <span className="border border-amber-400/60 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                    Ω OMEGA
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2 font-normal normal-case">
                {hasOmega ? (
                  <span className="text-[10px] text-eve-muted">
                    Omega: <strong className="num-mono text-eve-text">{daysLeft !== null && daysLeft > 0 ? `${daysLeft}d left` : 'Expired'}</strong> ({expStr})
                  </span>
                ) : (
                  <span className="text-[10px] text-eve-muted">Omega: Not set (set in Account Manager)</span>
                )}
                {isExpiring && (
                  <span className="inline-flex items-center gap-1 border border-eve-danger/50 bg-eve-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-eve-danger">
                    <AlertTriangle className="h-3 w-3" />
                    {daysLeft !== null && daysLeft <= 0 ? 'Expired' : `${daysLeft}d left`}
                  </span>
                )}
              </div>
            </div>
            <table className="w-full table-fixed border-collapse text-left text-xs">
              <thead className="bg-eve-panel/70 text-[10px] uppercase tracking-wider text-eve-muted">
                <tr className="border-b border-eve-border">
                  <th className="w-[18%] px-3 py-1.5">Pilot</th>
                  <th className="w-[16%] px-3 py-1.5">Location</th>
                  <th className="w-[18%] px-3 py-1.5">Ship</th>
                  <th className="w-[14%] px-3 py-1.5 text-right">ISK Balance</th>
                  <th className="w-[34%] px-3 py-1.5">Skill Queue (Top 5)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-eve-border/40">
                {pilots.map((r) => (
                  <tr key={r.characterId} className="hover:bg-eve-elevated/60">
                    <td className="truncate px-3 py-2 font-semibold text-eve-text">{r.characterName}</td>
                    <td className="px-3 py-2">
                      <div className="truncate text-eve-accent">{r.systemName}</div>
                      <div className="text-[10px] text-eve-muted">
                        {r.docked ? 'Docked' : 'In Space'}
                      </div>
                    </td>
                    <td className="truncate px-3 py-2 text-eve-text">{r.shipName}</td>
                    <td className="num-mono px-3 py-2 text-right font-semibold text-amber-300">
                      {formatIsk(r.walletIsk)}
                    </td>
                    <td className="px-3 py-2">
                      {r.queueSkills.length === 0 ? (
                        <span className="font-semibold text-eve-danger">Queue Empty!</span>
                      ) : (
                        <div className="space-y-0.5 text-[11px] text-eve-muted">
                          {r.queueSkills.map((sk, i) => (
                            <div key={i} className={`truncate ${i === 0 ? 'font-medium text-eve-text' : ''}`}>
                              {i + 1}. {sk}
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          );
        })}
      </div>
    </div>
  );
}
