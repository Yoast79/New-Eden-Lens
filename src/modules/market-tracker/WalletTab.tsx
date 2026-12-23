import { CorpWalletTab } from './CorpWalletTab';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import { ChevronDown, ChevronRight, History, Wallet } from 'lucide-react';
import type { PilotAnalyticsDto } from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { LoadingOverlay } from '@/core/components/LoadingOverlay';
import { SafeResponsiveContainer } from '@/core/components/SafeResponsiveContainer';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { formatDate, formatIsk } from '@/core/utils/format';
import { useTheme } from '@/core/contexts/ThemeContext';

export type WalletCategory =
  | 'Market'
  | 'Taxes & Fees'
  | 'Bounties'
  | 'Missions'
  | 'Contracts'
  | 'Industry & PI'
  | 'Player / Corp Transfers'
  | 'Insurance & Repairs'
  | 'Corporation Tax'
  | 'Office Rental Fees'
  | 'Structure & Alliance Maintenance'
  | 'Other';

export const WALLET_SERIES: Array<{
  key: 'Total ISK' | WalletCategory;
  label: string;
  color: string;
}> = [
  { key: 'Total ISK', label: 'Total ISK', color: '#38bdf8' },
  { key: 'Market', label: 'Market', color: '#34d399' },
  { key: 'Taxes & Fees', label: 'Taxes & Fees', color: '#f87171' },
  { key: 'Bounties', label: 'Bounties', color: '#4ade80' },
  { key: 'Missions', label: 'Missions', color: '#facc15' },
  { key: 'Contracts', label: 'Contracts', color: '#a78bfa' },
  { key: 'Industry & PI', label: 'Industry & PI', color: '#fb923c' },
  { key: 'Player / Corp Transfers', label: 'Player / Corp Transfers', color: '#2dd4bf' },
  { key: 'Insurance & Repairs', label: 'Insurance & Repairs', color: '#f472b6' },
  { key: 'Corporation Tax', label: 'Corporation Tax', color: '#e879f9' },
  { key: 'Office Rental Fees', label: 'Office Rental Fees', color: '#94a3b8' },
  { key: 'Structure & Alliance Maintenance', label: 'Structure & Alliance Maintenance', color: '#fbbf24' },
  { key: 'Other', label: 'Other', color: '#cbd5e1' }
];

function formatCompactIsk(v: number): string {
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  const fmt = (n: number, suffix: string) => `${sign}${Number(n.toFixed(1))}${suffix}`;
  if (abs >= 1_000_000_000_000) return fmt(abs / 1_000_000_000_000, 't');
  if (abs >= 1_000_000_000) return fmt(abs / 1_000_000_000, 'b');
  if (abs >= 1_000_000) return fmt(abs / 1_000_000, 'm');
  if (abs >= 1_000) return fmt(abs / 1_000, 'k');
  return `${sign}${Math.round(abs)}`;
}

type TimeFrame = '1d' | '7d' | '14d' | '1m' | '3m' | 'all';

const TIME_FRAMES: Array<{ id: TimeFrame; label: string; ms: number | null }> = [
  { id: '1d', label: '1D', ms: 1 * 86_400_000 },
  { id: '7d', label: '7D', ms: 7 * 86_400_000 },
  { id: '14d', label: '14D', ms: 14 * 86_400_000 },
  { id: '1m', label: '1M', ms: 30 * 86_400_000 },
  { id: '3m', label: '3M', ms: 90 * 86_400_000 },
  { id: 'all', label: 'All', ms: null }
];

