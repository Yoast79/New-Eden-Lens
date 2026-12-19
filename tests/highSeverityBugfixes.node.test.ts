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
  Notification: class {
    static isSupported() {
      return false;
    }
    show() {}
  }
}));

import { LocalDatabase } from '@electron/db/connection';
import { AppRepository } from '@electron/db/repositories/appRepo';
import { CharacterRepository } from '@electron/db/repositories/characterRepo';
import { SdeRepository } from '@electron/db/repositories/sdeRepo';
import { EsiClient } from '@electron/services/esi-client';
import { FittingService } from '@electron/services/fitting-service';
import { IntelTrackerService } from '@electron/services/intel-tracker-service';
import { MarketService } from '@electron/services/market-service';

const tempDirs: string[] = [];

async function createTempDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-bugfix-test-'));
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

describe('SDE SQL queries (FittingService & SdeRepository)', () => {
  it('FittingService.getAllSkillIds joins sde_inv_groups without querying missing category_id column', async () => {
    const db = await createTempDb();
    try {
      db.run('INSERT INTO sde_inv_groups (group_id, category_id, group_name, published) VALUES (255, 16, ?, 1)', [
        'Gunnery'
      ]);
      db.run('INSERT INTO sde_inv_groups (group_id, category_id, group_name, published) VALUES (25, 6, ?, 1)', [
        'Frigate'
      ]);
      db.run('INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (3300, 255, ?, 1)', [
        'Gunnery'
      ]);
      db.run('INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (587, 25, ?, 1)', [
        'Rifter'
      ]);

      const charRepo = new CharacterRepository(db);
      const esiClient = {} as EsiClient;
      const fitting = new FittingService(db, charRepo, esiClient);
      const ids = (fitting as unknown as { getAllSkillIds(): number[] }).getAllSkillIds();
      expect(ids).toEqual([3300]);
    } finally {
      db.close();
    }
  });

  it('SdeRepository.getStationsByCorps queries sde_sta_stations and falls back to npc-stations.json when empty', async () => {
    const db = await createTempDb();
    try {
      const sdeRepo = new SdeRepository(db);

      // 1. Direct sde_sta_stations table
      db.run(
        'INSERT INTO sde_solar_systems (solar_system_id, region_id, constellation_id, solar_system_name, security, x, y, z) VALUES (30000142, 10000002, 20000020, ?, 0.94, 0, 0, 0)',
        ['Jita']
      );
      db.run(
        'INSERT INTO sde_sta_stations (station_id, station_name, solar_system_id, corporation_id) VALUES (60003760, ?, 30000142, 1000035)',
        ['Jita IV - Moon 4 - Caldari Navy Assembly Plant']
      );
      const direct = sdeRepo.getStationsByCorps([1000035]);
      expect(direct).toHaveLength(1);
      expect(direct[0].stationName).toContain('Caldari Navy');

      // 2. Fallback to bundled npc-stations.json when sde_sta_stations is empty
      db.run('DELETE FROM sde_sta_stations');
      db.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)', [
        'npcLpCorpsCache',
        JSON.stringify([{ id: 1000002, name: 'CBD Corporation' }]),
        Date.now()
      ]);
      const fallback = sdeRepo.getStationsByCorps([1000002]);
      expect(fallback.length).toBeGreaterThan(0);
      expect(fallback[0].corporationId).toBe(1000002);
      expect(fallback[0].stationName).toContain('CBD Corporation');
    } finally {
      db.close();
    }
  });
});

describe('EsiClient pagination and concurrency', () => {
  it('requestAllPages rejects when page 2 fails instead of returning truncated page 1 data', async () => {
    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const esi = new EsiClient(appRepo, {} as never);

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ item_id: 1 }]), {
            status: 200,
            headers: { 'X-Pages': '2', 'Content-Type': 'application/json' }
          })
        )
        .mockResolvedValueOnce(new Response('Server Error', { status: 500 }));

      await expect(esi.requestAllPages('/characters/123/assets')).rejects.toThrow(/ESI 500/);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });

  it('acquireSlot enforces MAX_CONCURRENT_ESI even under burst arrivals', async () => {
    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const esi = new EsiClient(appRepo, {} as never);

      let inFlight = 0;
      let maxObserved = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
        inFlight += 1;
        if (inFlight > maxObserved) maxObserved = inFlight;
        await new Promise((r) => setTimeout(r, 15));
        inFlight -= 1;
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        });
      });

      await Promise.all([
        esi.request('/a'),
        esi.request('/b'),
        esi.request('/c'),
        esi.request('/d'),
        esi.request('/e')
      ]);
      expect(maxObserved).toBeLessThanOrEqual(2);
    } finally {
      db.close();
    }
  });
});

