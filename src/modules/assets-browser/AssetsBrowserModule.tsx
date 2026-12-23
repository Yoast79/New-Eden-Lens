import { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, ChevronDown, ChevronRight, CornerDownRight, Navigation, RefreshCw, Search } from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import type { AssetItemDto } from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { LoadingOverlay } from '@/core/components/LoadingOverlay';
import {
  OwnerScopeSelector,
  ownerScopeToQueryParams,
  type OwnerScopeValue
} from '@/core/components/OwnerScopeSelector';
import { PilotSelector } from '@/core/components/PilotSelector';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { useAccounts } from '@/core/contexts/AccountContext';
import { usePlayerCorporations } from '@/core/hooks/usePlayerCorporations';
import { useSyncedOwnerScope, useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import {
  ASSET_ITEM_TAGS,
  ASSET_LOCATION_TAGS,
  getAssetLocationCategory,
  matchesAssetSearchQuery,
  matchesAssetTag,
  type AssetFilterTag
} from '@shared/utils/assetTags';
import { formatIsk } from '@/core/utils/format';
import { formatAutopilotStatus, getPilotName, resolveTargetPilotId } from '@/core/utils/targetPilot';

type AssetSortField = 'typeName' | 'characterName' | 'locationName' | 'quantity' | 'totalValue';

export function AssetsBrowserModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const playerCorps = usePlayerCorporations(characters);
  const [assets, setAssets] = useState<AssetItemDto[]>([]);
  const [ownerScope, setOwnerScope] = useSyncedOwnerScope({ kind: 'all_chars' });
  const [destCharId, setDestCharId] = useSyncedPilot({ syncGlobal: false });
  const [search, setSearch] = useState('');
  const [activeTags, setActiveTags] = useState<Set<AssetFilterTag>>(() => new Set());
  const [loading, setLoading] = useState(false);
  const [sortBy, setSortBy] = useState<AssetSortField>('totalValue');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const treeMode = true;
  const [expandedContainers, setExpandedContainers] = useState<Set<number>>(() => new Set());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const destTargetCharId = resolveTargetPilotId(destCharId, activeCharacterId, characters);
  const destTargetPilotName = getPilotName(destTargetCharId, characters);

  const scopeParams = useMemo(
    () => ownerScopeToQueryParams(ownerScope, activeCharacterId, characters),
    [ownerScope, activeCharacterId, characters]
  );

  const handleSetDestination = async (destId: number, label: string) => {
    if (!destTargetCharId) {
      setStatusMsg('Select a pilot first to set an in-game destination.');
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(destTargetCharId, destId, true, false);
      setStatusMsg(formatAutopilotStatus('destination', label, destTargetPilotName));
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to set destination');
    }
  };

  const loadAssets = useCallback(async () => {
    const list = await window.eveLens.assets.list(scopeParams.characterId, scopeParams.includeCorp);
    setAssets(list);
  }, [scopeParams.characterId, scopeParams.includeCorp]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  const handleScopeChange = async (nextScope: OwnerScopeValue) => {
    setOwnerScope(nextScope);
    const nextParams = ownerScopeToQueryParams(nextScope, activeCharacterId, characters);
    if (nextParams.includeCorp) {
      const existing = await window.eveLens.assets.list(nextParams.characterId, true);
      if (existing.some((a) => a.isCorp)) {
        setAssets(existing);
        return;
      }
      setLoading(true);
      try {
        const synced = nextParams.corpOnly
          ? await window.eveLens.assets.syncCorp(nextParams.corporationId)
          : await window.eveLens.assets.sync(nextParams.characterId, true);
        setAssets(synced);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleSync = async () => {
    setLoading(true);
    try {
      const list = scopeParams.corpOnly
        ? await window.eveLens.assets.syncCorp(scopeParams.corporationId)
        : await window.eveLens.assets.sync(scopeParams.characterId, scopeParams.includeCorp);
      setAssets(list);
    } finally {
      setLoading(false);
    }
  };

  const handleSort = (field: AssetSortField) => {
    if (sortBy === field) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else {
      setSortBy(field);
      setSortDir(field === 'typeName' || field === 'characterName' || field === 'locationName' ? 'asc' : 'desc');
    }
  };

  const getOwnerLabel = useCallback(
    (a: AssetItemDto) => {
      if (!a.isCorp) return a.characterName;
      const char = characters.find((c) => c.characterId === a.characterId);
      const corp = char?.corporationId
        ? playerCorps.find((c) => c.corporationId === char.corporationId)
        : undefined;
      if (!corp) return a.characterName;
      return corp.ticker ? `${corp.name} [${corp.ticker}]` : corp.name;
    },
    [characters, playerCorps]
  );

  const scopedByOwner = useMemo(() => {
    return assets.filter((a) => {
      if (ownerScope.kind === 'all_with_corp') return true;
      if (ownerScope.kind === 'all_chars') return !a.isCorp;
      if (ownerScope.kind === 'all_corps') return a.isCorp;
      if (ownerScope.kind === 'corp') {
        if (!a.isCorp) return false;
        const ownerChar = characters.find((c) => c.characterId === a.characterId);
        return ownerChar?.corporationId === ownerScope.corporationId;
      }
      if (!a.isCorp) return a.characterId === ownerScope.characterId;
      if (!ownerScope.includeCorp) return false;
      const selectedChar = characters.find((c) => c.characterId === ownerScope.characterId);
      const ownerChar = characters.find((c) => c.characterId === a.characterId);
      return Boolean(
        selectedChar?.corporationId &&
          ownerChar?.corporationId === selectedChar.corporationId
      );
    });
  }, [assets, ownerScope, characters]);

  const tagCounts = useMemo(() => {
    const counts: Record<AssetFilterTag, number> = {
      player_structure: 0,
      npc_station: 0,
      asset_safety: 0,
      in_space: 0,
      ship: 0,
      bpo: 0,
      bpc: 0
    };
    for (const a of scopedByOwner) {
      const locCat = getAssetLocationCategory(a);
      if (locCat === 'player_structure') counts.player_structure += 1;
      else if (locCat === 'npc_station') counts.npc_station += 1;
      else if (locCat === 'asset_safety') counts.asset_safety += 1;
      else if (locCat === 'in_space') counts.in_space += 1;
      if (a.isShip) counts.ship += 1;
      if (a.isBlueprint && !a.isBlueprintCopy) counts.bpo += 1;
      if (a.isBlueprintCopy) counts.bpc += 1;
    }
    return counts;
  }, [scopedByOwner]);

  const toggleTag = (tag: AssetFilterTag) => {
    setActiveTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const filtered = useMemo(() => {
    const q = search.trim();
    const activeLocTags = ASSET_LOCATION_TAGS.filter((t) => activeTags.has(t));
    const activeItemTags = ASSET_ITEM_TAGS.filter((t) => activeTags.has(t));

    const list = scopedByOwner.filter((a) => {
      if (activeLocTags.length > 0 && !activeLocTags.some((t) => matchesAssetTag(a, t))) {
        return false;
      }
      if (activeItemTags.length > 0 && !activeItemTags.some((t) => matchesAssetTag(a, t))) {
        return false;
      }
      return matchesAssetSearchQuery(a, q);
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortBy === 'typeName' || sortBy === 'characterName' || sortBy === 'locationName') {
        return a[sortBy].localeCompare(b[sortBy]) * mult;
      }
      return (a[sortBy] - b[sortBy]) * mult;
    });
    return list;
  }, [scopedByOwner, activeTags, search, sortBy, sortDir]);

  const totalIsk = useMemo(() => filtered.reduce((s, a) => s + a.totalValue, 0), [filtered]);

  // Build parent -> children map for indented ship/container hierarchy
  const treeRows = useMemo(() => {
    if (!treeMode) {
      return filtered.slice(0, 2000).map((item) => ({ item, depth: 0, childCount: 0 }));
    }
    const filterActive = search.trim().length > 0 || activeTags.size > 0;
    const allById = new Map<number, AssetItemDto>();
    for (const a of assets) allById.set(a.itemId, a);

    // When filtering, include matching items plus their ancestor ships/containers so hierarchy stays intact
    const visibleSet = new Set<number>();
    for (const a of filtered) {
      visibleSet.add(a.itemId);
      if (filterActive) {
        let curr: AssetItemDto | undefined = a;
        for (let hop = 0; hop < 6 && curr?.parentItemId !== null && curr?.parentItemId !== undefined; hop++) {
          const p = allById.get(curr.parentItemId);
          if (!p) break;
          visibleSet.add(p.itemId);
          curr = p;
        }
      }
    }

    const visibleItems = filterActive ? assets.filter((a) => visibleSet.has(a.itemId)) : filtered;
    const childrenByParent = new Map<number, AssetItemDto[]>();
    const roots: AssetItemDto[] = [];
    for (const a of visibleItems) {
      if (a.parentItemId !== null && visibleSet.has(a.parentItemId)) {
        const arr = childrenByParent.get(a.parentItemId) ?? [];
        arr.push(a);
        childrenByParent.set(a.parentItemId, arr);
      } else {
        roots.push(a);
      }
    }

    const out: Array<{ item: AssetItemDto; depth: number; childCount: number }> = [];
    const visited = new Set<number>();
    const walk = (node: AssetItemDto, depth: number) => {
      if (out.length >= 2000 || visited.has(node.itemId)) return;
      visited.add(node.itemId);
      const kids = (childrenByParent.get(node.itemId) ?? []).filter((k) => !visited.has(k.itemId));
      out.push({ item: node, depth, childCount: kids.length });
      if (kids.length > 0 && (filterActive || expandedContainers.has(node.itemId))) {
        for (const k of kids) walk(k, depth + 1);
      }
    };
    for (const r of roots) walk(r, 0);
    return out;
  }, [assets, filtered, treeMode, search, activeTags, expandedContainers]);

  const expandAllContainers = () => {
    const parents = new Set<number>();
    for (const a of assets) {
      if (a.parentItemId !== null) parents.add(a.parentItemId);
    }
    setExpandedContainers(parents);
  };

  return (
    <div className="relative flex h-full flex-col gap-3 p-4 overflow-hidden">
      {loading && <LoadingOverlay label="Syncing assets from ESI..." />}
      <div className="photon-panel flex flex-col gap-2 px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-eve-muted" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search item, location, pilot, or tag (npc, player, bpc)..."
                className="w-72 border border-eve-border bg-eve-bg py-1 pl-8 pr-3 text-xs text-eve-text"
              />
            </div>
          </div>

          <div className="flex flex-col items-end gap-1.5">
            <div className="flex items-center gap-2">
              <OwnerScopeSelector
                characters={characters}
                corporations={playerCorps}
                value={ownerScope}
                onChange={(next) => void handleScopeChange(next)}
                label="Owner"
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleSync()}
                className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                Sync Assets
              </button>
            </div>
            <PilotSelector
              characters={characters}
              value={destTargetCharId}
              onChange={setDestCharId}
              label="Send destination to"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 border-t border-eve-border/50 pt-2 text-[11px]">
          <span className="mr-1 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
            Tags:
          </span>
          <button
            type="button"
            onClick={() => setActiveTags(new Set())}
            className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
              activeTags.size === 0
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            All ({scopedByOwner.length.toLocaleString()})
          </button>
          {(
            [
              {
                tag: 'player_structure' as AssetFilterTag,
                label: 'Player Structure',
                activeCls: 'border-eve-warning/70 bg-eve-warning/15 text-eve-warning'
              },
              {
                tag: 'npc_station' as AssetFilterTag,
                label: 'NPC Station',
                activeCls: 'border-eve-success/70 bg-eve-success/15 text-eve-success'
              },
              {
                tag: 'asset_safety' as AssetFilterTag,
                label: 'Asset Safety',
                activeCls: 'border-eve-danger/70 bg-eve-danger/15 text-eve-danger'
              },
              {
                tag: 'in_space' as AssetFilterTag,
                label: 'In Space',
                activeCls: 'border-eve-accent/70 bg-eve-accent-muted text-eve-accent'
              },
              {
                tag: 'ship' as AssetFilterTag,
                label: 'Ships',
                activeCls: 'border-eve-accent/70 bg-eve-accent-muted text-eve-accent'
              },
              {
                tag: 'bpo' as AssetFilterTag,
                label: 'BPO',
                activeCls: 'border-eve-accent/70 bg-eve-accent-muted text-eve-accent'
              },
              {
                tag: 'bpc' as AssetFilterTag,
                label: 'BPC',
                activeCls: 'border-eve-warning/70 bg-eve-warning/15 text-eve-warning'
              }
            ] as const
          ).map((pill) => {
            const isActive = activeTags.has(pill.tag);
            const count = tagCounts[pill.tag];
            return (
              <button
                key={pill.tag}
                type="button"
                onClick={() => toggleTag(pill.tag)}
                className={`border px-2 py-0.5 text-[10px] font-semibold ${
                  isActive
                    ? pill.activeCls
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {pill.label} ({count.toLocaleString()})
              </button>
            );
          })}
        </div>
      </div>

      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
          <span>
            Items ({filtered.length.toLocaleString()})
            {statusMsg && (
              <span className="ml-3 font-normal normal-case text-eve-accent">{statusMsg}</span>
            )}
          </span>
          <span className="num-mono text-eve-accent">Total Value: {formatIsk(totalIsk, true)}</span>
        </div>

        <div className="flex-1 overflow-auto">
          {filtered.length === 0 ? (
            <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
              Click Sync Assets to load your characters&apos; hangars and items.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                <tr className="border-b border-eve-border">
                  <SortableHeader label="Item" field="typeName" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Owner" field="characterName" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Location" field="locationName" activeField={sortBy} direction={sortDir} onSort={handleSort} />
                  <SortableHeader label="Qty" field="quantity" activeField={sortBy} direction={sortDir} onSort={handleSort} align="right" />
                  <SortableHeader label="Est. Value" field="totalValue" activeField={sortBy} direction={sortDir} onSort={handleSort} align="right" />
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-eve-border/50">
                {treeRows.map(({ item: a, depth, childCount }) => {
                  const isExpanded = expandedContainers.has(a.itemId);
                  return (
                    <tr
                      key={`${a.characterId}-${a.itemId}`}
                      className={`hover:bg-eve-elevated/50 ${depth > 0 ? 'bg-eve-bg/40' : ''}`}
                    >
                      <td className="px-3 py-2" style={{ paddingLeft: `${12 + depth * 22}px` }}>
                        <div className="flex items-center gap-1.5">
                          {depth > 0 && <CornerDownRight className="h-3.5 w-3.5 shrink-0 text-eve-muted" />}
                          {childCount > 0 ? (
                            <button
                              type="button"
                              onClick={() => {
                                setExpandedContainers((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(a.itemId)) next.delete(a.itemId);
                                  else next.add(a.itemId);
                                  return next;
                                });
                              }}
                              className="p-0.5 text-eve-accent hover:bg-eve-elevated"
                            >
                              {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="w-4 shrink-0" />
                          )}
                          <EveIcon
                            path={
                              a.isBlueprint
                                ? `types/${a.typeId}/${a.isBlueprintCopy ? 'bpc' : 'bp'}?size=64`
                                : `types/${a.typeId}/icon?size=64`
                            }
                            size={22}
                            alt={a.typeName}
                          />
                          <div>
                            <div className="flex items-center gap-1.5 font-medium text-eve-text">
                              <span>{a.typeName}</span>
                              {a.isBlueprintCopy ? (
                                <span className="border border-eve-warning/60 bg-eve-warning/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-eve-warning">
                                  BPC
                                </span>
                              ) : a.isBlueprint ? (
                                <span className="border border-eve-accent/60 bg-eve-accent-muted px-1 py-0.5 text-[9px] font-semibold uppercase text-eve-accent">
                                  BPO
                                </span>
                              ) : null}
                              {childCount > 0 && (
                                <span className="rounded bg-eve-accent-muted/40 px-1.5 py-0.5 text-[10px] text-eve-accent">
                                  {childCount} inside
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-eve-muted">{a.groupName}</div>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-eve-text">{getOwnerLabel(a)}</td>
                      <td className="px-3 py-2 text-eve-muted">
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                          <span>{a.locationName}</span>
                          <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap align-middle">
                            <span className="text-[10px] text-eve-text/70">[{a.locationFlag}]</span>
                            {(() => {
                              const locCat = getAssetLocationCategory(a);
                              if (locCat === 'player_structure') {
                                return (
                                  <span className="border border-eve-warning/50 bg-eve-warning/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-eve-warning">
                                    PLAYER
                                  </span>
                                );
                              }
                              if (locCat === 'npc_station') {
                                return (
                                  <span className="border border-eve-success/40 bg-eve-success/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-eve-success">
                                    NPC
                                  </span>
                                );
                              }
                              if (locCat === 'asset_safety') {
                                return (
                                  <span className="border border-eve-danger/50 bg-eve-danger/10 px-1 py-0.5 text-[9px] font-semibold uppercase text-eve-danger">
                                    SAFETY
                                  </span>
                                );
                              }
                              return null;
                            })()}
                          </span>
                        </div>
                      </td>
                      <td className="num-mono px-3 py-2 text-right">{a.quantity.toLocaleString()}</td>
                      <td className="num-mono px-3 py-2 text-right font-semibold text-eve-accent">
                        {a.isBlueprintCopy ? (
                          <span className="text-[10px] font-normal text-eve-muted">BPC (Contract)</span>
                        ) : a.totalValue > 0 ? (
                          formatIsk(a.totalValue)
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right">
                        {a.destinationId !== null && (
                          <button
                            type="button"
                            onClick={() => void handleSetDestination(a.destinationId!, a.locationName)}
                            className="inline-flex items-center gap-1 whitespace-nowrap border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[10px] text-eve-accent hover:bg-eve-accent/25"
                          >
                            <Navigation className="h-2.5 w-2.5" />
                            Set Dest
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