export function classifyJournalRefType(refType: string): WalletCategory {
  const r = refType.toLowerCase();
  if (r.includes('office_rental')) return 'Office Rental Fees';
  if (
    r.includes('alliance_maintainance') ||
    r.includes('sovereignity') ||
    r.includes('infrastructure_hub') ||
    r.includes('structure_gate_jump') ||
    r.includes('upwell')
  ) {
    return 'Structure & Alliance Maintenance';
  }
  if (r.includes('corporation_tax') || r.endsWith('_tax') && !r.includes('transaction_tax') && !r.includes('industry_job_tax')) {
    return 'Corporation Tax';
  }
  if (r.includes('brokers_fee') || r.includes('transaction_tax') || r.includes('jump_clone') || r.includes('reprocessing_tax')) {
    return 'Taxes & Fees';
  }
  if (r.includes('market_')) return 'Market';
  if (r.includes('bounty') || r.includes('ess_escrow')) return 'Bounties';
  if (r.includes('mission') || r === 'corporate_reward_payout') return 'Missions';
  if (r.includes('contract')) return 'Contracts';
  if (
    r.includes('industry') ||
    r.includes('manufacturing') ||
    r.includes('researching') ||
    r.includes('copying') ||
    r.includes('invention') ||
    r.includes('reaction') ||
    r.includes('planetary')
  ) {
    return 'Industry & PI';
  }
  if (r.includes('insurance') || r.includes('repair_bill')) return 'Insurance & Repairs';
  if (
    r.includes('player_donation') ||
    r.includes('corporation_account') ||
    r.includes('corporation_dividend') ||
    r === 'cspa'
  ) {
    return 'Player / Corp Transfers';
  }
  return 'Other';
}

