import type { AssetItemDto, AssetLocationCategory } from '@shared/types/modules-data';

export type AssetFilterTag =
  | 'player_structure'
  | 'npc_station'
  | 'asset_safety'
  | 'in_space'
  | 'ship'
  | 'bpo'
  | 'bpc';

export const ASSET_LOCATION_TAGS: readonly AssetFilterTag[] = [
  'player_structure',
  'npc_station',
  'asset_safety',
  'in_space'
];

export const ASSET_ITEM_TAGS: readonly AssetFilterTag[] = ['ship', 'bpo', 'bpc'];

/**
 * Classifies an EVE Online asset's root location ID and flags into a user-facing category.
 */
export function classifyAssetLocation(input: {
  rootId: number;
  locationFlag: string;
  ancestorFlags?: string[];
  isShipSlotFlag?: boolean;
}): AssetLocationCategory {
  const flag = input.locationFlag;
  if (
    flag === 'AssetSafety' ||
    flag === 'Asset Safety' ||
    input.ancestorFlags?.some((f) => f === 'AssetSafety' || f === 'Asset Safety') ||
    input.rootId === 2004
  ) {
    return 'asset_safety';
  }
  if (input.rootId >= 60_000_000 && input.rootId < 64_000_000) {
    return 'npc_station';
  }
  if (input.rootId >= 1_000_000_000_000 && !input.isShipSlotFlag) {
    return 'player_structure';
  }
  if (
    (input.rootId >= 30_000_000 && input.rootId < 33_000_000) ||
    flag === 'InSpace' ||
    (input.rootId >= 1_000_000_000_000 && Boolean(input.isShipSlotFlag))
  ) {
    return 'in_space';
  }
  return 'other';
}

export function getAssetLocationCategory(
  asset: Pick<
    AssetItemDto,
    'locationCategory' | 'destinationId' | 'locationId' | 'locationFlag' | 'locationName'
  >
): AssetLocationCategory {
  if (asset.locationCategory) return asset.locationCategory;
  const locName = asset.locationName ?? '';
  if (locName.startsWith('Upwell Structure #') || locName.startsWith('Structure #')) {
    return 'player_structure';
  }
  if (locName.startsWith('Station #')) {
    return 'npc_station';
  }
  const rootId = asset.destinationId ?? asset.locationId;
  return classifyAssetLocation({
    rootId,
    locationFlag: asset.locationFlag
  });
}

export function matchesAssetTag(asset: AssetItemDto, tag: AssetFilterTag): boolean {
  if (
    tag === 'player_structure' ||
    tag === 'npc_station' ||
    tag === 'asset_safety' ||
    tag === 'in_space'
  ) {
    return getAssetLocationCategory(asset) === tag;
  }
  if (tag === 'ship') return Boolean(asset.isShip);
  if (tag === 'bpo') return Boolean(asset.isBlueprint && !asset.isBlueprintCopy);
  if (tag === 'bpc') return Boolean(asset.isBlueprintCopy);
  return false;
}

const SEARCH_TAG_ALIASES: Record<string, AssetFilterTag> = {
  player: 'player_structure',
  'player station': 'player_structure',
  'player stations': 'player_structure',
  'player structure': 'player_structure',
  'player structures': 'player_structure',
  structure: 'player_structure',
  structures: 'player_structure',
  citadel: 'player_structure',
  upwell: 'player_structure',
  '#player': 'player_structure',
  '#structure': 'player_structure',
  npc: 'npc_station',
  'npc station': 'npc_station',
  'npc stations': 'npc_station',
  '#npc': 'npc_station',
  'asset safety': 'asset_safety',
  safety: 'asset_safety',
  '#safety': 'asset_safety',
  'in space': 'in_space',
  space: 'in_space',
  '#space': 'in_space',
  ship: 'ship',
  ships: 'ship',
  '#ship': 'ship',
  bpo: 'bpo',
  '#bpo': 'bpo',
  bpc: 'bpc',
  '#bpc': 'bpc'
};

export function matchesAssetSearchQuery(asset: AssetItemDto, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const tag = SEARCH_TAG_ALIASES[q];
  if (tag && matchesAssetTag(asset, tag)) {
    return true;
  }
  return (
    asset.typeName.toLowerCase().includes(q) ||
    asset.locationName.toLowerCase().includes(q) ||
    asset.characterName.toLowerCase().includes(q) ||
    asset.groupName.toLowerCase().includes(q) ||
    asset.locationFlag.toLowerCase().includes(q)
  );
}
