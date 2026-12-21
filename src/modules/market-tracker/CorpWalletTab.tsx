import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, RefreshCw, Search } from 'lucide-react';
import type { OrgSummaryDto } from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useTheme } from '@/core/contexts/ThemeContext';
import { formatDate } from '@/core/utils/format';

interface CorpWalletDivision {
  division: number;
  balance: number;
}

interface CorpJournalEntry {
  id: number;
  date: string;
  ref_type: string;
  amount?: number;
  balance?: number;
  description?: string;
  reason?: string;
}

function formatIsk(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)}B ISK`;
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M ISK`;
  return `${Math.round(v).toLocaleString()} ISK`;
}

let cachedAccessibleCorps: Array<{
  corporationId: number;
  corporationName: string;
  characterId: number;
  balances: CorpWalletDivision[];
}> | null = null;
let cachedCorpsCharSig = '';

export function CorpWalletTab({ mode = 'history' }: { mode?: 'balances' | 'history' }) {
  const { characters } = useAccounts();
  const { settings } = useTheme();
  const [corps, setCorps] = useState<Array<{ corporationId: number; corporationName: string; characterId: number }>>([]);
  const [selectedCorpId, setSelectedCorpId] = useState<number | null>(null);
  const [division, setDivision] = useState<number>(1);
  const [balances, setBalances] = useState<CorpWalletDivision[]>([]);
  const [journal, setJournal] = useState<CorpJournalEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [corpsLoading, setCorpsLoading] = useState(false);
  const [corpsRefreshNonce, setCorpsRefreshNonce] = useState(0);

  const handleRefreshBalances = useCallback(() => {
    cachedAccessibleCorps = null;
    cachedCorpsCharSig = '';
    setCorpsRefreshNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    if (characters.length === 0) return;
    const charSig = characters
      .map((c) => `${c.characterId}:${c.corporationId ?? ''}:${c.scopes.join(',')}`)
      .sort()
      .join('|');
    if (cachedAccessibleCorps && cachedCorpsCharSig === charSig) {
      setCorps(cachedAccessibleCorps);
      if (cachedAccessibleCorps.length > 0 && selectedCorpId === null) {
        setSelectedCorpId(cachedAccessibleCorps[0].corporationId);
      }
      return;
    }
    let cancelled = false;
    setCorpsLoading(true);
    void window.eveLens.analytics
      .getOrgSummaries()
      .then(async (list: OrgSummaryDto[]) => {
        const candidates = list.filter((o) => o.corporationId && o.corporationId >= 98_000_000);
        const accessible = new Map<
          number,
          { corporationId: number; corporationName: string; characterId: number; balances: CorpWalletDivision[] }
        >();
        await Promise.all(
          candidates.map(async (o) => {
            if (!o.corporationId || accessible.has(o.corporationId)) return;
            const char = characters.find((c) => c.characterId === o.characterId);
            if (!char?.scopes.includes('esi-wallet.read_corporation_wallets.v1')) return;
            try {
              const bals = await window.eveLens.esi.request<CorpWalletDivision[]>(
                `/corporations/${o.corporationId}/wallets/`,
                { characterId: o.characterId }
              );
              if (!accessible.has(o.corporationId)) {
                accessible.set(o.corporationId, {
                  corporationId: o.corporationId,
                  corporationName: o.corporationName ?? `Corp #${o.corporationId}`,
                  characterId: o.characterId,
                  balances: Array.isArray(bals) ? bals : []
                });
              }
            } catch {
              // Character lacks Director/Accountant role for this corp
            }
          })
        );
        if (cancelled) return;
        const arr = Array.from(accessible.values());
        cachedAccessibleCorps = arr;
        cachedCorpsCharSig = charSig;
        setCorps(arr);
        setSelectedCorpId((prev) =>
          prev !== null && arr.some((c) => c.corporationId === prev)
            ? prev
            : arr[0]?.corporationId ?? null
        );
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setCorpsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [characters, corpsRefreshNonce]);

  const activeCorp = useMemo(
    () => corps.find((c) => c.corporationId === selectedCorpId) ?? null,
    [corps, selectedCorpId]
  );

  const loadCorpWallet = useCallback(async () => {
    if (!activeCorp) {
      setBalances([]);
      setJournal([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [balRes, jrRes] = await Promise.all([
        window.eveLens.esi.request<CorpWalletDivision[]>(
          `/corporations/${activeCorp.corporationId}/wallets/`,
          { characterId: activeCorp.characterId }
        ),
        window.eveLens.esi.request<CorpJournalEntry[]>(
          `/corporations/${activeCorp.corporationId}/wallets/${division}/journal/`,
          { characterId: activeCorp.characterId }
        )
      ]);
      setBalances(Array.isArray(balRes) ? balRes : []);
      setJournal(Array.isArray(jrRes) ? jrRes : []);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to load corporation wallet (requires Director/Accountant role).'
      );
      setBalances([]);
      setJournal([]);
    } finally {
      setLoading(false);
    }
  }, [activeCorp, division]);

  useEffect(() => {
    void loadCorpWallet();
  }, [loadCorpWallet]);

  const filteredJournal = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return journal;
    return journal.filter(
      (j) =>
        j.ref_type.toLowerCase().includes(q) ||
        (j.description ?? '').toLowerCase().includes(q) ||
        (j.reason ?? '').toLowerCase().includes(q)
    );
  }, [journal, search]);

  const activeDivBalance = balances.find((b) => b.division === division)?.balance ?? 0;
  const totalCorpBalance = balances.reduce((s, b) => s + (b.balance || 0), 0);

  if (mode === 'balances') {
    const cached = cachedAccessibleCorps ?? [];
    return (
      <div className="flex flex-1 flex-col gap-3 overflow-hidden">
        <div className="photon-panel flex items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
            <Building2 className="h-4 w-4" />
            Corporation Wallet Balances ({cached.length})
          </div>
          <button
            type="button"
            disabled={corpsLoading}
            onClick={handleRefreshBalances}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${corpsLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
        {cached.length === 0 ? (
          <div className="photon-panel p-6 text-center text-xs text-eve-muted">
            No accessible corporation wallets found (requires Director/Accountant role).
          </div>
        ) : (
          <div className="flex-1 space-y-3 overflow-auto">
            {cached.map((corp) => {
              const total = corp.balances.reduce((s, b) => s + (b.balance || 0), 0);
              return (
                <div key={corp.corporationId} className="photon-panel p-3">
                  <div className="mb-2 flex items-center justify-between border-b border-eve-border pb-1.5">
                    <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                      {corp.corporationName}
                    </span>
                    <span className="num-mono text-xs font-bold text-eve-text">
                      Total: {formatIsk(total)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    {[1, 2, 3, 4, 5, 6, 7].map((divNum) => {
                      const bal = corp.balances.find((b) => b.division === divNum)?.balance ?? 0;
                      return (
                        <div
                          key={divNum}
                          className="border border-eve-border bg-eve-bg/60 px-2.5 py-2"
                        >
                          <div className="text-[10px] uppercase text-eve-muted">Division {divNum}</div>
                          <div className="num-mono mt-0.5 text-xs font-semibold text-eve-text">
                            {formatIsk(bal)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-hidden">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Building2 className="h-4 w-4 text-eve-accent" />
          <select
            value={selectedCorpId ?? ''}
            onChange={(e) => setSelectedCorpId(e.target.value ? Number(e.target.value) : null)}
            aria-label="Select corporation"
            className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text"
          >
            {corps.length === 0 && <option value="">No corporations found</option>}
            {corps.map((c) => (
              <option key={c.corporationId} value={c.corporationId}>
                {c.corporationName}
              </option>
            ))}
          </select>
          <select
            value={division}
            onChange={(e) => setDivision(Number(e.target.value))}
            aria-label="Select wallet division"
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            {[1, 2, 3, 4, 5, 6, 7].map((d) => (
              <option key={d} value={d}>
                Division {d}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="text-eve-muted">
            Div {division}: <strong className="num-mono text-eve-accent">{formatIsk(activeDivBalance)}</strong>
          </span>
          <span className="text-eve-muted">
            All Divs: <strong className="num-mono text-eve-text">{formatIsk(totalCorpBalance)}</strong>
          </span>
          <button
            type="button"
            disabled={loading || !activeCorp}
            onClick={() => void loadCorpWallet()}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger/50 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {error}
        </div>
      )}

      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex items-center justify-between gap-2 px-3 py-2">
          <span className="text-xs font-semibold uppercase tracking-wider">
            Corp Wallet History ({filteredJournal.length})
          </span>
          <div className="relative w-64">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-eve-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter corp wallet history..."
              className="w-full border border-eve-border bg-eve-bg py-1 pl-7 pr-2 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
              <tr className="border-b border-eve-border">
                <th className="px-3 py-1.5">Date</th>
                <th className="px-3 py-1.5">Type</th>
                <th className="px-3 py-1.5">Description</th>
                <th className="px-3 py-1.5 text-right">Amount</th>
                <th className="px-3 py-1.5 text-right">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-eve-border/40">
              {filteredJournal.map((j) => {
                const amt = j.amount ?? 0;
                return (
                  <tr key={j.id} className="hover:bg-eve-elevated/40">
                    <td className="num-mono whitespace-nowrap px-3 py-1.5 text-[11px] text-eve-muted">
                      {formatDate(j.date, settings?.dateFormat)}
                    </td>
                    <td className="px-3 py-1.5 font-medium text-eve-text">
                      {j.ref_type.replace(/_/g, ' ')}
                    </td>
                    <td className="max-w-md truncate px-3 py-1.5 text-eve-muted" title={j.description}>
                      {j.description || j.reason || '—'}
                    </td>
                    <td
                      className={`num-mono whitespace-nowrap px-3 py-1.5 text-right font-semibold ${
                        amt >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {amt >= 0 ? '+' : ''}
                      {formatIsk(amt)}
                    </td>
                    <td className="num-mono whitespace-nowrap px-3 py-1.5 text-right text-eve-text">
                      {j.balance !== undefined ? formatIsk(j.balance) : '—'}
                    </td>
                  </tr>
                );
              })}
              {filteredJournal.length === 0 && !loading && (
                <tr>
                  <td colSpan={5} className="px-3 py-8 text-center text-xs text-eve-muted">
                    No corporation wallet history found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
