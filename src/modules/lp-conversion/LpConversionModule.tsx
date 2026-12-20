import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Award, Loader2, RefreshCw, Search, X } from 'lucide-react';
import { TRADE_HUBS } from '@shared/constants/eve';
import type { ModuleProps } from '@shared/types/module';
import type { CharacterLpBalanceDto, LpOfferDto } from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { formatIsk } from '@/core/utils/format';

const LP_FACTIONS: Array<{ faction: string; corps: Array<{ id: number; name: string }> }> = [
  {
    faction: 'Independent & CONCORD',
    corps: [
      { id: 1000130, name: 'Sisters of EVE' },
      { id: 1000125, name: 'CONCORD' },
      { id: 1000137, name: 'DED' },
      { id: 1000129, name: 'Outer Ring Excavations' },
      { id: 1000160, name: 'Thukker Mix' },
      { id: 1000138, name: "Mordu's Legion" },
      { id: 1000513, name: 'Nexus FreeNet' }
    ]
  },
  {
    faction: 'Caldari State',
    corps: [
      { id: 1000035, name: 'Caldari Navy' },
      { id: 1000180, name: 'State Protectorate' },
      { id: 1000003, name: 'Kaalakiota Corporation' },
      { id: 1000009, name: 'Ishukone Corporation' },
      { id: 1000006, name: 'Lai Dai Corporation' }
    ]
  },
  {
    faction: 'Gallente Federation',
    corps: [
      { id: 1000120, name: 'Federation Navy' },
      { id: 1000181, name: 'Federal Defense Union' },
      { id: 1000115, name: 'Duvolle Laboratories' },
      { id: 1000110, name: 'CreoDron' }
    ]
  },
  {
    faction: 'Amarr Empire',
    corps: [
      { id: 1000179, name: '24th Imperial Crusade' },
      { id: 1000084, name: 'Amarr Navy' },
      { id: 1000092, name: 'Ministry of Internal Order' },
      { id: 1000064, name: 'Carthum Conglomerate' }
    ]
  },
  {
    faction: 'Minmatar Republic',
    corps: [
      { id: 1000051, name: 'Republic Fleet' },
      { id: 1000182, name: 'Tribal Liberation Force' },
      { id: 1000049, name: 'Brutor Tribe' },
      { id: 1000055, name: 'Boundless Creation' }
    ]
  },
  {
    faction: 'Pirate Factions',
    corps: [
      { id: 1000127, name: 'Guristas' },
      { id: 1000135, name: 'Serpentis Corporation' },
      { id: 1000134, name: 'Blood Raiders' },
      { id: 1000124, name: 'Angel Cartel' },
      { id: 1000136, name: "Sansha's Nation" }
    ]
  }
];

const KNOWN_LP_CORPS: Array<{ id: number; name: string }> = LP_FACTIONS.flatMap((f) => f.corps);

function fuzzyScore(query: string, target: string): number {
  const q = query.toLowerCase().trim();
  const t = target.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800;
  if (t.includes(q)) return 600;
  // Subsequence + bigram overlap so typos like "tukker" -> "Thukker Mix" score high
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  const subseqRatio = qi / q.length;
  let bigrams = 0;
  for (let i = 0; i < q.length - 1; i++) {
    if (t.includes(q.slice(i, i + 2))) bigrams++;
  }
  const bigramRatio = q.length > 1 ? bigrams / (q.length - 1) : 0;
  const score = subseqRatio * 300 + bigramRatio * 250;
  return score >= 180 ? score : 0;
}

type SortKey = 'typeName' | 'lpCost' | 'iskCost' | 'netProfit' | 'iskPerLp';

