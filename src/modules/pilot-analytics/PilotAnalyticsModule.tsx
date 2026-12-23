import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  Activity,
  Building2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coins,
  Cpu,
  Crosshair,
  Globe,
  Package,
  RefreshCw,
  Shield,
  ShoppingBag,
  Sparkles,
  User,
  Users,
  X
} from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type { CorpAllianceDetailDto, ImplantDetailDto, PilotAnalyticsDto } from '@shared/types/modules-data';
import { AllPilotsOverviewTab } from './AllPilotsOverviewTab';
import { EveIcon } from '@/core/components/EveIcon';
import { LoadingOverlay } from '@/core/components/LoadingOverlay';
import { SafeResponsiveContainer } from '@/core/components/SafeResponsiveContainer';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useTheme } from '@/core/contexts/ThemeContext';
import { formatDate, formatIsk } from '@/core/utils/format';

type CharInfoTab = 'character' | 'all' | 'overview' | 'corporation' | 'alliance';
type Timeframe = '24h' | '7d' | '30d' | '90d' | 'all';

interface MetricSpec {
  id: string;
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
  tone?: 'default' | 'success' | 'danger' | 'warning';
  kind: 'wealth' | 'combat';
  hasGraph?: boolean;
}

export function PilotAnalyticsModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const { settings } = useTheme();

  const [activeTab, setActiveTab] = useState<CharInfoTab>('character');
  const [selectedCharId, setSelectedCharId] = useSyncedPilot();
  const [corpScope, setCorpScope] = useState<'active' | 'all'>('active');

  const [data, setData] = useState<PilotAnalyticsDto | null>(null);
  const [orgData, setOrgData] = useState<CorpAllianceDetailDto | null>(null);
  const [allCorps, setAllCorps] = useState<Array<NonNullable<CorpAllianceDetailDto['corporation']>>>([]);
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Loading Data...');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);

  const [selectedMetric, setSelectedMetric] = useState<MetricSpec | null>(null);
  const [timeframe, setTimeframe] = useState<Timeframe>('30d');
  const [expandedCloneIds, setExpandedCloneIds] = useState<Set<number>>(() => new Set());

  useEffect(() => {
    setExpandedCloneIds(new Set());
  }, [selectedCharId]);

  const toggleCloneExpanded = (jumpCloneId: number) => {
    setExpandedCloneIds((prev) => {
      const next = new Set(prev);
      if (next.has(jumpCloneId)) next.delete(jumpCloneId);
      else next.add(jumpCloneId);
      return next;
    });
  };

  useEffect(() => {
    if (activeCharacterId && !selectedCharId) {
      setSelectedCharId(activeCharacterId);
    }
  }, [activeCharacterId, selectedCharId]);

  useEffect(() => {
    return window.eveLens.analytics.onProgress((p) => {
      if (!loading) return;
      setLoadProgress(p.pct);
      if (p.label) setLoadLabel(p.label);
    });
  }, [loading]);

  const queryCharId = activeTab === 'all' ? null : (selectedCharId ?? activeCharacterId);

  const loadPilotAnalytics = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadProgress(5);
    setLoadLabel('Starting pilot sync...');
    try {
      const res = await window.eveLens.analytics.getPilotAnalytics(queryCharId);
      setData(res);
      setCooldownSec(res.clones.cooldownRemainingSec);
      setLoadProgress(100);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load pilot statistics');
    } finally {
      setLoading(false);
    }
  }, [queryCharId]);

  const loadOrgAnalytics = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setLoadProgress(5);
    setLoadLabel('Loading corporation & alliance details...');
    try {
      const [org, corps] = await Promise.all([
        window.eveLens.analytics.getCorpAllianceDetail(selectedCharId ?? activeCharacterId),
        window.eveLens.analytics.getAllCorporations()
      ]);
      setOrgData(org);
      setAllCorps(corps);
      setLoadProgress(100);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to load corporation/alliance data');
    } finally {
      setLoading(false);
    }
  }, [selectedCharId, activeCharacterId]);

  const loadAnalytics = useCallback(async () => {
    if (activeTab === 'corporation' || activeTab === 'alliance') {
      await loadOrgAnalytics();
    } else {
      await loadPilotAnalytics();
    }
  }, [activeTab, loadOrgAnalytics, loadPilotAnalytics]);

  useEffect(() => {
    if (activeTab === 'corporation' || activeTab === 'alliance') {
      if (!orgData && !loading) void loadOrgAnalytics();
    }
  }, [activeTab, orgData, loading, loadOrgAnalytics]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const t = window.setInterval(() => {
      setCooldownSec((s) => Math.max(0, s - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldownSec > 0]);

  const cooldownText = useMemo(() => {
    if (cooldownSec <= 0) return 'Ready to Jump';
    const h = Math.floor(cooldownSec / 3600);
    const m = Math.floor((cooldownSec % 3600) / 60);
    const s = cooldownSec % 60;
    return `${h}h ${m}m ${s}s`;
  }, [cooldownSec]);

  const timelineData = useMemo(() => {
    if (!data || !selectedMetric) return [];
    const now = Date.now();
    const cutoff =
      timeframe === '24h'
        ? now - 24 * 3600 * 1000
        : timeframe === '7d'
          ? now - 7 * 24 * 3600 * 1000
          : timeframe === '30d'
            ? now - 30 * 24 * 3600 * 1000
            : timeframe === '90d'
              ? now - 90 * 24 * 3600 * 1000
              : 0;

    if (selectedMetric.kind === 'wealth') {
      return data.walletHistory
        .filter((w) => w.capturedAt >= cutoff)
        .map((w) => ({
          label: formatDate(w.capturedAt, settings?.dateFormat, false),
          primary: w.balance,
          secondary: w.balance + w.estimatedAssetValue
        }));
    }

    return data.combatHistory
      .filter((c) => c.timestamp >= cutoff)
      .map((c) => ({
        label: c.month,
        primary: c.kills,
        secondary: c.losses
      }));
  }, [data, selectedMetric, timeframe, settings?.dateFormat]);

  const statGroups: Array<{ title: string; icon: React.ComponentType<{ className?: string }>; items: MetricSpec[] }> =
    useMemo(() => {
      if (!data) return [];
      const isAll = activeTab === 'all';
      const withOwner = (base: string, owner: string | null) =>
        isAll && owner ? `${base} • ${owner}` : base;

      const ageLabel =
        data.characterAgeDays !== null
          ? `${Math.floor(data.characterAgeDays / 365)}y ${data.characterAgeDays % 365}d`
          : null;

      const moneyItems: MetricSpec[] = [];
      if (data.totalWalletBalance > 0) {
        moneyItems.push({
          id: 'liquid-isk',
          label: 'Liquid ISK',
          value: formatIsk(data.totalWalletBalance, true),
          sub: data.iskPerHour > 0 ? `ISK/hr: ${formatIsk(data.iskPerHour, true)}` : undefined,
          accent: true,
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.combinedWealthIsk > 0) {
        moneyItems.push({
          id: 'combined-wealth',
          label: 'Combined Wealth',
          value: formatIsk(data.combinedWealthIsk, true),
          sub: `24h: ${formatIsk(data.isk24h, true)} • 7d: ${formatIsk(data.isk7d, true)}`,
          tone: 'success',
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.usdWorth > 0 && data.plexUnitPriceIsk > 0) {
        moneyItems.push({
          id: 'usd-worth',
          label: 'Dollar Worth (Live PLEX)',
          value: `$${data.usdWorth.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
          sub: `PLEX: ${formatIsk(data.plexUnitPriceIsk, true)} (500 = $19.99)`,
          tone: 'success',
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.plexCount > 0) {
        moneyItems.push({
          id: 'plex-held',
          label: 'PLEX (Assets)',
          value: data.plexCount.toLocaleString(),
          sub: formatIsk(data.plexValueIsk, true),
          kind: 'wealth'
        });
      }

      const assetItems: MetricSpec[] = [];
      if (data.totalAssetValue > 0) {
        assetItems.push({
          id: 'combined-assets',
          label: 'Combined Assets',
          value: formatIsk(data.totalAssetValue, true),
          sub: 'Ships + Cargo + Hangars',
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.shipAssetValue > 0) {
        assetItems.push({
          id: 'ships-value',
          label: 'Total Ship Value',
          value: formatIsk(data.shipAssetValue, true),
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.itemAssetValue > 0) {
        assetItems.push({
          id: 'items-value',
          label: 'Total Item Value',
          value: formatIsk(data.itemAssetValue, true),
          kind: 'wealth',
          hasGraph: true
        });
      }
      if (data.mostExpensiveAssetName && data.mostExpensiveAssetValue > 0) {
        assetItems.push({
          id: 'top-asset',
          label: 'Top Asset (Single Item)',
          value: data.mostExpensiveAssetName,
          sub: withOwner(formatIsk(data.mostExpensiveAssetValue, true), data.mostExpensiveAssetOwner),
          kind: 'wealth'
        });
      }
      if (data.mostExpensiveShipName && data.mostExpensiveShipValue > 0) {
        assetItems.push({
          id: 'top-expensive-ship',
          label: 'Top Expensive Ship (Hull)',
          value: data.mostExpensiveShipName,
          sub: withOwner(formatIsk(data.mostExpensiveShipValue, true), data.mostExpensiveShipOwner),
          kind: 'wealth'
        });
      }

      const marketItems: MetricSpec[] = [];
      if (data.outstandingContractsCount > 0) {
        marketItems.push({
          id: 'outstanding-contracts',
          label: 'Outstanding Contracts',
          value: data.outstandingContractsCount.toLocaleString(),
          kind: 'wealth'
        });
      }
      if (data.activeBuyOrdersCount > 0) {
        marketItems.push({
          id: 'active-buy-orders',
          label: 'Active Buy Orders',
          value: data.activeBuyOrdersCount.toLocaleString(),
          sub: `Escrow: ${formatIsk(data.escrowIsk, true)}`,
          kind: 'wealth'
        });
      }
      if (data.activeSellOrdersCount > 0) {
        marketItems.push({
          id: 'active-sell-orders',
          label: 'Active Sell Orders',
          value: data.activeSellOrdersCount.toLocaleString(),
          sub: `Listed: ${formatIsk(data.sellOrdersValueIsk, true)}`,
          kind: 'wealth'
        });
      }

      const combatItems: MetricSpec[] = [];
      if (data.totalKills > 0) {
        combatItems.push({
          id: 'kills-summary',
          label: 'Total Kills (K/D)',
          value: `${data.totalKills.toLocaleString()} (${data.kdRatio})`,
          sub: `ISK Destroyed: ${formatIsk(data.iskDestroyed, true)}`,
          tone: 'success',
          kind: 'combat',
          hasGraph: true
        });
        combatItems.push({
          id: 'solo-group-kills',
          label: 'Solo / Group Kills',
          value: `${data.soloKills.toLocaleString()} / ${data.groupKills.toLocaleString()}`,
          sub: `Danger: ${data.dangerRatio}% • Gang: ${data.gangRatio}%`,
          kind: 'combat',
          hasGraph: true
        });
      }
      if (data.totalLosses > 0) {
        combatItems.push({
          id: 'losses-summary',
          label: 'Total Losses',
          value: data.totalLosses.toLocaleString(),
          sub: `ISK Lost: ${formatIsk(data.iskLost, true)}`,
          tone: 'danger',
          kind: 'combat',
          hasGraph: true
        });
      }
      if (data.topDangerousShipName && data.topDangerousShipKills > 0) {
        combatItems.push({
          id: 'top-dangerous-ship',
          label: 'Top Dangerous Ship',
          value: data.topDangerousShipName,
          sub: withOwner(`${data.topDangerousShipKills.toLocaleString()} kills`, data.topDangerousShipOwner),
          accent: true,
          kind: 'combat'
        });
      }
      if (data.biggestKillName && data.biggestKillValue > 0) {
        combatItems.push({
          id: 'biggest-kill',
          label: 'Biggest Kill (incl. assist)',
          value: data.biggestKillName,
          sub: withOwner(formatIsk(data.biggestKillValue, true), data.biggestKillOwner),
          tone: 'success',
          kind: 'combat'
        });
      }
      if (data.biggestLossName && data.biggestLossValue > 0) {
        combatItems.push({
          id: 'biggest-loss',
          label: 'Biggest Loss',
          value: data.biggestLossName,
          sub: withOwner(formatIsk(data.biggestLossValue, true), data.biggestLossOwner),
          tone: 'danger',
          kind: 'combat'
        });
      }

      const pilotItems: MetricSpec[] = [];
      if (data.totalSkillpoints > 0) {
        pilotItems.push({
          id: 'total-sp',
          label: 'Total Skillpoints',
          value: data.totalSkillpoints.toLocaleString(),
          sub:
            data.unallocatedSkillpoints > 0
              ? `Unallocated: ${data.unallocatedSkillpoints.toLocaleString()}`
              : 'All SP allocated',
          accent: true,
          kind: 'wealth'
        });
      }
      if (isAll) {
        if (characters.length > 0) {
          pilotItems.push({
            id: 'dob',
            label: 'Scope',
            value: `${characters.length} Pilots`,
            sub: 'All registered characters',
            kind: 'wealth'
          });
        }
      } else if (data.birthday) {
        pilotItems.push({
          id: 'dob',
          label: 'Date of Birth & Age',
          value: new Date(data.birthday).toLocaleDateString(),
          sub: ageLabel ? `Age: ${ageLabel}` : undefined,
          kind: 'wealth'
        });
      }
      if (data.securityStatus !== null) {
        pilotItems.push({
          id: 'sec-status',
          label: 'Security Status',
          value: data.securityStatus.toFixed(2),
          kind: 'wealth'
        });
      }

      return [
        { title: 'Money & Account Audit', icon: Coins, items: moneyItems },
        { title: 'Assets & Ships', icon: Package, items: assetItems },
        { title: 'Market & Contracts', icon: ShoppingBag, items: marketItems },
        { title: 'Combat & Killboard', icon: Crosshair, items: combatItems },
        { title: 'Pilot & Skills', icon: Sparkles, items: pilotItems }
      ].filter((grp) => grp.items.length > 0);
    }, [data, activeTab, characters.length]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      {/* Header + Tabs + Character Selector */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Activity className="h-4 w-4 text-eve-accent" />
            Statistics
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {[
              { id: 'character', label: 'Character', icon: User },
              { id: 'all', label: 'All Characters', icon: Users },
              { id: 'overview', label: 'All Pilots Overview', icon: Users },
              { id: 'corporation', label: 'Corporation', icon: Building2 },
              { id: 'alliance', label: 'Alliance', icon: Globe }
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(t.id as CharInfoTab);
                    setSelectedMetric(null);
                  }}
                  className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-semibold ${
                    activeTab === t.id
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
          {activeTab !== 'all' && activeTab !== 'overview' && (
            <PilotSelector
              characters={characters}
              value={selectedCharId}
              onChange={setSelectedCharId}
              label="Pilot"
            />
          )}
          {activeTab !== 'overview' && (
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadAnalytics()}
              className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Sync ESI
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingOverlay variant="panel" label={loadLabel || 'Loading Data...'} progressPct={loadProgress} showSpinner={false} />
      ) : loadError ? (
        <div className="photon-panel flex flex-1 flex-col items-center justify-center gap-3 p-10">
          <div className="text-xs font-semibold uppercase tracking-wider text-eve-danger">
            Sync Failed
          </div>
          <div className="max-w-md text-center text-xs text-eve-muted">{loadError}</div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-2 border border-eve-accent/60 bg-eve-accent-muted px-4 py-2 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Retry
          </button>
        </div>
      ) : (activeTab === 'character' || activeTab === 'all') && !data ? (
        <div className="photon-panel flex flex-1 flex-col items-center justify-center gap-3 p-10">
          <div className="text-xs text-eve-muted">
            Click Load Data to fetch wallet, asset, and activity statistics.
          </div>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            className="inline-flex items-center gap-2 border border-eve-accent/60 bg-eve-accent-muted px-4 py-2 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Load Data
          </button>
        </div>
      ) : (
        <>
          {(activeTab === 'character' || activeTab === 'all') && (
            <>
              {/* Grouped Statistics */}
              <div className="space-y-3">
                {statGroups.map((grp) => {
                  const Icon = grp.icon;
                  return (
                    <div key={grp.title} className="space-y-1.5">
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                        <Icon className="h-3.5 w-3.5" />
                        {grp.title}
                      </div>
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                        {grp.items.map((item) => {
                          const isSelected = selectedMetric?.id === item.id;
                          const valueCls =
                            item.tone === 'success'
                              ? 'text-eve-success'
                              : item.tone === 'danger'
                                ? 'text-eve-danger'
                                : item.accent
                                  ? 'text-eve-accent'
                                  : 'text-eve-text';
                          return (
                            <div
                              key={item.id}
                              onClick={
                                item.hasGraph
                                  ? () => setSelectedMetric((prev) => (prev?.id === item.id ? null : item))
                                  : undefined
                              }
                              className={`photon-panel p-2.5 transition-colors ${
                                item.hasGraph ? 'cursor-pointer hover:border-eve-accent/70' : ''
                              } ${isSelected ? 'border-eve-accent bg-eve-accent-muted/20' : ''}`}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span className="truncate text-[10px] uppercase tracking-wider text-eve-muted">
                                  {item.label}
                                </span>
                              </div>
                              <div className={`num-mono mt-1 truncate text-sm font-bold ${valueCls}`}>
                                {item.value}
                              </div>
                              {item.sub && (
                                <div className="num-mono mt-0.5 truncate text-[10px] text-eve-muted">
                                  {item.sub}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

          {/* Interactive Timeline Graph (shown only when a stat card is clicked) */}
          {selectedMetric && (
            <div className="photon-panel flex h-72 flex-col p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  <span>
                    {selectedMetric.label} - Timeline (
                    {selectedMetric.kind === 'wealth' ? 'Wallet & Net Worth' : 'Kills vs Losses'})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {(['24h', '7d', '30d', '90d', 'all'] as const).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        timeframe === tf
                          ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setSelectedMetric(null)}
                    className="ml-2 text-eve-muted hover:text-eve-text"
                    title="Close graph"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="min-h-0 flex-1">
                {timelineData.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-eve-muted">
                    No timeline data available for this timeframe yet.
                  </div>
                ) : selectedMetric.kind === 'wealth' ? (
                  <SafeResponsiveContainer>
                    <AreaChart data={timelineData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--eve-border)" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--eve-text-muted)' }} />
                      <YAxis
                        tick={{ fontSize: 10, fill: 'var(--eve-text-muted)' }}
                        tickFormatter={(v: number) => `${(v / 1e9).toFixed(1)}B`}
                        width={56}
                      />
                      <Tooltip
                        contentStyle={{ backgroundColor: 'var(--eve-panel)', borderColor: 'var(--eve-border)', fontSize: 11, color: 'var(--eve-text)' }}
                        formatter={(val: number, name: string) => [
                          formatIsk(val),
                          name === 'primary' ? 'Liquid ISK' : 'Net Worth'
                        ]}
                      />
                      <Area
                        type="monotone"
                        dataKey="secondary"
                        stroke="var(--eve-accent)"
                        fill="var(--eve-accent-muted)"
                        strokeWidth={2}
                      />
                      <Area
                        type="monotone"
                        dataKey="primary"
                        stroke="var(--eve-success)"
                        fill="rgba(16,185,129,0.15)"
                        strokeWidth={1.5}
                      />
                    </AreaChart>
                  </SafeResponsiveContainer>
                ) : (
                  <SafeResponsiveContainer>
                    <BarChart data={timelineData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--eve-border)" />
                      <XAxis dataKey="label" tick={{ fontSize: 10, fill: 'var(--eve-text-muted)' }} />
                      <YAxis tick={{ fontSize: 10, fill: 'var(--eve-text-muted)' }} width={40} />
                      <Tooltip
                        contentStyle={{ backgroundColor: 'var(--eve-panel)', borderColor: 'var(--eve-border)', fontSize: 11, color: 'var(--eve-text)' }}
                      />
                      <Bar dataKey="primary" name="Kills" fill="var(--eve-success)" />
                      <Bar dataKey="secondary" name="Losses" fill="var(--eve-danger)" />
                    </BarChart>
                  </SafeResponsiveContainer>
                )}
              </div>
            </div>
          )}

          {/* Jump Clones & Active Implants */}
          {activeTab === 'character' && (
            <div className="photon-panel flex flex-col gap-2.5 p-3">
              <div className="flex items-center justify-between border-b border-eve-border pb-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider">
                  <Shield className="h-3.5 w-3.5 text-eve-accent" />
                  Jump Clones &amp; Implants
                </span>
                <span className="num-mono inline-flex items-center gap-1 text-xs text-eve-accent">
                  <Clock className="h-3 w-3" />
                  {cooldownText}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase text-eve-muted">
                    Active Implants ({data?.clones.activeImplants.length ?? 0})
                  </div>
                  <div className="max-h-28 space-y-1 overflow-y-auto text-xs">
                    {(data?.clones.activeImplants ?? []).length === 0 ? (
                      <div className="text-eve-muted">No implants detected.</div>
                    ) : (
                      data?.clones.activeImplants.map((imp) => (
                        <div key={imp.typeId} className="flex items-center gap-1.5 text-eve-text">
                          <Cpu className="h-3 w-3 text-eve-accent" />
                          <span className="truncate">{imp.name}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div>
                  <div className="mb-1 text-[11px] font-semibold uppercase text-eve-muted">
                    Jump Clones ({data?.clones.jumpClones.length ?? 0})
                  </div>
                  <div className="max-h-64 space-y-1 overflow-y-auto text-xs">
                    {(data?.clones.jumpClones ?? []).length === 0 ? (
                      <div className="text-eve-muted">No jump clones found.</div>
                    ) : (
                      (data?.clones.jumpClones ?? []).map((jc) => {
                        const isExpanded = expandedCloneIds.has(jc.jumpCloneId);
                        const resolvedImplants: ImplantDetailDto[] =
                          jc.implantDetails ??
                          jc.implants.map((typeId) => ({
                            typeId,
                            name: `Implant #${typeId}`,
                            slot: null,
                            bonuses: {
                              charisma: 0,
                              intelligence: 0,
                              memory: 0,
                              perception: 0,
                              willpower: 0
                            }
                          }));
                        return (
                          <div key={jc.jumpCloneId} className="border border-eve-border/70 bg-eve-bg/40">
                            <button
                              type="button"
                              aria-expanded={isExpanded}
                              onClick={() => toggleCloneExpanded(jc.jumpCloneId)}
                              className="flex w-full items-center justify-between gap-2 px-2 py-1.5 text-left text-eve-text hover:bg-eve-elevated/60"
                            >
                              <span className="flex min-w-0 items-center gap-1.5">
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-eve-accent" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-eve-muted" />
                                )}
                                <span className="truncate font-medium">
                                  {jc.name || `Clone #${jc.jumpCloneId}`}
                                </span>
                              </span>
                              <span className="num-mono shrink-0 text-eve-muted">
                                {jc.locationName ?? `Loc ${jc.locationId}`} ({jc.implants.length} imp)
                              </span>
                            </button>
                            {isExpanded && (
                              <div className="space-y-1 border-t border-eve-border/60 bg-eve-panel/50 px-3 py-2">
                                {resolvedImplants.length === 0 ? (
                                  <div className="text-[11px] text-eve-muted">
                                    No implants installed in this clone.
                                  </div>
                                ) : (
                                  resolvedImplants.map((imp, idx) => {
                                    const bonusParts: string[] = [];
                                    if (imp.bonuses.charisma) bonusParts.push(`+${imp.bonuses.charisma} CHA`);
                                    if (imp.bonuses.intelligence) bonusParts.push(`+${imp.bonuses.intelligence} INT`);
                                    if (imp.bonuses.memory) bonusParts.push(`+${imp.bonuses.memory} MEM`);
                                    if (imp.bonuses.perception) bonusParts.push(`+${imp.bonuses.perception} PER`);
                                    if (imp.bonuses.willpower) bonusParts.push(`+${imp.bonuses.willpower} WIL`);
                                    return (
                                      <div
                                        key={`${jc.jumpCloneId}-${imp.typeId}-${idx}`}
                                        className="flex items-center justify-between gap-2 text-[11px]"
                                      >
                                        <span className="flex min-w-0 items-center gap-1.5 text-eve-text">
                                          <Cpu className="h-3 w-3 shrink-0 text-eve-accent" />
                                          {imp.slot !== null && (
                                            <span className="num-mono shrink-0 border border-eve-border bg-eve-bg px-1 py-0.5 text-[10px] text-eve-muted">
                                              S{imp.slot}
                                            </span>
                                          )}
                                          <span className="truncate">{imp.name}</span>
                                        </span>
                                        {bonusParts.length > 0 && (
                                          <span className="num-mono shrink-0 text-[10px] text-eve-accent">
                                            {bonusParts.join(', ')}
                                          </span>
                                        )}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {activeTab === 'overview' && <AllPilotsOverviewTab />}

      {activeTab === 'corporation' && (
        <div className="flex flex-col gap-3 text-xs">
          <div className="photon-panel flex items-center justify-between px-4 py-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-muted">
              Corporation Scope
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCorpScope('active')}
                className={`border px-2.5 py-1 text-[11px] font-semibold ${
                  corpScope === 'active'
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Active Pilot&apos;s Corp
              </button>
              <button
                type="button"
                onClick={() => setCorpScope('all')}
                className={`border px-2.5 py-1 text-[11px] font-semibold ${
                  corpScope === 'all'
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                All Characters&apos; Corps ({allCorps.length})
              </button>
            </div>
          </div>

          {corpScope === 'all' ? (
            allCorps.length === 0 ? (
              <div className="photon-panel p-8 text-center text-eve-muted">
                No corporations found across registered characters.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {allCorps.map((corp) => (
                  <div key={corp.corporationId} className="photon-panel flex flex-col gap-3 p-4">
                    <div className="flex items-center gap-3 border-b border-eve-border pb-3">
                      <EveIcon
                        path={`corporations/${corp.corporationId}/logo?size=64`}
                        size={48}
                        alt={corp.name}
                        className="border border-eve-accent/50 bg-eve-bg"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-eve-text">{corp.name}</span>
                          <span className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-bold text-eve-accent">
                            [{corp.ticker}]
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-eve-muted">
                          CEO: <span className="text-eve-text">{corp.ceoName}</span> • Members:{' '}
                          <span className="num-mono text-eve-text">{corp.memberCount.toLocaleString()}</span> • Tax:{' '}
                          <span className="num-mono text-eve-text">{(corp.taxRate * 100).toFixed(1)}%</span>
                        </div>
                        <div className="mt-0.5 text-[10px] text-eve-muted">
                          HQ: <span className="text-eve-text">{corp.homeStationName ?? 'N/A'}</span>
                          {corp.dateFounded && (
                            <> • Created: <span className="text-eve-text">{new Date(corp.dateFounded).toLocaleDateString()}</span></>
                          )}
                          {corp.warEligible && (
                            <span className="ml-1.5 border border-eve-warning/50 bg-eve-warning/10 px-1 py-0 text-[9px] text-eve-warning">
                              War Eligible
                            </span>
                          )}
                        </div>
                        {corp.pilots && corp.pilots.length > 0 && (
                          <div className="mt-1 text-[10px] text-eve-accent">
                            Pilots: {corp.pilots.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    {corp.description && (
                      <div className="max-h-20 overflow-y-auto whitespace-pre-wrap border border-eve-border/60 bg-eve-bg/50 p-2 text-[10px] text-eve-muted">
                        {corp.description.replace(/<[^>]+>/g, '')}
                      </div>
                    )}
                    {corp.wallets && corp.wallets.length > 0 && (
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {corp.wallets.map((w) => (
                          <div key={w.division} className="border border-eve-border bg-eve-bg/60 p-1.5">
                            <div className="text-[9px] uppercase text-eve-muted">Div {w.division}</div>
                            <div className="num-mono text-[11px] font-bold text-eve-success">
                              {formatIsk(w.balance, true)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    {corp.combatStats && <CombatStatsGrid stats={corp.combatStats} compact />}
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="photon-panel flex flex-col gap-4 p-4">
              {orgData?.corporation ? (
                <>
                  <div className="flex flex-wrap items-center gap-4 border-b border-eve-border pb-4">
                    <EveIcon
                      path={`corporations/${orgData.corporation.corporationId}/logo?size=128`}
                      size={64}
                      alt={orgData.corporation.name}
                      className="border border-eve-accent/50 bg-eve-bg"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-eve-text">
                          {orgData.corporation.name}
                        </span>
                        <span className="border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] font-bold text-eve-accent">
                          [{orgData.corporation.ticker}]
                        </span>
                        {orgData.corporation.warEligible && (
                          <span className="border border-eve-warning/60 bg-eve-warning/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-eve-warning">
                            War Eligible
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-eve-muted">
                        CEO: <span className="text-eve-text">{orgData.corporation.ceoName}</span> •
                        Headquarters: <span className="text-eve-text">{orgData.corporation.homeStationName ?? 'N/A'}</span>
                        {orgData.corporation.allianceName && (
                          <>
                            {' '}• Alliance:{' '}
                            <span className="text-eve-accent">{orgData.corporation.allianceName}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <Kpi title="Members" value={orgData.corporation.memberCount.toLocaleString()} accent />
                    <Kpi title="Tax Rate" value={`${(orgData.corporation.taxRate * 100).toFixed(1)}%`} />
                    <Kpi
                      title="Creation Date"
                      value={
                        orgData.corporation.dateFounded
                          ? new Date(orgData.corporation.dateFounded).toLocaleDateString()
                          : 'N/A'
                      }
                    />
                    <Kpi
                      title="Shares"
                      value={orgData.corporation.shares?.toLocaleString() ?? 'N/A'}
                    />
                  </div>

                  {orgData.corporation.combatStats && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                        Corporation Combat Statistics
                      </div>
                      <CombatStatsGrid stats={orgData.corporation.combatStats} />
                    </div>
                  )}

                  {orgData.corporation.wallets && orgData.corporation.wallets.length > 0 && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                        Corporation Wallet Divisions
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
                        {orgData.corporation.wallets.map((w) => (
                          <div key={w.division} className="border border-eve-border bg-eve-bg/60 p-2">
                            <div className="text-[10px] uppercase text-eve-muted">Div {w.division}</div>
                            <div className="num-mono mt-0.5 text-xs font-bold text-eve-success">
                              {formatIsk(w.balance, true)}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {orgData.corporation.description && (
                    <div className="border border-eve-border bg-eve-bg/50 p-3">
                      <div className="mb-1 text-[10px] font-semibold uppercase text-eve-muted">
                        Description
                      </div>
                      <div className="max-h-40 overflow-y-auto whitespace-pre-wrap text-[11px] text-eve-text">
                        {orgData.corporation.description.replace(/<[^>]+>/g, '')}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="p-8 text-center text-eve-muted">
                  No corporation data available. Select a character and click Sync ESI.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === 'alliance' && (
        <div className="photon-panel flex flex-col gap-4 p-4 text-xs">
          {orgData?.alliance ? (
            <>
              <div className="flex flex-wrap items-center gap-4 border-b border-eve-border pb-4">
                <EveIcon
                  path={`alliances/${orgData.alliance.allianceId}/logo?size=128`}
                  size={64}
                  alt={orgData.alliance.name}
                  className="border border-eve-accent/50 bg-eve-bg"
                />
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-eve-text">
                      {orgData.alliance.name}
                    </span>
                    <span className="border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] font-bold text-eve-accent">
                      &lt;{orgData.alliance.ticker}&gt;
                    </span>
                  </div>
                  <div className="text-[11px] text-eve-muted">
                    Executor Corporation:{' '}
                    <span className="text-eve-text">
                      {orgData.alliance.executorCorpName ?? 'N/A'}
                    </span>
                    {orgData.alliance.executorCeoName && (
                      <>
                        {' '}• Executor CEO:{' '}
                        <span className="text-eve-accent">{orgData.alliance.executorCeoName}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <Kpi
                  title="Member Corporations"
                  value={orgData.alliance.memberCorporationsCount.toLocaleString()}
                  accent
                />
                <Kpi
                  title="Total Members (Listed)"
                  value={orgData.alliance.totalMembers.toLocaleString()}
                />
                <Kpi
                  title="Creation Date"
                  value={
                    orgData.alliance.dateFounded
                      ? new Date(orgData.alliance.dateFounded).toLocaleDateString()
                      : 'N/A'
                  }
                />
                <Kpi title="Alliance ID" value={String(orgData.alliance.allianceId)} />
              </div>

              {orgData.alliance.combatStats && (
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                    Alliance Combat Statistics
                  </div>
                  <CombatStatsGrid stats={orgData.alliance.combatStats} />
                </div>
              )}

              {orgData.alliance.memberCorporations.length > 0 && (
                <div>
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                    Member Corporations ({orgData.alliance.memberCorporations.length}
                    {orgData.alliance.memberCorporationsCount >
                    orgData.alliance.memberCorporations.length
                      ? ` of ${orgData.alliance.memberCorporationsCount}`
                      : ''}
                    )
                  </div>
                  <div className="max-h-72 overflow-y-auto border border-eve-border">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase text-eve-muted">
                        <tr className="border-b border-eve-border">
                          <th className="px-3 py-2">Corporation</th>
                          <th className="px-3 py-2">Ticker</th>
                          <th className="px-3 py-2">CEO</th>
                          <th className="px-3 py-2 text-right">Members</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-eve-border/40">
                        {orgData.alliance.memberCorporations.map((mc) => (
                          <tr key={mc.corporationId} className="hover:bg-eve-elevated/40">
                            <td className="px-3 py-1.5">
                              <div className="flex items-center gap-2">
                                <EveIcon
                                  path={`corporations/${mc.corporationId}/logo?size=32`}
                                  size={20}
                                  alt={mc.name}
                                />
                                <span className="font-semibold text-eve-text">{mc.name}</span>
                                {mc.isExecutor && (
                                  <span className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0 text-[9px] font-bold uppercase text-eve-accent">
                                    Executor
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-1.5 font-mono text-eve-accent">[{mc.ticker}]</td>
                            <td className="px-3 py-1.5 text-eve-muted">{mc.ceoName}</td>
                            <td className="num-mono px-3 py-1.5 text-right text-eve-text">
                              {mc.memberCount.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="p-8 text-center text-eve-muted">
              The selected character&apos;s corporation is not in an Alliance.
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  );
}

type OrgCombatStats = NonNullable<
  NonNullable<CorpAllianceDetailDto['corporation']>['combatStats']
>;

function CombatStatsGrid({ stats, compact = false }: { stats: OrgCombatStats; compact?: boolean }) {
  const items: Array<{ label: string; value: string; sub?: string; tone?: 'success' | 'danger' | 'accent' }> = [];
  if (stats.totalKills > 0) {
    items.push({
      label: 'Total Kills',
      value: stats.totalKills.toLocaleString(),
      sub: stats.iskDestroyed > 0 ? `Destroyed: ${formatIsk(stats.iskDestroyed, true)}` : undefined,
      tone: 'success'
    });
  }
  if (stats.totalLosses > 0) {
    items.push({
      label: 'Total Losses',
      value: stats.totalLosses.toLocaleString(),
      sub: stats.iskLost > 0 ? `Lost: ${formatIsk(stats.iskLost, true)}` : undefined,
      tone: 'danger'
    });
  }
  if (stats.topKillerName && stats.topKillerKills > 0) {
    items.push({
      label: 'Most Kills By',
      value: stats.topKillerName,
      sub: `${stats.topKillerKills.toLocaleString()} kills`,
      tone: 'accent'
    });
  }
  if (stats.topShipName && stats.topShipKills > 0) {
    items.push({
      label: 'Top Ship',
      value: stats.topShipName,
      sub: `${stats.topShipKills.toLocaleString()} kills`
    });
  }
  if (items.length === 0) return null;

  return (
    <div className={`grid grid-cols-2 gap-2 ${compact ? 'sm:grid-cols-2' : 'lg:grid-cols-4'}`}>
      {items.map((it) => (
        <div key={it.label} className="border border-eve-border bg-eve-bg/60 p-2">
          <div className="text-[10px] uppercase tracking-wider text-eve-muted">{it.label}</div>
          <div
            className={`num-mono mt-0.5 truncate text-xs font-bold ${
              it.tone === 'success'
                ? 'text-eve-success'
                : it.tone === 'danger'
                  ? 'text-eve-danger'
                  : it.tone === 'accent'
                    ? 'text-eve-accent'
                    : 'text-eve-text'
            }`}
          >
            {it.value}
          </div>
          {it.sub && <div className="num-mono mt-0.5 truncate text-[10px] text-eve-muted">{it.sub}</div>}
        </div>
      ))}
    </div>
  );
}

function Kpi({
  title,
  value,
  sub,
  accent = false
}: {
  title: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="photon-panel p-2.5">
      <div className="text-[10px] uppercase tracking-wider text-eve-muted">{title}</div>
      <div className={`num-mono mt-1 truncate text-sm font-bold ${accent ? 'text-eve-accent' : 'text-eve-text'}`}>
        {value}
      </div>
      {sub && <div className="num-mono mt-0.5 truncate text-[10px] text-eve-muted">{sub}</div>}
    </div>
  );
}
