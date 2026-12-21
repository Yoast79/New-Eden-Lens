import { describe, expect, it } from 'vitest';
import {
  classifyAssetLocation,
  matchesAssetSearchQuery,
  matchesAssetTag
} from '../shared/utils/assetTags';
import { AssetsService } from '../electron/services/assets-service';
import type { AssetItemDto } from '../shared/types/modules-data';
import type { LocalDatabase } from '../electron/db/connection';
import type { CharacterRepository } from '../electron/db/repositories/characterRepo';
import type { EsiClient } from '../electron/services/esi-client';

function makeAsset(overrides: Partial<AssetItemDto> = {}): AssetItemDto {
  return {
    itemId: 1,
    characterId: 1001,
    characterName: 'Pilot One',
    typeId: 34,
    typeName: 'Tritanium',
    groupName: 'Mineral',
    locationId: 60003760,
    locationName: 'Jita IV - Moon 4',
    locationFlag: 'Item Hangar',
    parentItemId: null,
    destinationId: 60003760,
    quantity: 100,
    unitPrice: 5,
    totalValue: 500,
    ...overrides
  };
}

describe('Asset location classification and search tags', () => {
  it('classifies NPC station, Player Structure, Asset Safety, and In Space locations', () => {
    expect(classifyAssetLocation({ rootId: 60003760, locationFlag: 'Hangar' })).toBe('npc_station');
    expect(
      classifyAssetLocation({ rootId: 1_040_123_456_789, locationFlag: 'Hangar', isShipSlotFlag: false })
    ).toBe('player_structure');
    expect(classifyAssetLocation({ rootId: 60003760, locationFlag: 'AssetSafety' })).toBe('asset_safety');
    expect(
      classifyAssetLocation({
        rootId: 1_040_123_456_789,
        locationFlag: 'Unlocked',
        ancestorFlags: ['AssetSafety']
      })
    ).toBe('asset_safety');
    expect(classifyAssetLocation({ rootId: 2004, locationFlag: 'Hangar' })).toBe('asset_safety');
    expect(classifyAssetLocation({ rootId: 30000142, locationFlag: 'InSpace' })).toBe('in_space');
    expect(
      classifyAssetLocation({ rootId: 1_040_123_456_789, locationFlag: 'HiSlot0', isShipSlotFlag: true })
    ).toBe('in_space');
  });

  it('matches tag pills and search tag aliases cleanly', () => {
    const structureShip = makeAsset({
      typeName: 'Revelation',
      groupName: 'Dreadnought',
      locationId: 1_040_123_456_789,
      destinationId: 1_040_123_456_789,
      locationName: 'Perimeter - Keepstar',
      locationCategory: 'player_structure',
      isShip: true
    });
    const npcBpc = makeAsset({
      typeName: 'Covetor Blueprint',
      groupName: 'Mining Barge Blueprint',
      locationCategory: 'npc_station',
      isBlueprint: true,
      isBlueprintCopy: true
    });

    expect(matchesAssetTag(structureShip, 'player_structure')).toBe(true);
    expect(matchesAssetTag(structureShip, 'ship')).toBe(true);
    expect(matchesAssetTag(structureShip, 'npc_station')).toBe(false);

    expect(matchesAssetSearchQuery(structureShip, 'player station')).toBe(true);
    expect(matchesAssetSearchQuery(structureShip, 'player structure')).toBe(true);
    expect(matchesAssetSearchQuery(structureShip, '#structure')).toBe(true);
    expect(matchesAssetSearchQuery(npcBpc, 'npc station')).toBe(true);
    expect(matchesAssetSearchQuery(npcBpc, 'bpc')).toBe(true);
    expect(matchesAssetSearchQuery(npcBpc, 'bpo')).toBe(false);
    expect(matchesAssetSearchQuery(npcBpc, 'covetor')).toBe(true);
  });

  it('populates locationCategory and isShip on AssetsService.listAssets() including nested items', () => {
    const mockDb = {
      all: () => [
        {
          item_id: 100,
          character_id: 1001,
          character_name: 'Pilot One',
          type_id: 3293,
          type_name: 'Station Container',
          group_name: 'Cargo Container',
          location_id: 1_040_123_456_789,
          location_flag: 'Hangar',
          quantity: 1,
          is_blueprint_copy: 0,
          category_id: 2,
          unit_price: 100000,
          sys_name: null,
          loc_name: 'Perimeter - Tranquility Trading Tower',
          custom_name: null
        },
        {
          item_id: 101,
          character_id: 1001,
          character_name: 'Pilot One',
          type_id: 587,
          type_name: 'Rifter',
          group_name: 'Frigate',
          location_id: 100,
          location_flag: 'Unlocked',
          quantity: 1,
          is_blueprint_copy: 0,
          category_id: 6,
          unit_price: 500000,
          sys_name: null,
          loc_name: null,
          custom_name: null
        },
        {
          item_id: 102,
          character_id: 1001,
          character_name: 'Pilot One',
          type_id: 34,
          type_name: 'Tritanium',
          group_name: 'Mineral',
          location_id: 60003760,
          location_flag: 'Hangar',
          quantity: 1000,
          is_blueprint_copy: 0,
          category_id: 4,
          unit_price: 5,
          sys_name: null,
          loc_name: 'Jita IV - Moon 4',
          custom_name: null
        }
      ]
    } as unknown as LocalDatabase;

    const mockCharRepo = { listCharacters: () => [] } as unknown as CharacterRepository;
    const mockEsi = {} as unknown as EsiClient;

    const svc = new AssetsService(mockDb, mockCharRepo, mockEsi);
    const list = svc.listAssets(1001, false);

    const rifter = list.find((a) => a.itemId === 101);
    const trit = list.find((a) => a.itemId === 102);

    expect(rifter?.locationCategory).toBe('player_structure');
    expect(rifter?.isShip).toBe(true);
    expect(trit?.locationCategory).toBe('npc_station');
    expect(trit?.isShip).toBe(false);
  });
});
