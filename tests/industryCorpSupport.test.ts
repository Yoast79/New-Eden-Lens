import { describe, expect, it } from 'vitest';
import { IndustryService } from '../electron/services/industry-service';
import type { LocalDatabase } from '../electron/db/connection';
import type { EsiClient } from '../electron/services/esi-client';
import type { MarketService } from '../electron/services/market-service';

interface MockCharRow {
  character_id: number;
  character_name: string;
  corporation_id: number | null;
  scopes: string;
}

interface MockAssetRow {
  character_id: number;
  item_id: number;
  type_id: number;
  location_id: number;
  quantity: number;
}

function createMockDb(opts: {
  characters: MockCharRow[];
  personalAssets?: MockAssetRow[];
  typeNames?: Record<number, string>;
  locationNames?: Record<number, string>;
}): LocalDatabase {
  const personalAssets = opts.personalAssets ?? [];
  const typeNames = opts.typeNames ?? {};
  const locationNames = opts.locationNames ?? {};

  return {
    all: (sql: string, params?: unknown[]) => {
      if (sql.includes('FROM characters')) {
        return opts.characters;
      }
      if (sql.includes('FROM character_assets') && sql.includes('SUM(quantity)')) {
        const filterCharId = params && params.length > 0 ? Number(params[0]) : null;
        const grouped = new Map<number, number>();
        for (const a of personalAssets) {
          if (filterCharId !== null && a.character_id !== filterCharId) continue;
          grouped.set(a.type_id, (grouped.get(a.type_id) ?? 0) + a.quantity);
        }
        return Array.from(grouped.entries()).map(([type_id, qty]) => ({ type_id, qty }));
      }
      if (sql.includes('FROM character_assets')) {
        return [];
      }
      if (sql.includes('FROM character_skills')) {
        return [];
      }
      return [];
    },
    get: (sql: string, params?: unknown[]) => {
      const id = params && params.length > 0 ? Number(params[0]) : 0;
      if (sql.includes('FROM sde_inv_types')) {
        const name = typeNames[id];
        return name ? { type_name: name, group_id: 18, category_id: 4 } : null;
      }
      if (sql.includes('FROM location_names_cache')) {
        const name = locationNames[id];
        return name ? { name } : null;
      }
      return null;
    },
    run: () => undefined
  } as unknown as LocalDatabase;
}

function createMockMarketService(): MarketService {
  return {
    getQuotesForTypes: async (_regionId: number, typeIds: number[]) => {
      const out: Record<number, { sellMin: number; buyMax: number }> = {};
      for (const id of typeIds) {
        out[id] = { sellMin: 100, buyMax: 90 };
      }
      return out;
    }
  } as unknown as MarketService;
}

const RIFTER_BP_TYPE_ID = 687; // Rifter Blueprint (13887+ Tritanium, etc.)
const TRITANIUM_TYPE_ID = 34;

