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
  }
}));

import { LocalDatabase } from '@electron/db/connection';
import { AppRepository } from '@electron/db/repositories/appRepo';
import { CharacterRepository } from '@electron/db/repositories/characterRepo';
import {
  EsiClient,
  computeEsiCacheExpiresAt,
  normalizeEsiCacheKey
} from '@electron/services/esi-client';
import { FittingService } from '@electron/services/fitting-service';
import { MarketService } from '@electron/services/market-service';

const tempDirs: string[] = [];

async function createTempDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-esi-cache-test-'));
  tempDirs.push(dir);
  const db = new LocalDatabase(dir);
  await db.init();
  return db;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const dir of tempDirs.splice(0, tempDirs.length)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('computeEsiCacheExpiresAt', () => {
  it('honors long-lived Expires (1h+) without clamping to 15m and anchors to server Date', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    // Server Date is 11:55:00Z (local clock +5m ahead), Expires is 12:55:00Z -> 60m remaining
    const headers = new Headers({
      Date: 'Sat, 19 Dec 2026 11:55:00 GMT',
      Expires: 'Sat, 19 Dec 2026 12:55:00 GMT'
    });
    const expiresAt = computeEsiCacheExpiresAt(headers, false, now);
    expect(expiresAt).toBe(now + 60 * 60_000 + 1_000);
  });

  it('honors short-lived Expires (30s) without holding a 10m floor', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    const headers = new Headers({
      Date: 'Sat, 19 Dec 2026 12:00:00 GMT',
      Expires: 'Sat, 19 Dec 2026 12:00:30 GMT'
    });
    const expiresAt = computeEsiCacheExpiresAt(headers, false, now);
    expect(expiresAt).toBe(now + 30_000 + 1_000);
  });

  it('falls back to Cache-Control max-age and respects no-store', () => {
    const now = Date.parse('2026-12-19T12:00:00Z');
    expect(
      computeEsiCacheExpiresAt(new Headers({ 'Cache-Control': 'public, max-age=120' }), false, now)
    ).toBe(now + 120_000 + 1_000);
    expect(
      computeEsiCacheExpiresAt(
        new Headers({
          'Cache-Control': 'no-store',
          Expires: 'Sat, 19 Dec 2026 13:00:00 GMT'
        }),
        false,
        now
      )
    ).toBe(now);
  });
});

describe('normalizeEsiCacheKey', () => {
  it('normalizes trailing slashes and sorts query parameters', () => {
    const a = normalizeEsiCacheKey(new URL('https://esi.evetech.net/characters/1/location/?b=2&a=1'), 1);
    const b = normalizeEsiCacheKey(new URL('https://esi.evetech.net/characters/1/location?a=1&b=2'), 1);
    expect(a).toBe(b);
  });
});

describe('EsiClient Expires, ETag, and 304 Not Modified', () => {
  it('serves cached responses before Expires, sends If-None-Match after Expires, and handles 304', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));

    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const esi = new EsiClient(appRepo, {} as never);

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ kills: 42 }), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              Date: 'Sat, 19 Dec 2026 12:00:00 GMT',
              Expires: 'Sat, 19 Dec 2026 12:30:00 GMT',
              ETag: '"etag-v1"'
            }
          })
        )
        .mockResolvedValueOnce(
          new Response(null, {
            status: 304,
            headers: {
              Date: 'Sat, 19 Dec 2026 12:31:00 GMT',
              Expires: 'Sat, 19 Dec 2026 13:01:00 GMT',
              ETag: '"etag-v1"'
            }
          })
        );

      const first = await esi.request<{ kills: number }>('/universe/system_kills/');
      expect(first.kills).toBe(42);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // 20 minutes later (still before 30m Expires), normalized path without trailing slash hits cache
      vi.advanceTimersByTime(20 * 60_000);
      const cached = await esi.request<{ kills: number }>('/universe/system_kills');
      expect(cached.kills).toBe(42);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // 11 minutes later (31m total, past Expires + 1s buffer): sends If-None-Match and handles 304
      vi.advanceTimersByTime(11 * 60_000);
      const revalidated = await esi.request<{ kills: number }>('/universe/system_kills');
      expect(revalidated.kills).toBe(42);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const secondHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>;
      expect(secondHeaders['If-None-Match']).toBe('"etag-v1"');

      // Now cached until 13:01:00 GMT
      const after304 = await esi.request<{ kills: number }>('/universe/system_kills');
      expect(after304.kills).toBe(42);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });
});

