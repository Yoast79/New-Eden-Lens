import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: {
    getAppPath: () => process.cwd(),
    getPath: () => os.tmpdir(),
    isPackaged: false
  },
  BrowserWindow: {
    getAllWindows: () => []
  },
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}));

import { LocalDatabase } from '@electron/db/connection';
import { CharacterRepository } from '@electron/db/repositories/characterRepo';
import { AssetsService } from '@electron/services/assets-service';

const tempDirs: string[] = [];

async function createTempDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-assets-corp-test-'));
  tempDirs.push(dir);
  const db = new LocalDatabase(dir);
  await db.init();
  return db;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('AssetsService corporation persistence, Director fallback, and legacy ships', () => {
  it('persists corp assets in SQLite across service restarts and resolves Office ancestors cleanly', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      charRepo.upsertCharacter({
        characterId: 301,
        characterName: 'Director Pilot',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [
          'esi-assets.read_corporation_assets.v1',
          'esi-characters.read_corporation_roles.v1'
        ]
      });

      db.run(
        'INSERT OR REPLACE INTO sde_inv_types (type_id, type_name, group_id, published) VALUES (?, ?, ?, ?)',
        [27, 'Office', 16, 1]
      );
      db.run(
        'INSERT OR REPLACE INTO sde_inv_types (type_id, type_name, group_id, published) VALUES (?, ?, ?, ?)',
        [34, 'Tritanium', 18, 1]
      );
      db.run(
        'INSERT OR REPLACE INTO sde_inv_groups (group_id, group_name, category_id, published) VALUES (?, ?, ?, ?)',
        [18, 'Mineral', 4, 1]
      );
      db.run(
        'INSERT OR REPLACE INTO market_global_prices (type_id, average_price, adjusted_price, updated_at) VALUES (?, ?, ?, ?)',
        [34, 5, 5, Date.now()]
      );

      const esiStub = {
        request: vi.fn(async (reqPath: string, opts?: { body?: unknown }) => {
          if (reqPath === '/characters/301/roles/') return { roles: ['Director'] };
          if (reqPath === '/corporations/98576302/') return { name: 'Looney Tunes Logistics', ticker: 'L.T.L' };
          if (reqPath === '/universe/names' && Array.isArray(opts?.body)) {
            return [{ id: 60008335, name: 'Remoriu V - Amarr Trade Registry' }];
          }
          return null;
        }),
        requestAllPages: vi.fn(async (reqPath: string) => {
          if (reqPath === '/corporations/98576302/assets/') {
            return [
              {
                item_id: 9001,
                type_id: 27,
                location_id: 60008335,
                location_type: 'station',
                location_flag: 'OfficeFolder',
                quantity: 1,
                is_singleton: true
              },
              {
                item_id: 9002,
                type_id: 34,
                location_id: 9001,
                location_type: 'item',
                location_flag: 'CorpSAG1',
                quantity: 1000,
                is_singleton: false
              }
            ];
          }
          return [];
        })
      };

      const service1 = new AssetsService(db, charRepo, esiStub as never);
      await service1.syncCorpAssets(98576302);

      // Simulate fresh app restart with a brand-new AssetsService instance
      const service2 = new AssetsService(db, charRepo, esiStub as never);
      const listed = service2.listAssets(null, true);
      expect(listed).toHaveLength(1);
      expect(listed[0].typeName).toBe('Tritanium');
      expect(listed[0].isCorp).toBe(true);
      expect(listed[0].characterName).toBe('Corp [L.T.L]');
      expect(listed[0].locationName).toBe('Remoriu V - Amarr Trade Registry');
      expect(listed[0].parentItemId).toBeNull();
      expect(listed[0].destinationId).toBe(60008335);
      expect(listed[0].totalValue).toBe(5000);
    } finally {
      db.close();
    }
  });

  it('skips non-Director member via roles pre-check, falls back to Director, and makes zero personal /assets calls', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      charRepo.upsertCharacter({
        characterId: 101,
        characterName: 'Grunt Member',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [
          'esi-assets.read_corporation_assets.v1',
          'esi-characters.read_corporation_roles.v1'
        ]
      });
      charRepo.upsertCharacter({
        characterId: 102,
        characterName: 'Corp Director',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [
          'esi-assets.read_corporation_assets.v1',
          'esi-characters.read_corporation_roles.v1'
        ]
      });

      const calledAssetPaths: Array<{ path: string; characterId?: number }> = [];
      const esiStub = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/characters/101/roles/') return { roles: ['Trader'] };
          if (reqPath === '/characters/102/roles/') return { roles: ['Director'] };
          if (reqPath === '/corporations/98576302/') return { name: 'Looney Tunes Logistics', ticker: 'L.T.L' };
          if (reqPath === '/universe/names') return [];
          return null;
        }),
        requestAllPages: vi.fn(async (reqPath: string, opts?: { characterId?: number }) => {
          calledAssetPaths.push({ path: reqPath, characterId: opts?.characterId });
          if (reqPath === '/corporations/98576302/assets/' && opts?.characterId === 102) {
            return [
              {
                item_id: 9100,
                type_id: 587,
                location_id: 60003760,
                location_type: 'station',
                location_flag: 'CorpSAG1',
                quantity: 2,
                is_singleton: false
              }
            ];
          }
          return [];
        })
      };

      const service = new AssetsService(db, charRepo, esiStub as never);
      const result = await service.syncCorpAssets(98576302);

      expect(result).toHaveLength(1);
      expect(calledAssetPaths).toEqual([
        { path: '/corporations/98576302/assets/', characterId: 102 }
      ]);
    } finally {
      db.close();
    }
  });

  it('values corp blueprint copies at 0 ISK', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      charRepo.upsertCharacter({
        characterId: 201,
        characterName: 'Director Pilot',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [
          'esi-assets.read_corporation_assets.v1',
          'esi-characters.read_corporation_roles.v1'
        ]
      });

      db.run(
        'INSERT OR REPLACE INTO sde_inv_types (type_id, type_name, group_id, published) VALUES (?, ?, ?, ?)',
        [20185, 'Covetor Blueprint', 105, 1]
      );
      db.run(
        'INSERT OR REPLACE INTO market_global_prices (type_id, average_price, adjusted_price, updated_at) VALUES (?, ?, ?, ?)',
        [20185, 2_000_000_000, 2_000_000_000, Date.now()]
      );

      const esiStub = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/characters/201/roles/') return { roles: ['Director'] };
          if (reqPath === '/corporations/98576302/') return { name: 'L.T.L', ticker: 'L.T.L' };
          if (reqPath === '/universe/names') return [];
          return null;
        }),
        requestAllPages: vi.fn(async () => [
          {
            item_id: 9200,
            type_id: 20185,
            location_id: 60003760,
            location_type: 'station',
            location_flag: 'CorpSAG1',
            quantity: 1,
            is_singleton: true,
            is_blueprint_copy: true
          }
        ])
      };

      const service = new AssetsService(db, charRepo, esiStub as never);
      const result = await service.syncCorpAssets(98576302);
      expect(result).toHaveLength(1);
      expect(result[0].unitPrice).toBe(0);
      expect(result[0].totalValue).toBe(0);
    } finally {
      db.close();
    }
  });

  it('resolves legacy 32-bit ship rig location IDs as Ship #<id> instead of Location #<id>', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      charRepo.upsertCharacter({
        characterId: 625869408,
        characterName: 'Grildar Sloan',
        corporationId: 98491871,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: []
      });

      db.run(
        `INSERT INTO character_assets (
           character_id, item_id, type_id, location_id, location_type, location_flag, quantity, is_singleton, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [625869408, 1024071355878, 31722, 682807126, 'item', 'RigSlot0', 1, 1, Date.now()]
      );

      const service = new AssetsService(db, charRepo, {} as never);
      const assets = service.listAssets(625869408, false);
      expect(assets).toHaveLength(1);
      expect(assets[0].locationName).toBe('Ship #682807126');
      expect(assets[0].destinationId).toBeNull();
    } finally {
      db.close();
    }
  });
});