export function WalletTab({
  selectedCharId,
  refreshNonce
}: {
  selectedCharId: number | null;
  refreshNonce: number;
}) {
  const { accounts, characters } = useAccounts();
  const { settings } = useTheme();
  const [subTab, setSubTab] = useState<'wallet' | 'corpWallet' | 'history' | 'corpHistory'>('wallet');

  const [balances, setBalances] = useState<Record<number, number>>({});
  const [lpByChar, setLpByChar] = useState<
    Record<number, Array<{ corporationId: number; corporationName: string; loyaltyPoints: number }>>
  >({});
  const [lpExpanded, setLpExpanded] = useState(false);
  const [balancesLoading, setBalancesLoading] = useState(false);

  const [journal, setJournal] = useState<PilotAnalyticsDto['journalTicks']>([]);
  const [journalLoading, setJournalLoading] = useState(false);
  const [timeFrame, setTimeFrame] = useState<TimeFrame>('14d');
  const [historyFilter, setHistoryFilter] = useState('');
  const [tableFlowFilter, setTableFlowFilter] = useState<'all' | 'income' | 'expenses'>('all');
  const [historySortBy, setHistorySortBy] = useState<
    'date' | 'characterName' | 'category' | 'refType' | 'amount' | 'balance'
  >('date');
  const [historySortDir, setHistorySortDir] = useState<SortDirection>('desc');

  const handleHistorySort = (
    field: 'date' | 'characterName' | 'category' | 'refType' | 'amount' | 'balance'
  ) => {
    if (historySortBy === field) setHistorySortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    else {
      setHistorySortBy(field);
      setHistorySortDir(field === 'date' || field === 'amount' || field === 'balance' ? 'desc' : 'asc');
    }
  };
  const [refTypeFilter, setRefTypeFilter] = useState<string>('all');
  const [enabledSeries, setEnabledSeries] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const s of WALLET_SERIES) init[s.key] = true;
    return init;
  });

  const loadBalances = useCallback(async () => {
    const targets =
      selectedCharId !== null
        ? characters.filter((c) => c.characterId === selectedCharId)
        : characters;
    if (targets.length === 0) {
      setBalances({});
      return;
    }
    setBalancesLoading(true);
    try {
      const next: Record<number, number> = {};
      const nextLp: Record<number, Array<{ corporationId: number; corporationName: string; loyaltyPoints: number }>> = {};
      await Promise.all(
        targets.map(async (c) => {
          try {
            const isk = await window.eveLens.esi.request<number>(`/characters/${c.characterId}/wallet`, {
              characterId: c.characterId
            });
            if (typeof isk === 'number' && Number.isFinite(isk)) {
              next[c.characterId] = isk;
            }
          } catch {
            // ignore missing scope or transient ESI error
          }
          try {
            const lpRes = await window.eveLens.market.getCharacterLp(c.characterId);
            if (Array.isArray(lpRes?.balances)) {
              nextLp[c.characterId] = lpRes.balances;
            }
          } catch {
            // ignore missing loyalty scope
          }
        })
      );
      setBalances((prev) => ({ ...prev, ...next }));
      setLpByChar((prev) => ({ ...prev, ...nextLp }));
    } finally {
      setBalancesLoading(false);
    }
  }, [selectedCharId, characters]);

  const loadJournal = useCallback(async () => {
    setJournalLoading(true);
    try {
      const data = await window.eveLens.analytics.getWalletJournal(selectedCharId);
      setJournal(data);
    } finally {
      setJournalLoading(false);
    }
  }, [selectedCharId]);

  useEffect(() => {
    if (subTab === 'wallet') void loadBalances();
    else if (subTab === 'history') void loadJournal();
  }, [subTab, loadBalances, loadJournal, refreshNonce]);

  const sortedAccounts = useMemo(() => {
    return [...accounts].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  }, [accounts]);

  const accountGroups = useMemo(() => {
    const groups: Array<{ id: string; label: string; chars: typeof characters }> = [];
    const byAcct = new Map<number, typeof characters>();
    const unassigned: typeof characters = [];
    for (const c of characters) {
      if (c.accountId !== null && c.accountId !== undefined) {
        const list = byAcct.get(c.accountId) ?? [];
        list.push(c);
        byAcct.set(c.accountId, list);
      } else {
        unassigned.push(c);
      }
    }
    for (const acc of sortedAccounts) {
      const list = byAcct.get(acc.id);
      if (list && list.length > 0) {
        groups.push({ id: `acct-${acc.id}`, label: acc.label, chars: list });
      }
    }
    if (unassigned.length > 0) {
      groups.push({ id: 'unassigned', label: 'Unassigned Characters', chars: unassigned });
    }
    return groups;
  }, [characters, sortedAccounts]);

  const totalLiquidIsk = useMemo(() => {
    if (selectedCharId !== null) return balances[selectedCharId] ?? 0;
    return characters.reduce((sum, c) => sum + (balances[c.characterId] ?? 0), 0);
  }, [selectedCharId, characters, balances]);

  const { totalLp, totalEvermarks, lpCorporations } = useMemo(() => {
    const targetIds =
      selectedCharId !== null ? [selectedCharId] : characters.map((c) => c.characterId);
    let lpSum = 0;
    let emSum = 0;
    const corpMap = new Map<number, { corporationId: number; corporationName: string; loyaltyPoints: number }>();

    for (const cid of targetIds) {
      for (const row of lpByChar[cid] ?? []) {
        if (row.corporationId === 1000419 || row.corporationName.toLowerCase() === 'paragon') {
          emSum += row.loyaltyPoints;
        } else {
          lpSum += row.loyaltyPoints;
          const prev = corpMap.get(row.corporationId);
          if (prev) {
            prev.loyaltyPoints += row.loyaltyPoints;
          } else {
            corpMap.set(row.corporationId, { ...row });
          }
        }
      }
    }
    const corps = Array.from(corpMap.values()).sort((a, b) => b.loyaltyPoints - a.loyaltyPoints);
    return { totalLp: lpSum, totalEvermarks: emSum, lpCorporations: corps };
  }, [selectedCharId, characters, lpByChar]);

  const timeFilteredJournal = useMemo(() => {
    const tf = TIME_FRAMES.find((t) => t.id === timeFrame);
    const cutoff = tf?.ms ? Date.now() - tf.ms : null;
    return journal.filter((j) => (cutoff !== null ? j.date >= cutoff : true));
  }, [journal, timeFrame]);

  const { incomeData, expenseData } = useMemo(() => {
    if (selectedCharId === null || timeFilteredJournal.length === 0) {
      return { incomeData: [], expenseData: [] };
    }
    const asc = [...timeFilteredJournal].sort((a, b) => a.date - b.date);
    const isHourly = timeFrame === '1d';
    const stepMs = isHourly ? 3_600_000 : 86_400_000;

    const getBucketStart = (ts: number) => {
      const d = new Date(ts);
      if (isHourly) {
        d.setMinutes(0, 0, 0);
      } else {
        d.setHours(0, 0, 0, 0);
      }
      return d.getTime();
    };

    const emptyCats = (): Record<WalletCategory, number> => ({
      Market: 0,
      'Taxes & Fees': 0,
      Bounties: 0,
      Missions: 0,
      Contracts: 0,
      'Industry & PI': 0,
      'Player / Corp Transfers': 0,
      'Insurance & Repairs': 0,
      'Corporation Tax': 0,
      'Office Rental Fees': 0,
      'Structure & Alliance Maintenance': 0,
      Other: 0
    });

    const buckets = new Map<
      number,
      {
        balance: number | null;
        income: Record<WalletCategory, number>;
        expense: Record<WalletCategory, number>;
      }
    >();

    for (const row of asc) {
      const bKey = getBucketStart(row.date);
      let b = buckets.get(bKey);
      if (!b) {
        b = { balance: null, income: emptyCats(), expense: emptyCats() };
        buckets.set(bKey, b);
      }
      const cat = classifyJournalRefType(row.refType);
      if (row.amount > 0) b.income[cat] += row.amount;
      else if (row.amount < 0) b.expense[cat] += Math.abs(row.amount);
      if (typeof row.balance === 'number' && Number.isFinite(row.balance)) {
        b.balance = row.balance;
      }
    }

    const firstBucket = getBucketStart(asc[0].date);
    const lastBucket = getBucketStart(Math.max(asc[asc.length - 1].date, Date.now()));
    let lastKnownBalance = asc.find((r) => typeof r.balance === 'number')?.balance ?? 0;

    const incRows: Array<Record<string, number | string>> = [];
    const expRows: Array<Record<string, number | string>> = [];

    for (let t = firstBucket; t <= lastBucket; t += stepMs) {
      const b = buckets.get(t);
      if (b?.balance !== null && b?.balance !== undefined) {
        lastKnownBalance = b.balance;
      }
      const label = isHourly
        ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric' });

      incRows.push({
        date: t,
        label,
        'Total ISK': lastKnownBalance,
        ...(b ? b.income : emptyCats())
      });
      expRows.push({
        date: t,
        label,
        ...(b ? b.expense : emptyCats())
      });
    }

    return { incomeData: incRows, expenseData: expRows };
  }, [selectedCharId, timeFilteredJournal, timeFrame]);

  const availableRefTypes = useMemo(() => {
    const set = new Set<string>();
    for (const j of timeFilteredJournal) {
      if (j.refType) set.add(j.refType);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [timeFilteredJournal]);

  const filteredTableRows = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    return timeFilteredJournal.filter((j) => {
      if (tableFlowFilter === 'income' && j.amount <= 0) return false;
      if (tableFlowFilter === 'expenses' && j.amount >= 0) return false;
      if (refTypeFilter !== 'all' && j.refType !== refTypeFilter) return false;
      if (!q) return true;
      return (
        j.refType.toLowerCase().includes(q) ||
        classifyJournalRefType(j.refType).toLowerCase().includes(q) ||
        (j.reason ?? '').toLowerCase().includes(q) ||
        (j.counterpartyName ?? '').toLowerCase().includes(q) ||
        (j.characterName ?? '').toLowerCase().includes(q)
      );
    });
  }, [timeFilteredJournal, historyFilter, tableFlowFilter, refTypeFilter]);

  const sortedTableRows = useMemo(() => {
    const dir = historySortDir === 'asc' ? 1 : -1;
    return [...filteredTableRows].sort((a, b) => {
      if (historySortBy === 'characterName') {
        return (a.characterName ?? '').localeCompare(b.characterName ?? '') * dir;
      }
      if (historySortBy === 'category') {
        return classifyJournalRefType(a.refType).localeCompare(classifyJournalRefType(b.refType)) * dir;
      }
      if (historySortBy === 'refType') return a.refType.localeCompare(b.refType) * dir;
      if (historySortBy === 'amount') return (a.amount - b.amount) * dir;
      if (historySortBy === 'balance') return ((a.balance ?? 0) - (b.balance ?? 0)) * dir;
      return (a.date - b.date) * dir;
    });
  }, [filteredTableRows, historySortBy, historySortDir]);

  const singleChar = selectedCharId !== null ? characters.find((c) => c.characterId === selectedCharId) : null;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {(balancesLoading || journalLoading) && (
        <LoadingOverlay label={balancesLoading ? 'Syncing wallet balances...' : 'Loading wallet history...'} />
      )}
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('wallet')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold ${
              subTab === 'wallet'
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            Wallet
          </button>
          <button
            type="button"
            onClick={() => setSubTab('corpWallet')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold ${
              subTab === 'corpWallet'
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            <Wallet className="h-3.5 w-3.5" />
            Corp Wallet
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold ${
              subTab === 'history'
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Wallet History ({timeFilteredJournal.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('corpHistory')}
            className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold ${
              subTab === 'corpHistory'
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Corp Wallet History
          </button>
        </div>

        {subTab === 'history' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {TIME_FRAMES.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeFrame(tf.id)}
                className={`border px-2 py-0.5 text-[11px] font-semibold ${
                  timeFrame === tf.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {subTab === 'wallet' && (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1">
          {/* Top Currency Cards: Liquid ISK, Loyalty Points (expandable), EverMarks */}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="photon-panel flex flex-col justify-between px-4 py-3">
              <div className="text-[10px] uppercase tracking-wider text-eve-muted">
                {selectedCharId === null ? 'Total Liquid ISK' : `${singleChar?.characterName ?? 'Pilot'} Liquid ISK`}
              </div>
              <div className="num-mono mt-1 text-xl font-bold text-eve-accent">
                {formatIsk(totalLiquidIsk)}
              </div>
            </div>

            <div className="photon-panel flex flex-col justify-between px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-eve-muted">Loyalty Points (LP)</span>
                <button
                  type="button"
                  onClick={() => setLpExpanded((v) => !v)}
                  className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] font-semibold text-eve-muted hover:border-eve-accent hover:text-eve-accent"
                >
                  {lpExpanded ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                  {lpExpanded ? 'Hide Corps' : `Corps (${lpCorporations.length})`}
                </button>
              </div>
              <div className="num-mono mt-1 text-xl font-bold text-amber-300">
                {totalLp.toLocaleString()} LP
              </div>
            </div>

            <div className="photon-panel flex flex-col justify-between px-4 py-3">
              <div className="text-[10px] uppercase tracking-wider text-eve-muted">
                EverMarks (Paragon)
              </div>
              <div className="num-mono mt-1 text-xl font-bold text-emerald-300">
                {totalEvermarks.toLocaleString()} EM
              </div>
            </div>
          </div>

          {lpExpanded && (
            <div className="photon-panel p-3">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                Loyalty Points by Corporation ({lpCorporations.length})
              </div>
              {lpCorporations.length === 0 ? (
                <div className="text-xs text-eve-muted">No LP balances found (ensure loyalty scope is authorized).</div>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                  {lpCorporations.map((c) => (
                    <div
                      key={c.corporationId}
                      className="flex items-center justify-between border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-eve-text">{c.corporationName}</span>
                      <span className="num-mono shrink-0 font-semibold text-amber-300">
                        {c.loyaltyPoints.toLocaleString()} LP
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Per-Account Character Boxes when All Registered Characters is selected */}
          {selectedCharId === null && (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {accountGroups.map((group) => {
                const groupSum = group.chars.reduce((s, c) => s + (balances[c.characterId] ?? 0), 0);
                return (
                  <div key={group.id} className="flex flex-col border-2 border-eve-border-strong bg-eve-panel">
                    <div className="photon-header flex items-center justify-between border-b border-eve-border px-3 py-1.5 text-xs font-semibold">
                      <span className="uppercase tracking-wider text-eve-accent">{group.label}</span>
                      <span className="num-mono text-emerald-300">{formatIsk(groupSum)}</span>
                    </div>
                    <div className="divide-y divide-eve-border/70">
                      {group.chars.map((c) => {
                        const charRows = lpByChar[c.characterId] ?? [];
                        const charEm = charRows
                          .filter((r) => r.corporationId === 1000419 || r.corporationName.toLowerCase() === 'paragon')
                          .reduce((s, r) => s + r.loyaltyPoints, 0);
                        const charLp = charRows
                          .filter((r) => r.corporationId !== 1000419 && r.corporationName.toLowerCase() !== 'paragon')
                          .reduce((s, r) => s + r.loyaltyPoints, 0);
                        return (
                          <div key={c.characterId} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                            <span className="truncate font-medium text-eve-text">{c.characterName}</span>
                            <div className="flex shrink-0 items-center gap-3 text-[11px]">
                              <span className="num-mono text-amber-300">{charLp.toLocaleString()} LP</span>
                              <span className="num-mono text-emerald-300">{charEm.toLocaleString()} EM</span>
                              <span className="num-mono font-semibold text-eve-accent">
                                {balances[c.characterId] !== undefined ? formatIsk(balances[c.characterId]) : '-'}
                              </span>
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
      )}

      {subTab === 'history' && (
        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
          {selectedCharId !== null ? (
            <div className="photon-panel relative z-20 flex flex-col gap-2 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                  ISK &amp; Category History ({singleChar?.characterName ?? 'Pilot'}) — {timeFrame === '1d' ? 'Hourly' : 'Daily'}
                </span>
                {journalLoading && <span className="text-[10px] text-eve-muted">Syncing ESI...</span>}
              </div>

              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                {WALLET_SERIES.map((s) => (
                  <label key={s.key} className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                    <input
                      type="checkbox"
                      checked={Boolean(enabledSeries[s.key])}
                      onChange={(e) =>
                        setEnabledSeries((prev) => ({ ...prev, [s.key]: e.target.checked }))
                      }
                    />
                    <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
                    <span className={enabledSeries[s.key] ? 'text-eve-text' : 'text-eve-muted line-through'}>
                      {s.label}
                    </span>
                  </label>
                ))}
              </div>

              {incomeData.length >= 1 ? (
                <div className="grid grid-cols-1 gap-2">
                  {/* Top Chart: Total ISK + Daily Income */}
                  <div className="h-44 w-full border border-eve-border bg-eve-bg p-1.5">
                    <SafeResponsiveContainer>
                      <LineChart data={incomeData} margin={{ top: 8, right: 20, left: 14, bottom: 16 }}>
                        <CartesianGrid stroke="var(--eve-border)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: 'var(--eve-text-muted)', fontSize: 10 }}
                          minTickGap={24}
                          label={{ value: timeFrame === '1d' ? 'Time (Hours)' : 'Time (Days)', position: 'insideBottom', offset: -10, fill: 'var(--eve-text-muted)', fontSize: 10 }}
                        />
                        <YAxis
                          yAxisId="total"
                          orientation="left"
                          domain={['auto', 'auto']}
                          tick={{ fill: 'var(--eve-accent)', fontSize: 10 }}
                          tickFormatter={(v: number) => formatCompactIsk(v)}
                          width={68}
                          label={{ value: 'Total ISK', angle: -90, position: 'insideLeft', style: { textAnchor: 'middle' }, fill: 'var(--eve-accent)', fontSize: 10 }}
                        />
                        <YAxis
                          yAxisId="cats"
                          orientation="right"
                          domain={['auto', 'auto']}
                          tick={{ fill: 'var(--eve-success)', fontSize: 10 }}
                          tickFormatter={(v: number) => formatCompactIsk(v)}
                          width={68}
                          label={{ value: 'Income (ISK)', angle: 90, position: 'insideRight', style: { textAnchor: 'middle' }, fill: 'var(--eve-success)', fontSize: 10 }}
                        />
                        <Tooltip
                          wrapperStyle={{ zIndex: 50 }}
                          contentStyle={{
                            backgroundColor: 'var(--eve-panel)',
                            border: '1px solid var(--eve-border)',
                            fontSize: '11px',
                            color: 'var(--eve-text)'
                          }}
                          labelFormatter={(_label, payload) => {
                            const ts = payload?.[0]?.payload?.date;
                            return ts ? formatDate(ts, settings?.dateFormat ?? 'dd/mm/yyyy', timeFrame === '1d') : '';
                          }}
                          formatter={(value: number, name: string) => [formatIsk(value), name]}
                        />
                        {WALLET_SERIES.filter((s) => enabledSeries[s.key]).map((s) => (
                          <Line
                            key={s.key}
                            yAxisId={s.key === 'Total ISK' ? 'total' : 'cats'}
                            type="monotone"
                            dataKey={s.key}
                            stroke={s.color}
                            strokeWidth={s.key === 'Total ISK' ? 2.2 : 1.5}
                            dot={false}
                            isAnimationActive={false}
                          />
                        ))}
                      </LineChart>
                    </SafeResponsiveContainer>
                  </div>

                  {/* Bottom Chart: Daily Expenses */}
                  <div className="h-36 w-full border border-eve-border bg-eve-bg p-1.5">
                    <SafeResponsiveContainer>
                      <LineChart data={expenseData} margin={{ top: 8, right: 88, left: 14, bottom: 16 }}>
                        <CartesianGrid stroke="var(--eve-border)" strokeDasharray="3 3" />
                        <XAxis
                          dataKey="label"
                          tick={{ fill: 'var(--eve-text-muted)', fontSize: 10 }}
                          minTickGap={24}
                          label={{ value: timeFrame === '1d' ? 'Time (Hours)' : 'Time (Days)', position: 'insideBottom', offset: -10, fill: 'var(--eve-text-muted)', fontSize: 10 }}
                        />
                        <YAxis
                          domain={['auto', 'auto']}
                          tick={{ fill: 'var(--eve-danger)', fontSize: 10 }}
                          tickFormatter={(v: number) => formatCompactIsk(v)}
                          width={68}
                          label={{ value: 'Expenses (ISK)', angle: -90, position: 'insideLeft', style: { textAnchor: 'middle' }, fill: 'var(--eve-danger)', fontSize: 10 }}
                        />
                        <Tooltip
                          wrapperStyle={{ zIndex: 50 }}
                          contentStyle={{
                            backgroundColor: 'var(--eve-panel)',
                            border: '1px solid var(--eve-border)',
                            fontSize: '11px',
                            color: 'var(--eve-text)'
                          }}
                          labelFormatter={(_label, payload) => {
                            const ts = payload?.[0]?.payload?.date;
                            return ts ? formatDate(ts, settings?.dateFormat ?? 'dd/mm/yyyy', timeFrame === '1d') : '';
                          }}
                          formatter={(value: number, name: string) => [
                            value > 0 ? `-${formatIsk(value)}` : formatIsk(value),
                            name
                          ]}
                        />
                        {WALLET_SERIES.filter((s) => s.key !== 'Total ISK' && enabledSeries[s.key]).map((s) => (
                          <Line
                            key={s.key}
                            type="monotone"
                            dataKey={s.key}
                            stroke={s.color}
                            strokeWidth={1.5}
                            dot={false}
                            isAnimationActive={false}
                          />
                        ))}
                      </LineChart>
                    </SafeResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="flex h-44 w-full items-center justify-center border border-eve-border bg-eve-bg text-xs text-eve-muted">
                  Not enough wallet history in this time frame to plot graph.
                </div>
              )}
            </div>
          ) : (
            <div className="border border-eve-border bg-eve-panel/60 px-3 py-2 text-[11px] text-eve-muted">
              Select a single registered character from the dropdown above to view the interactive Wallet History graph.
            </div>
          )}

          {/* History Table */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={historyFilter}
                onChange={(e) => setHistoryFilter(e.target.value)}
                placeholder="Filter wallet history (category, ref type, reason, pilot)..."
                className="w-96 max-w-full border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
              <button
                type="button"
                onClick={() => setTableFlowFilter((f) => (f === 'income' ? 'all' : 'income'))}
                className={`border px-2.5 py-1 text-xs font-semibold ${
                  tableFlowFilter === 'income'
                    ? 'border-emerald-400 bg-emerald-500/25 text-emerald-200 ring-1 ring-emerald-400/60'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300/80 hover:border-emerald-400 hover:text-emerald-200'
                }`}
              >
                Income
              </button>
              <button
                type="button"
                onClick={() => setTableFlowFilter((f) => (f === 'expenses' ? 'all' : 'expenses'))}
                className={`border px-2.5 py-1 text-xs font-semibold ${
                  tableFlowFilter === 'expenses'
                    ? 'border-rose-400 bg-rose-500/25 text-rose-200 ring-1 ring-rose-400/60'
                    : 'border-rose-500/40 bg-rose-500/10 text-rose-300/80 hover:border-rose-400 hover:text-rose-200'
                }`}
              >
                Expenses
              </button>
              <select
                value={refTypeFilter}
                onChange={(e) => setRefTypeFilter(e.target.value)}
                className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
              >
                <option value="all">All Ref Types ({availableRefTypes.length})</option>
                {availableRefTypes.map((rt) => (
                  <option key={rt} value={rt}>
                    {rt}
                  </option>
                ))}
              </select>
            </div>
            <span className="num-mono text-[11px] text-eve-muted">
              Showing {Math.min(sortedTableRows.length, 500).toLocaleString()} of{' '}
              {sortedTableRows.length.toLocaleString()} entries
              {sortedTableRows.length > 500 ? ' (capped at 500; stored locally)' : ' (stored locally)'}
            </span>
          </div>

          <div className="photon-panel min-h-0 flex-1 overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                <tr className="border-b border-eve-border">
                  <SortableHeader label="Date" field="date" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} />
                  {selectedCharId === null && (
                    <SortableHeader label="Character" field="characterName" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} />
                  )}
                  <SortableHeader label="Category" field="category" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} />
                  <SortableHeader label="Ref Type" field="refType" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} />
                  <th className="px-3 py-1.5">From / To</th>
                  <SortableHeader label="Amount" field="amount" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} align="right" />
                  <SortableHeader label="Balance" field="balance" activeField={historySortBy} direction={historySortDir} onSort={handleHistorySort} align="right" />
                  <th className="px-3 py-1.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-eve-border/50">
                {sortedTableRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={selectedCharId === null ? 8 : 7}
                      className="px-3 py-8 text-center text-xs text-eve-muted"
                    >
                      No wallet entries match the current filter.
                    </td>
                  </tr>
                ) : (
                  sortedTableRows.slice(0, 500).map((j) => (
                  <tr key={`${j.characterId ?? 0}-${j.journalId}`} className="hover:bg-eve-elevated/50">
                    <td className="num-mono whitespace-nowrap px-3 py-1.5 text-[11px] text-eve-muted">
                      {formatDate(j.date, settings?.dateFormat ?? 'dd/mm/yyyy', true)}
                    </td>
                    {selectedCharId === null && (
                      <td className="px-3 py-1.5 text-eve-text">{j.characterName ?? '-'}</td>
                    )}
                    <td className="px-3 py-1.5 text-[11px] text-eve-accent">
                      {classifyJournalRefType(j.refType)}
                    </td>
                    <td className="px-3 py-1.5 text-[11px] text-eve-muted">{j.refType}</td>
                    <td className="max-w-[160px] truncate px-3 py-1.5 text-[11px] text-eve-text" title={j.counterpartyName || ''}>
                      {j.counterpartyName || '-'}
                    </td>
                    <td
                      className={`num-mono px-3 py-1.5 text-right font-semibold ${
                        j.amount >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {j.amount >= 0 ? '+' : ''}
                      {formatIsk(j.amount)}
                    </td>
                    <td className="num-mono px-3 py-1.5 text-right text-eve-muted">
                      {typeof j.balance === 'number' ? formatIsk(j.balance) : '-'}
                    </td>
                    <td className="max-w-xs truncate px-3 py-1.5 text-eve-muted" title={j.reason}>
                      {j.reason || '-'}
                    </td>
                  </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {subTab === 'corpWallet' && <CorpWalletTab mode="balances" />}
      {subTab === 'corpHistory' && <CorpWalletTab mode="history" />}
    </div>
  );
}