describe('EsiClient.requestAllPages caching', () => {
  it('caches multi-page results until Expires and deduplicates concurrent callers', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-19T12:00:00Z'));

    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const esi = new EsiClient(appRepo, {} as never);

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ item_id: 1 }]), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              'X-Pages': '2',
              Date: 'Sat, 19 Dec 2026 12:00:00 GMT',
              Expires: 'Sat, 19 Dec 2026 13:00:00 GMT'
            }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ item_id: 2 }]), {
            status: 200,
            headers: {
              'Content-Type': 'application/json',
              Date: 'Sat, 19 Dec 2026 12:00:00 GMT',
              Expires: 'Sat, 19 Dec 2026 13:00:00 GMT'
            }
          })
        );

      const [r1, r2] = await Promise.all([
        esi.requestAllPages<{ item_id: number }>('/characters/123/assets'),
        esi.requestAllPages<{ item_id: number }>('/characters/123/assets/')
      ]);
      expect(r1).toEqual([{ item_id: 1 }, { item_id: 2 }]);
      expect(r2).toEqual([{ item_id: 1 }, { item_id: 2 }]);
      expect(fetchMock).toHaveBeenCalledTimes(2);

      // Subsequent call within 1h Expires hits cache with 0 network calls
      vi.advanceTimersByTime(30 * 60_000);
      const r3 = await esi.requestAllPages<{ item_id: number }>('/characters/123/assets');
      expect(r3).toEqual([{ item_id: 1 }, { item_id: 2 }]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });
});

describe('MarketService and FittingService route ESI calls through EsiClient', () => {
  it('MarketService routes LP offers and NPC corps through EsiClient instead of direct fetch', async () => {
    const db = await createTempDb();
    try {
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (587, 25, ?, 1)',
        ['Rifter']
      );
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected direct fetch'));
      const esiRequest = vi.fn(async (endpoint: string) => {
        if (endpoint === '/latest/loyalty/stores/1000035/offers/') {
          return [];
        }
        return [];
      });
      const market = new MarketService(db, { request: esiRequest } as unknown as EsiClient);
      const offers = await market.getLpOffers(1000035, 10000002);
      expect(offers).toEqual([]);
      expect(esiRequest).toHaveBeenCalledWith(
        '/latest/loyalty/stores/1000035/offers/',
        expect.objectContaining({ query: { datasource: 'tranquility' } })
      );
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      db.close();
    }
  });

  it('FittingService.estimateFitValue routes market order lookups through EsiClient', async () => {
    const db = await createTempDb();
    try {
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (587, 25, ?, 1)',
        ['Rifter']
      );
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('unexpected direct fetch'));
      const esiRequest = vi.fn(async () => [{ price: 1_000_000 }]);
      const fitting = new FittingService(
        db,
        new CharacterRepository(db),
        { request: esiRequest } as unknown as EsiClient
      );
      const est = await (
        fitting as unknown as {
          estimateFitValue: (shipTypeId: number, items: unknown[], regionId?: number) => Promise<number>;
        }
      ).estimateFitValue(587, [], 10000002);
      expect(esiRequest).toHaveBeenCalledWith(
        '/markets/10000002/orders',
        expect.objectContaining({ query: { order_type: 'sell', type_id: 587 } })
      );
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(est).toBe(1_000_000);
    } finally {
      db.close();
    }
  });
});