function LpItemSearchInput({
  onSelectItem,
  onClear
}: {
  onSelectItem: (item: { typeId: number; typeName: string }) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Array<{ typeId: number; typeName: string }>>([]);
  const skipNextRef = useRef(false);

  useEffect(() => {
    if (skipNextRef.current) {
      skipNextRef.current = false;
      return;
    }
    const q = query.trim();
    if (q.length < 2) {
      setHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void window.eveLens.market
        .searchLpItems(q, 15)
        .then((rows) => setHits(rows))
        .catch(() => setHits([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <div className="relative flex-1 min-w-[170px]">
      <Search className="w-3.5 h-3.5 text-eve-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
      <input
        type="text"
        value={query}
        onChange={(e) => {
          const val = e.target.value;
          setQuery(val);
          if (!val.trim()) onClear();
        }}
        placeholder="Search items across stores..."
        className="w-full border border-eve-border bg-eve-bg pl-8 pr-7 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
      />
      {query && (
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setHits([]);
            onClear();
          }}
          className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
          title="Clear"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
      {hits.length > 0 && (
        <div className="absolute z-20 left-0 mt-1 w-72 border border-eve-border-strong bg-eve-panel shadow-xl max-h-60 overflow-auto">
          {hits.map((item) => (
            <button
              key={item.typeId}
              type="button"
              onClick={() => {
                skipNextRef.current = true;
                setQuery(item.typeName);
                setHits([]);
                onSelectItem(item);
              }}
              className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-eve-text hover:bg-eve-elevated"
            >
              <EveIcon path={`types/${item.typeId}/icon?size=32`} size={16} alt={item.typeName} />
              <span className="truncate">{item.typeName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function LpConversionModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [selectedCharId, setSelectedCharId] = useState<number | null>(activeCharacterId);
  useEffect(() => {
    if (selectedCharId === null && (activeCharacterId !== null || characters.length > 0)) {
      setSelectedCharId(activeCharacterId ?? characters[0]?.characterId ?? null);
    }
  }, [activeCharacterId, characters, selectedCharId]);
  const effectiveCharId = selectedCharId ?? activeCharacterId ?? characters[0]?.characterId ?? null;

  const [corpId, setCorpId] = useState<number>(1000130);
  const [selectedFaction, setSelectedFaction] = useState<string>('All');
  const [corpName, setCorpName] = useState<string>('Sisters of EVE');
  const [corpQuery, setCorpQuery] = useState('');
  const [corpHits, setCorpHits] = useState<Array<{ id: number; name: string }>>([]);
  const [npcCorps, setNpcCorps] = useState<Array<{ id: number; name: string }>>(KNOWN_LP_CORPS);

  const [regionId, setRegionId] = useState<number>(TRADE_HUBS[0].regionId);
  const [priceMode, setPriceMode] = useState<'buy' | 'sell'>('buy');
  const [searchQuery, setSearchQuery] = useState('');
  const [itemHits, setItemHits] = useState<Array<{ typeId: number; typeName: string }>>([]);
  const [minIskPerLp, setMinIskPerLp] = useState('0');

  const [offers, setOffers] = useState<LpOfferDto[]>([]);
  const [viewMode, setViewMode] = useState<'store' | 'top50' | 'search'>('store');
  const [confirmTop50Open, setConfirmTop50Open] = useState(false);
  const [loading, setLoading] = useState(false);
  const [scanProgress, setScanProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [balances, setBalances] = useState<CharacterLpBalanceDto[]>([]);
  const [scopeMissing, setScopeMissing] = useState(false);

  const [sortKey, setSortKey] = useState<SortKey>('iskPerLp');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const loadSeqRef = useRef(0);
  const loadOffers = useCallback(async (targetCorpId: number, targetRegionId: number) => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    setOffers([]);
    try {
      const data = await window.eveLens.market.getLpOffers(targetCorpId, targetRegionId);
      if (seq === loadSeqRef.current) {
        setOffers(data);
      }
    } catch (err) {
      if (seq === loadSeqRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to load LP store offers.');
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (viewMode !== 'store') return;
    void loadOffers(corpId, regionId);
  }, [corpId, regionId, viewMode, loadOffers]);

  const loadTop50 = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    setViewMode('top50');
    setLoading(true);
    setError(null);
    setOffers([]);
    try {
      const targetCorps =
        balances.length > 0
          ? [...balances]
              .filter((b) => b.loyaltyPoints > 0)
              .sort((a, b) => b.loyaltyPoints - a.loyaltyPoints)
              .map((b) => ({ id: b.corporationId, name: b.corporationName }))
          : KNOWN_LP_CORPS.slice(0, 8);
      setScanProgress({ done: 0, total: targetCorps.length });
      const collected: LpOfferDto[] = [];
      for (let i = 0; i < targetCorps.length; i += 1) {
        if (seq !== loadSeqRef.current) return;
        const c = targetCorps[i];
        try {
          const list = await window.eveLens.market.getLpOffers(c.id, regionId);
          collected.push(...list.map((o) => ({ ...o, corporationName: c.name })));
        } catch {
          // skip failed store
        }
        if (seq === loadSeqRef.current) {
          setScanProgress({ done: i + 1, total: targetCorps.length });
        }
      }
      if (seq !== loadSeqRef.current) return;
      const flat = collected
        .filter((o) => o.lpCost > 0 && o.iskPerLpSell > 0)
        .sort((a, b) => b.iskPerLpSell - a.iskPerLpSell)
        .slice(0, 50);
      setOffers(flat);
    } catch (err) {
      if (seq === loadSeqRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to scan LP stores.');
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
        setScanProgress(null);
      }
    }
  }, [balances, regionId]);

  useEffect(() => {
    const q = searchQuery.trim();
    if (q.length < 2) {
      setItemHits([]);
      if (viewMode === 'search') setViewMode('store');
      return;
    }
    const timer = window.setTimeout(() => {
      void window.eveLens.market
        .searchLpItems(q, 15)
        .then((rows) => {
          setItemHits(rows);
        })
        .catch(() => setItemHits([]));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery, viewMode]);

  const selectSearchedItem = useCallback(
    async (item: { typeId: number; typeName: string }) => {
      const seq = ++loadSeqRef.current;
      setItemHits([]);
      setSearchQuery(item.typeName);
      setMinIskPerLp('');
      setViewMode('search');
      setLoading(true);
      setError(null);
      setOffers([]);
      try {
        const res = await window.eveLens.market.findStoresForType(item.typeId, regionId);
        if (seq === loadSeqRef.current) {
          setOffers(res);
        }
      } catch (err) {
        if (seq === loadSeqRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to look up stores for item.');
        }
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [regionId]
  );

  useEffect(() => {
    if (!effectiveCharId) {
      setBalances([]);
      setScopeMissing(false);
      return;
    }
    void (async () => {
      try {
        const res = await window.eveLens.market.getCharacterLp(effectiveCharId);
        setBalances(res.balances);
        setScopeMissing(Boolean(res.scopeMissing));
      } catch {
        setBalances([]);
      }
    })();
  }, [effectiveCharId]);

  useEffect(() => {
    void window.eveLens.market
      .listNpcCorporations()
      .then((list) => {
        if (!Array.isArray(list) || list.length === 0) return;
        const merged = [...KNOWN_LP_CORPS];
        const seen = new Set(merged.map((c) => c.id));
        for (const c of list) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            merged.push(c);
          }
        }
        setNpcCorps(merged);
      })
      .catch(() => {});
  }, []);

  // Live fuzzy suggestions restricted strictly to official NPC corporations (debounced so fast typing never drops keys)
  useEffect(() => {
    const trimmed = corpQuery.trim();
    if (trimmed.length < 2) {
      setCorpHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      const localMatches = npcCorps
        .map((c) => ({ ...c, score: fuzzyScore(trimmed, c.name) }))
        .filter((c) => c.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map(({ id, name }) => ({ id, name }));
      setCorpHits(localMatches);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [corpQuery, npcCorps]);

  const handleSort = (key: string) => {
    const k = key as SortKey;
    if (sortKey === k) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(k);
      setSortDir('desc');
    }
  };

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const minRatio = Number(minIskPerLp) || 0;
    const filtered = offers.filter((o) => {
      const ratio = priceMode === 'buy' ? o.iskPerLpBuy : o.iskPerLpSell;
      if (ratio < minRatio) return false;
      if (q && !o.typeName.toLowerCase().includes(q) && !o.groupName.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });

    filtered.sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1;
      if (sortKey === 'typeName') return a.typeName.localeCompare(b.typeName) * mul;
      if (sortKey === 'lpCost') return (a.lpCost - b.lpCost) * mul;
      if (sortKey === 'iskCost') return (a.iskCost - b.iskCost) * mul;
      if (sortKey === 'netProfit') {
        const ap = priceMode === 'buy' ? a.netProfitBuy : a.netProfitSell;
        const bp = priceMode === 'buy' ? b.netProfitBuy : b.netProfitSell;
        return (ap - bp) * mul;
      }
      const ar = priceMode === 'buy' ? a.iskPerLpBuy : a.iskPerLpSell;
      const br = priceMode === 'buy' ? b.iskPerLpBuy : b.iskPerLpSell;
      return (ar - br) * mul;
    });

    return filtered;
  }, [offers, searchQuery, minIskPerLp, priceMode, sortKey, sortDir]);

  return (
    <div className="flex flex-col h-full gap-3 p-4 overflow-hidden">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-text">
            <Award className="h-4 w-4 text-eve-accent" />
            <span>LP Conversion Optimizer</span>
            <span className="ml-1 inline-flex items-center gap-1.5 border border-eve-accent bg-eve-accent-muted px-2 py-0.5 text-[11px] font-medium normal-case tracking-normal text-eve-accent">
              <EveIcon path={`corporations/${corpId}/logo?size=32`} size={14} alt={corpName} />
              {corpName}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-eve-muted">
            Showing LP store offers for <span className="text-eve-text font-medium">{corpName}</span> against live trade hub orders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {characters.length > 0 && (
            <select
              value={effectiveCharId ?? ''}
              onChange={(e) => setSelectedCharId(e.target.value ? Number(e.target.value) : null)}
              aria-label="Select character"
              className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text"
            >
              {characters.map((c) => (
                <option key={c.characterId} value={c.characterId}>
                  {c.characterName}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => void loadOffers(corpId, regionId)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync LP Store
          </button>
        </div>
      </div>

      {/* Character LP Balances (if available) */}
      {balances.length > 0 && (
        <div className="photon-panel flex flex-wrap items-center gap-1.5 p-2">
          <span className="text-[11px] text-eve-muted mr-1">Pilot LP:</span>
          {balances.slice(0, 8).map((b) => (
            <button
              key={b.corporationId}
              type="button"
              onClick={() => {
                setCorpId(b.corporationId);
                setCorpName(b.corporationName);
              }}
              className={`px-2 py-1 text-[11px] border transition-colors ${
                corpId === b.corporationId
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-text hover:border-eve-border-strong'
              }`}
            >
              {b.corporationName}: <span className="num-mono">{b.loyaltyPoints.toLocaleString()} LP</span>
            </button>
          ))}
        </div>
      )}

      {scanProgress && (
        <div className="photon-panel border-eve-warning px-3 py-2">
          <div className="mb-1 flex items-center justify-between text-[11px] text-eve-warning">
            <span>Scanning wallet LP stores...</span>
            <div className="flex items-center gap-2">
              <span>
                {scanProgress.done} / {scanProgress.total} stores
              </span>
              <button
                type="button"
                onClick={() => {
                  loadSeqRef.current++;
                  setLoading(false);
                  setScanProgress(null);
                  setViewMode('store');
                }}
                className="border border-eve-warning px-1.5 py-0.5 text-[10px] hover:bg-amber-500/20"
              >
                Cancel
              </button>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden bg-eve-bg">
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{
                width: `${scanProgress.total > 0 ? Math.round((scanProgress.done / scanProgress.total) * 100) : 0}%`
              }}
            />
          </div>
        </div>
      )}

      {corpId === 1000513 && (
        <div className="border border-eve-accent bg-eve-accent-muted px-3 py-2 text-xs text-eve-accent">
          Nexus FreeNet (Winter Nexus) uses physical event tokens in your hangar rather than LP in your wallet.
        </div>
      )}

      {scopeMissing && activeCharacterId && (
        <div className="border border-eve-warning bg-amber-950/40 px-3 py-1.5 text-[11px] text-amber-200">
          Character LP balances require ESI scope <code className="font-mono">esi-characters.read_loyalty.v1</code>; public LP stores still work below.
        </div>
      )}

      {/* Controls */}
      <div className="photon-panel flex flex-wrap items-center gap-2 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedFaction}
            onChange={(e) => {
              const nextFaction = e.target.value;
              setSelectedFaction(nextFaction);
              const pool =
                nextFaction === 'All'
                  ? [...npcCorps].sort((a, b) => a.name.localeCompare(b.name))
                  : (LP_FACTIONS.find((f) => f.faction === nextFaction)?.corps ?? []);
              const firstCorp = pool[0];
              if (firstCorp) {
                setCorpId(firstCorp.id);
                setCorpName(firstCorp.name);
              }
            }}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
          >
            <option value="All">All Factions</option>
            {LP_FACTIONS.map((f) => (
              <option key={f.faction} value={f.faction}>
                {f.faction}
              </option>
            ))}
          </select>
          <span className="text-xs text-eve-muted">&raquo;</span>
          <select
            value={corpId}
            onChange={(e) => {
              const nextId = Number(e.target.value);
              const pool =
                selectedFaction === 'All'
                  ? npcCorps
                  : (LP_FACTIONS.find((f) => f.faction === selectedFaction)?.corps ?? []);
              const corp = pool.find((c) => c.id === nextId);
              if (corp) {
                setCorpId(corp.id);
                setCorpName(corp.name);
              }
            }}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
          >
            {(selectedFaction === 'All'
              ? [...npcCorps].sort((a, b) => a.name.localeCompare(b.name))
              : (LP_FACTIONS.find((f) => f.faction === selectedFaction)?.corps ?? [])
            ).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="relative">
          <input
            type="text"
            value={corpQuery}
            onChange={(e) => setCorpQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && corpHits.length > 0) {
                setCorpId(corpHits[0].id);
                setCorpName(corpHits[0].name);
                setCorpQuery('');
                setCorpHits([]);
              }
            }}
            placeholder="Search LP Store"
            className="w-52 border border-eve-border bg-eve-bg pl-2.5 pr-7 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
          />
          {corpQuery && (
            <button
              type="button"
              onClick={() => {
                setCorpQuery('');
                setCorpHits([]);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-eve-muted hover:text-eve-text"
              title="Clear"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          {corpHits.length > 0 && (
            <div className="absolute z-20 left-0 mt-1 w-64 border border-eve-border-strong bg-eve-panel shadow-xl max-h-52 overflow-auto">
              {corpHits.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    setCorpId(c.id);
                    setCorpName(c.name);
                    setCorpQuery('');
                    setCorpHits([]);
                  }}
                  className="w-full text-left px-2.5 py-1.5 text-xs text-eve-text hover:bg-eve-elevated"
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
        </div>

        <select
          value={regionId}
          onChange={(e) => setRegionId(Number(e.target.value))}
          className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
        >
          {TRADE_HUBS.map((h) => (
            <option key={h.regionId} value={h.regionId}>
              {h.shortName}
            </option>
          ))}
        </select>

        <div className="flex items-center divide-x divide-eve-border border border-eve-border overflow-hidden">
          <button
            type="button"
            onClick={() => setPriceMode('buy')}
            className={`px-2.5 py-1 text-xs ${
              priceMode === 'buy' ? 'bg-eve-accent-muted text-eve-accent font-semibold' : 'bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            Instant Buy
          </button>
          <button
            type="button"
            onClick={() => setPriceMode('sell')}
            className={`px-2.5 py-1 text-xs ${
              priceMode === 'sell' ? 'bg-eve-accent-muted text-eve-accent font-semibold' : 'bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            Sell Order
          </button>
        </div>

        <input
          type="number"
          value={minIskPerLp}
          onChange={(e) => setMinIskPerLp(e.target.value)}
          placeholder="Min ISK/LP"
          className="w-24 border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
          title="Minimum ISK per LP"
        />

        <LpItemSearchInput
          onSelectItem={(item) => void selectSearchedItem(item)}
          onClear={() => {
            setSearchQuery('');
            if (viewMode === 'search') setViewMode('store');
          }}
        />

        <button
          type="button"
          disabled={loading}
          onClick={() => setConfirmTop50Open(true)}
          title="Scan LP in wallet and show the top 50 best ISK/LP items across all stores"
          className={`inline-flex items-center gap-1 border px-2.5 py-1 text-xs font-semibold disabled:opacity-50 ${
            viewMode === 'top50'
              ? 'border-eve-warning bg-amber-500/20 text-eve-warning'
              : 'border-eve-border bg-eve-bg text-eve-text hover:border-eve-accent'
          }`}
        >
          <Award className="h-3.5 w-3.5 text-eve-warning" />
          {scanProgress ? `Scanning ${scanProgress.done}/${scanProgress.total}...` : 'Top 50'}
        </button>

        {viewMode === 'search' && offers.length > 0 && (
          <button
            type="button"
            onClick={() => {
              const corpIds = Array.from(new Set(offers.map((o) => o.corporationId)));
              window.dispatchEvent(
                new CustomEvent('eveLens:openStructuresForLp', {
                  detail: { corpIds, itemName: searchQuery }
                })
              );
            }}
            className="inline-flex items-center gap-1 border border-eve-accent bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-elevated"
          >
            Show in Structure Browser
          </button>
        )}
      </div>

      {error && (
        <div className="border border-eve-danger bg-rose-950/60 px-3 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      <div className="photon-panel flex-1 overflow-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead className="sticky top-0 bg-eve-panel text-eve-muted uppercase text-[10px] border-b border-eve-border">
            <tr>
              <SortableHeader label="Reward Item" field="typeName" activeField={sortKey} direction={sortDir} onSort={handleSort} />
              <th className="py-2 px-3">NPC Corp</th>
              <th className="py-2 px-3">Qty</th>
              <SortableHeader label="LP Cost" field="lpCost" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <SortableHeader label="ISK Fee" field="iskCost" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <th className="py-2 px-3">Required Items</th>
              <th className="py-2 px-3 text-right">Hub Price</th>
              <SortableHeader label="Net Profit" field="netProfit" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
              <SortableHeader label="ISK / LP" field="iskPerLp" activeField={sortKey} direction={sortDir} onSort={handleSort} align="right" />
            </tr>
          </thead>
          <tbody className="divide-y divide-eve-border">
            {loading && offers.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-eve-muted">
                  <Loader2 className="w-4 h-4 animate-spin inline mr-2 text-eve-accent" />
                  Loading LP store &amp; fetching hub prices...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-eve-muted">
                  No LP offers match the current filter.
                </td>
              </tr>
            ) : (
              rows.map((o) => {
                const unitPrice = priceMode === 'buy' ? o.itemBuyPrice : o.itemSellPrice;
                const netProfit = priceMode === 'buy' ? o.netProfitBuy : o.netProfitSell;
                const iskPerLp = priceMode === 'buy' ? o.iskPerLpBuy : o.iskPerLpSell;
                return (
                  <tr key={o.offerId} className="hover:bg-eve-elevated">
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-2">
                        <EveIcon path={`types/${o.typeId}/icon?size=64`} size={24} alt={o.typeName} />
                        <div>
                          <div className="text-eve-text font-medium">{o.typeName}</div>
                          <div className="text-[10px] text-eve-muted">{o.groupName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-3 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 text-eve-text">
                        {(() => {
                          const rowCorpName =
                            (o as LpOfferDto & { corporationName?: string }).corporationName ??
                            npcCorps.find((c) => c.id === o.corporationId)?.name ??
                            corpName;
                          return (
                            <>
                              <EveIcon path={`corporations/${o.corporationId}/logo?size=32`} size={18} alt={rowCorpName} />
                              <span>{rowCorpName}</span>
                            </>
                          );
                        })()}
                      </div>
                    </td>
                    <td className="py-2 px-3 num-mono text-eve-text">x{o.quantity}</td>
                    <td className="py-2 px-3 text-right num-mono text-eve-warning">
                      {o.lpCost.toLocaleString()}
                    </td>
                    <td className="py-2 px-3 text-right num-mono text-eve-text">
                      {formatIsk(o.iskCost)}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-eve-muted">
                      {o.requiredItems.length === 0 ? (
                        <span className="text-eve-muted">None</span>
                      ) : (
                        <div>
                          {o.requiredItems.map((r) => (
                            <div key={r.typeId}>
                              {r.quantity}x {r.typeName}
                            </div>
                          ))}
                          <div className="text-[10px] text-eve-muted">
                            Cost: {formatIsk(o.requiredItemsCost)}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="py-2 px-3 text-right num-mono text-eve-text">
                      {unitPrice > 0 ? formatIsk(unitPrice * o.quantity) : '-'}
                    </td>
                    <td
                      className={`py-2 px-3 text-right num-mono ${
                        netProfit >= 0 ? 'text-eve-success' : 'text-eve-danger'
                      }`}
                    >
                      {formatIsk(netProfit)}
                    </td>
                    <td
                      className={`py-2 px-3 text-right num-mono font-semibold ${
                        iskPerLp >= 1500
                          ? 'text-eve-success'
                          : iskPerLp >= 800
                            ? 'text-eve-warning'
                            : iskPerLp > 0
                              ? 'text-eve-text'
                              : 'text-eve-danger'
                      }`}
                    >
                      {Math.round(iskPerLp).toLocaleString()}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {confirmTop50Open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel w-full max-w-md p-5 shadow-2xl">
            <h3 className="text-sm font-bold text-eve-warning">Scan All Wallet LP Stores?</h3>
            <p className="mt-2 text-xs text-eve-text">
              You are about to fetch LP offers and market prices for{' '}
              {balances.filter((b) => b.loyaltyPoints > 0).length || 8} stores. This is a large batch of data
              and can take a while on the first run (cached for 5 minutes afterward).
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmTop50Open(false)}
                className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmTop50Open(false);
                  void loadTop50();
                }}
                className="border border-eve-warning bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-eve-warning hover:bg-amber-500/30"
              >
                Continue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