describe('IntelTrackerService Local channel matching', () => {
  it('matches setups configured for "Local" even when display channel is "<System> Local"', async () => {
    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const tracker = new IntelTrackerService(db, appRepo);
      tracker.setSetups([
        {
          id: 'setup-local',
          name: 'Local Watch',
          description: '',
          enabled: true,
          channels: ['Local'],
          watches: [{ id: 'w1', keyword: 'hostile', operator: 'OR', wholeWord: false, sound: 'ping' }],
          maxJumps: 5,
          rangeBased: false,
          rangeSource: 'live',
          systemAlertSound: 'none',
          showInOverlay: true
        }
      ]);

      (
        tracker as unknown as {
          processChatLine(ch: string, raw: string, display?: string): void;
        }
      ).processChatLine('Local', '[ 2026.12.19 12:00:00 ] Scout > hostile neutral in local', 'Jita Local');

      const events = tracker.getRecentEvents();
      expect(events).toHaveLength(1);
      expect(events[0].channel).toBe('Jita Local');
      expect(events[0].matchedWatches).toEqual(['hostile']);
    } finally {
      db.close();
    }
  });
});

describe('MarketService PLEX global region lookup', () => {
  it('queries Fuzzwork with 19000001 for PLEX and falls back to ESI if Fuzzwork returns 0', async () => {
    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const esi = new EsiClient(appRepo, {} as never);
      const market = new MarketService(db, esi);

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              '44992': { buy: { max: '0', volume: '0' }, sell: { min: '0', volume: '0' } }
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );

      const esiMock = vi.spyOn(esi, 'request').mockResolvedValueOnce([
        {
          order_id: 1,
          type_id: 44992,
          is_buy_order: false,
          price: 5_850_000,
          volume_remain: 100,
          min_volume: 1,
          location_id: 60003760,
          system_id: 30000142,
          issued: '2026-12-19T00:00:00Z',
          duration: 90
        },
        {
          order_id: 2,
          type_id: 44992,
          is_buy_order: true,
          price: 5_750_000,
          volume_remain: 200,
          min_volume: 1,
          location_id: 60003760,
          system_id: 30000142,
          issued: '2026-12-19T00:00:00Z',
          duration: 90
        }
      ]);

      const quotes = await market.getQuotesForTypes(10000002, [44992]);
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining('region=19000001&types=44992'),
        expect.any(Object)
      );
      expect(esiMock).toHaveBeenCalledWith(
        '/markets/19000001/orders',
        expect.objectContaining({ query: expect.objectContaining({ type_id: 44992 }) })
      );
      expect(quotes[44992].sellMin).toBe(5_850_000);
      expect(quotes[44992].buyMax).toBe(5_750_000);
    } finally {
      db.close();
    }
  });
});

describe('LocalDatabase flush resilience', () => {
  it('survives transient EBUSY on fs.renameSync without throwing', async () => {
    const db = await createTempDb();
    try {
      db.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)', ['k', 'v', 1]);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.spyOn(fs, 'renameSync').mockImplementation(() => {
        const err = new Error('busy') as NodeJS.ErrnoException;
        err.code = 'EBUSY';
        throw err;
      });

      expect(() => db.flushNow()).not.toThrow();
      warnSpy.mockRestore();
    } finally {
      db.close();
    }
  });

  it('flushAsync survives transient EBUSY on fs.promises.rename via writeFile fallback', async () => {
    const db = await createTempDb();
    try {
      db.run('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?)', ['k2', 'v2', 2]);
      vi.spyOn(fs.promises, 'rename').mockImplementation(async () => {
        const err = new Error('busy') as NodeJS.ErrnoException;
        err.code = 'EBUSY';
        throw err;
      });
      const writeSpy = vi.spyOn(fs.promises, 'writeFile');

      await expect(
        (db as unknown as { flushAsync(): Promise<void> }).flushAsync()
      ).resolves.toBeUndefined();
      expect(writeSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
    } finally {
      db.close();
    }
  });
});
