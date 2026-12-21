import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AssetsService } from '../electron/services/assets-service';
import type { LocalDatabase } from '../electron/db/connection';
import type { CharacterRepository } from '../electron/db/repositories/characterRepo';
import type { EsiClient } from '../electron/services/esi-client';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('BPO vs BPC asset tracking and valuation', () => {
  it('persists is_blueprint_copy in syncAssets and values BPCs at 0 ISK while keeping BPO value', async () => {
    const insertedRows: Array<unknown[]> = [];
    const mockDb = {
      get: (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM market_global_prices LIMIT 1')) {
          return { updated_at: Date.now() };
        }
        if (sql.includes('FROM sde_inv_types')) {
          const id = Number(params?.[0]);
          if (id === 17477) {
            return { type_name: 'Covetor Blueprint', group_name: 'Mining Barge Blueprint', category_id: 9 };
          }
          return { type_name: 'Tritanium', group_name: 'Mineral', category_id: 4 };
        }
        if (sql.includes('AS unit_price')) {
          return { unit_price: 2_000_000_000 };
        }
        if (sql.includes('FROM location_names_cache')) {
          return { name: 'Jita IV - Moon 4' };
        }
        return null;
      },
      all: (sql: string) => {
        if (sql.includes('FROM character_assets a')) {
          return [
            {
              item_id: 1,
              character_id: 1001,
              character_name: 'Grildar Sloan',
              type_id: 17477,
              type_name: 'Covetor Blueprint',
              group_name: 'Mining Barge Blueprint',
              location_id: 60003760,
              location_flag: 'Hangar',
              quantity: 1,
              is_blueprint_copy: 1,
              category_id: 9,
              unit_price: 2_000_000_000,
              sys_name: null,
              loc_name: 'Jita IV - Moon 4',
              custom_name: null
            },
            {
              item_id: 2,
              character_id: 1001,
              character_name: 'Grildar Sloan',
              type_id: 17477,
              type_name: 'Covetor Blueprint',
              group_name: 'Mining Barge Blueprint',
              location_id: 60003760,
              location_flag: 'Hangar',
              quantity: 1,
              is_blueprint_copy: 0,
              category_id: 9,
              unit_price: 2_000_000_000,
              sys_name: null,
              loc_name: 'Jita IV - Moon 4',
              custom_name: null
            }
          ];
        }
        if (sql.includes('FROM corporation_assets ca')) {
          return [
            {
              corporation_id: 98000001,
              character_id: 1001,
              corp_label: 'Corp [TSTC]',
              item_id: 10,
              type_id: 17477,
              type_name: 'Covetor Blueprint',
              group_name: 'Mining Barge Blueprint',
              category_id: 9,
              location_id: 60003760,
              location_flag: 'CorpSAG1',
              quantity: 1,
              is_blueprint_copy: 1,
              unit_price: 2_000_000_000,
              sys_name: null,
              loc_name: 'Jita IV - Moon 4'
            },
            {
              corporation_id: 98000001,
              character_id: 1001,
              corp_label: 'Corp [TSTC]',
              item_id: 11,
              type_id: 17477,
              type_name: 'Covetor Blueprint',
              group_name: 'Mining Barge Blueprint',
              category_id: 9,
              location_id: 60003760,
              location_flag: 'CorpSAG1',
              quantity: 1,
              is_blueprint_copy: 0,
              unit_price: 2_000_000_000,
              sys_name: null,
              loc_name: 'Jita IV - Moon 4'
            }
          ];
        }
        return [];
      },
      transaction: (fn: (raw: { run: (...args: unknown[]) => void; prepare: () => { run: (vals: unknown[]) => void; free: () => void } }) => void) => {
        fn({
          run: () => undefined,
          prepare: () => ({
            run: (vals: unknown[]) => insertedRows.push(vals),
            free: () => undefined
          })
        });
      }
    } as unknown as LocalDatabase;

    const mockCharRepo = {
      listCharacters: () => [
        {
          characterId: 1001,
          characterName: 'Grildar Sloan',
          corporationId: 98000001,
          scopes: ['esi-assets.read_corporation_assets.v1']
        }
      ]
    } as unknown as CharacterRepository;

    const mockEsi = {
      request: async (reqPath: string) => {
        if (reqPath === '/corporations/98000001/') return { name: 'Test Corp', ticker: 'TSTC' };
        if (reqPath === '/characters/1001/roles/') return { roles: ['Director'] };
        return [];
      },
      requestAllPages: async (reqPath: string) => {
        if (reqPath === '/characters/1001/assets') {
          return [
            {
              item_id: 1,
              type_id: 17477,
              location_id: 60003760,
              location_type: 'station',
              location_flag: 'Hangar',
              quantity: 1,
              is_singleton: true,
              is_blueprint_copy: true
            },
            {
              item_id: 2,
              type_id: 17477,
              location_id: 60003760,
              location_type: 'station',
              location_flag: 'Hangar',
              quantity: 1,
              is_singleton: true,
              is_blueprint_copy: false
            }
          ];
        }
        if (reqPath === '/corporations/98000001/assets/') {
          return [
            {
              item_id: 10,
              type_id: 17477,
              location_id: 60003760,
              location_type: 'station',
              location_flag: 'CorpSAG1',
              quantity: 1,
              is_singleton: true,
              is_blueprint_copy: true
            },
            {
              item_id: 11,
              type_id: 17477,
              location_id: 60003760,
              location_type: 'station',
              location_flag: 'CorpSAG1',
              quantity: 1,
              is_singleton: true,
              is_blueprint_copy: false
            }
          ];
        }
        return [];
      }
    } as unknown as EsiClient;

    const svc = new AssetsService(mockDb, mockCharRepo, mockEsi);
    const items = await svc.syncAssets(1001, true);

    // Personal insert bound is_blueprint_copy = 1 for BPC and 0 for BPO
    expect(insertedRows.length).toBeGreaterThanOrEqual(2);
    expect(insertedRows[0][8]).toBe(1);
    expect(insertedRows[1][8]).toBe(0);

    const personalBpc = items.find((i) => !i.isCorp && i.itemId === 1);
    const personalBpo = items.find((i) => !i.isCorp && i.itemId === 2);
    expect(personalBpc?.isBlueprint).toBe(true);
    expect(personalBpc?.isBlueprintCopy).toBe(true);
    expect(personalBpc?.unitPrice).toBe(0);
    expect(personalBpc?.totalValue).toBe(0);

    expect(personalBpo?.isBlueprint).toBe(true);
    expect(personalBpo?.isBlueprintCopy).toBe(false);
    expect(personalBpo?.unitPrice).toBe(2_000_000_000);
    expect(personalBpo?.totalValue).toBe(2_000_000_000);

    const corpBpc = items.find((i) => i.isCorp && i.itemId === 10);
    const corpBpo = items.find((i) => i.isCorp && i.itemId === 11);
    expect(corpBpc?.isBlueprint).toBe(true);
    expect(corpBpc?.isBlueprintCopy).toBe(true);
    expect(corpBpc?.totalValue).toBe(0);

    expect(corpBpo?.isBlueprint).toBe(true);
    expect(corpBpo?.isBlueprintCopy).toBe(false);
    expect(corpBpo?.totalValue).toBe(2_000_000_000);
  });

  it('includes is_blueprint_copy in schema, migration, and AnalyticsService valuation filter', () => {
    const schema = fs.readFileSync(path.join(ROOT_DIR, 'electron/db/schema.sql'), 'utf8');
    const conn = fs.readFileSync(path.join(ROOT_DIR, 'electron/db/connection.ts'), 'utf8');
    const analytics = fs.readFileSync(
      path.join(ROOT_DIR, 'electron/services/analytics-service.ts'),
      'utf8'
    );

    expect(schema).toContain('is_blueprint_copy INTEGER NOT NULL DEFAULT 0');
    expect(conn).toContain("ALTER TABLE character_assets ADD COLUMN is_blueprint_copy INTEGER NOT NULL DEFAULT 0");
    expect(analytics).toContain('COALESCE(a.is_blueprint_copy, 0) = 0');
  });
});