describe('IndustryService corporation support', () => {
  it('deducts corp assets (skipping Office type 27) and recognizes corp blueprints in corpOnly mode', async () => {
    const db = createMockDb({
      characters: [
        {
          character_id: 1001,
          character_name: 'Director Pilot',
          corporation_id: 98000001,
          scopes:
            'esi-assets.read_corporation_assets.v1 esi-corporations.read_blueprints.v1 esi-industry.read_corporation_jobs.v1'
        }
      ],
      personalAssets: [
        { character_id: 1001, item_id: 1, type_id: TRITANIUM_TYPE_ID, location_id: 60003760, quantity: 50000 }
      ]
    });

    const esi = {
      request: async (path: string) => {
        if (path === '/industry/systems/') return [];
        if (path === '/characters/1001/implants') return [];
        if (path === '/corporations/98000001/') return { name: 'Emerald Works', ticker: 'EMWK' };
        return [];
      },
      requestAllPages: async (path: string, options?: { characterId?: number }) => {
        if (path === '/corporations/98000001/assets/' && options?.characterId === 1001) {
          return [
            { item_id: 500, type_id: 27, location_id: 60003760, location_type: 'station', location_flag: 'OfficeFolder', quantity: 1, is_singleton: true },
            { item_id: 501, type_id: TRITANIUM_TYPE_ID, location_id: 500, location_type: 'item', location_flag: 'CorpSAG1', quantity: 5000, is_singleton: false }
          ];
        }
        if (path === '/corporations/98000001/blueprints/' && options?.characterId === 1001) {
          return [
            { item_id: 900, type_id: RIFTER_BP_TYPE_ID, location_id: 500, location_flag: 'CorpSAG2', quantity: -1, runs: -1, material_efficiency: 10, time_efficiency: 20 }
          ];
        }
        return [];
      }
    } as unknown as EsiClient;

    const svc = new IndustryService(db, esi, createMockMarketService());
    const result = await svc.calculate({
      blueprintTypeId: RIFTER_BP_TYPE_ID,
      activityId: 1,
      runs: 1,
      meLevel: 10,
      teLevel: 20,
      structureMeBonusPct: 1,
      structureTeBonusPct: 20,
      rigMeBonusPct: 2.4,
      rigTeBonusPct: 24,
      facilityTaxPct: 1,
      solarSystemId: null,
      inputRegionId: 10000002,
      outputRegionId: 10000002,
      characterId: 1001,
      expandSubComponents: true,
      useOwnedMaterials: true,
      corpOnly: true,
      includeCorpAssets: true,
      corporationId: 98000001
    });

    const trit = result.flatMaterials.find((m) => m.typeId === TRITANIUM_TYPE_ID);
    expect(trit).toBeDefined();
    // Must only deduct the 5,000 corp Tritanium, NOT the 50,000 personal Tritanium
    expect(trit?.ownedQuantity).toBe(5000);
    // Rifter BPO is owned by corp, so it must NOT be reported as missing
    expect(result.missingBlueprints.some((b) => b.blueprintTypeId === RIFTER_BP_TYPE_ID)).toBe(false);
  });

  it('flags corp-only blueprint as missing when includeCorpAssets is false and reports corp owner', async () => {
    const db = createMockDb({
      characters: [
        {
          character_id: 1001,
          character_name: 'Personal Pilot',
          corporation_id: 98000001,
          scopes: 'esi-corporations.read_blueprints.v1'
        }
      ]
    });

    const esi = {
      request: async (path: string) => {
        if (path === '/industry/systems/') return [];
        if (path === '/characters/1001/implants') return [];
        if (path === '/corporations/98000001/') return { name: 'Emerald Works', ticker: 'EMWK' };
        return [];
      },
      requestAllPages: async (path: string) => {
        if (path === '/corporations/98000001/blueprints/') {
          return [
            { item_id: 900, type_id: RIFTER_BP_TYPE_ID, location_id: 60003760, location_flag: 'CorpSAG1', quantity: -1, runs: -1, material_efficiency: 10, time_efficiency: 20 }
          ];
        }
        return [];
      }
    } as unknown as EsiClient;

    const svc = new IndustryService(db, esi, createMockMarketService());
    const result = await svc.calculate({
      blueprintTypeId: RIFTER_BP_TYPE_ID,
      activityId: 1,
      runs: 1,
      meLevel: 10,
      teLevel: 20,
      structureMeBonusPct: 1,
      structureTeBonusPct: 20,
      rigMeBonusPct: 2.4,
      rigTeBonusPct: 24,
      facilityTaxPct: 1,
      solarSystemId: null,
      inputRegionId: 10000002,
      outputRegionId: 10000002,
      characterId: 1001,
      expandSubComponents: true,
      includeCorpAssets: false
    });

    const missing = result.missingBlueprints.find((b) => b.blueprintTypeId === RIFTER_BP_TYPE_ID);
    expect(missing).toBeDefined();
    expect(missing?.ownedByOtherChar).toBe('Emerald Works [EMWK]');
  });

  it('falls back to second character in same corp when first character gets 403', async () => {
    const db = createMockDb({
      characters: [
        {
          character_id: 1001,
          character_name: 'Line Member',
          corporation_id: 98000001,
          scopes: 'esi-corporations.read_blueprints.v1 esi-assets.read_corporation_assets.v1 esi-corporations.read_divisions.v1'
        },
        {
          character_id: 1002,
          character_name: 'Corp Director',
          corporation_id: 98000001,
          scopes: 'esi-corporations.read_blueprints.v1 esi-assets.read_corporation_assets.v1 esi-corporations.read_divisions.v1'
        }
      ],
      typeNames: { 3293: 'Station Container' },
      locationNames: { 60003760: 'Jita IV - Moon 4 - Caldari Navy Assembly Plant' }
    });

    const esi = {
      request: async (path: string, options?: { method?: string; characterId?: number }) => {
        if (path === '/corporations/98000001/') return { name: 'Emerald Works', ticker: 'EMWK' };
        if (path === '/corporations/98000001/divisions/') {
          return { hangar: [{ division: 3, name: 'BPO Library' }] };
        }
        if (path === '/corporations/98000001/assets/names/' && options?.method === 'POST') {
          return [{ item_id: 7002, name: 'BPO Box' }];
        }
        return [];
      },
      requestAllPages: async (path: string, options?: { characterId?: number }) => {
        if (options?.characterId === 1001) {
          throw new Error('ESI 403 Forbidden');
        }
        if (path === '/corporations/98000001/blueprints/' && options?.characterId === 1002) {
          return [
            { item_id: 9001, type_id: RIFTER_BP_TYPE_ID, location_id: 7002, location_flag: 'Unlocked', quantity: -1, runs: -1, material_efficiency: 10, time_efficiency: 20 }
          ];
        }
        if (path === '/corporations/98000001/assets/' && options?.characterId === 1002) {
          return [
            { item_id: 7001, type_id: 27, location_id: 60003760, location_type: 'station', location_flag: 'OfficeFolder', quantity: 1, is_singleton: true },
            { item_id: 7002, type_id: 3293, location_id: 7001, location_type: 'item', location_flag: 'CorpSAG3', quantity: 1, is_singleton: true }
          ];
        }
        return [];
      }
    } as unknown as EsiClient;

    const svc = new IndustryService(db, esi, createMockMarketService());
    const bps = await svc.listOwnedBlueprints(null, true, { corpOnly: true });

    expect(bps).toHaveLength(1);
    expect(bps[0].isCorp).toBe(true);
    expect(bps[0].characterName).toBe('Emerald Works [EMWK]');
    expect(bps[0].destinationId).toBe(60003760);
    expect(bps[0].locationName).toBe('BPO Box (Station Container) - Jita 4 - Moon 4 - Caldari Navy Assembly Plant');
    expect(bps[0].locationFlag).toBe('Corp Hangar 3 (BPO Library)');
  });

  it('lists and deduplicates corporation jobs and resolves corpmate installer names', async () => {
    const db = createMockDb({
      characters: [
        {
          character_id: 1001,
          character_name: 'Director Pilot',
          corporation_id: 98000001,
          scopes: 'esi-industry.read_corporation_jobs.v1'
        }
      ],
      locationNames: { 60003760: 'Jita IV - Moon 4 - Caldari Navy Assembly Plant' }
    });

    const esi = {
      request: async (path: string, options?: { method?: string; body?: unknown }) => {
        if (path === '/corporations/98000001/') return { name: 'Emerald Works', ticker: 'EMWK' };
        if (path === '/universe/names/' && options?.method === 'POST') {
          return [{ id: 2002, name: 'Corpmate Crafter' }];
        }
        return [];
      },
      requestAllPages: async (path: string) => {
        if (path === '/characters/1001/industry/jobs/') {
          return [
            {
              job_id: 555,
              activity_id: 1,
              blueprint_type_id: RIFTER_BP_TYPE_ID,
              product_type_id: 587,
              runs: 10,
              status: 'active',
              start_date: '2026-12-20T00:00:00Z',
              end_date: '2026-12-20T05:00:00Z',
              facility_id: 60003760,
              cost: 12000
            }
          ];
        }
        if (path === '/corporations/98000001/industry/jobs/') {
          return [
            {
              job_id: 555,
              activity_id: 1,
              blueprint_type_id: RIFTER_BP_TYPE_ID,
              product_type_id: 587,
              runs: 10,
              status: 'active',
              start_date: '2026-12-20T00:00:00Z',
              end_date: '2026-12-20T05:00:00Z',
              facility_id: 60003760,
              cost: 12000,
              installer_id: 1001
            },
            {
              job_id: 556,
              activity_id: 1,
              blueprint_type_id: RIFTER_BP_TYPE_ID,
              product_type_id: 587,
              runs: 5,
              status: 'ready',
              start_date: '2026-12-19T00:00:00Z',
              end_date: '2026-12-19T04:00:00Z',
              facility_id: 60003760,
              cost: 6000,
              installer_id: 2002
            }
          ];
        }
        return [];
      }
    } as unknown as EsiClient;

    const svc = new IndustryService(db, esi, createMockMarketService());
    const jobs = await svc.listCharacterJobs(null, true);

    expect(jobs).toHaveLength(2);
    const job555 = jobs.find((j) => j.jobId === 555);
    const job556 = jobs.find((j) => j.jobId === 556);
    expect(job555?.isCorp).toBe(true);
    expect(job555?.characterName).toBe('Emerald Works [EMWK]');
    expect(job555?.installerName).toBe('Director Pilot');
    expect(job556?.isCorp).toBe(true);
    expect(job556?.installerName).toBe('Corpmate Crafter');
  });
});
