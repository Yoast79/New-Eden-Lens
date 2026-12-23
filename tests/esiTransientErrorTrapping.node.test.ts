import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
  net: {},
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}));

import { LocalDatabase } from '../electron/db/connection';
import type { AppRepository } from '../electron/db/repositories/appRepo';
import { CharacterRepository } from '../electron/db/repositories/characterRepo';
import type { PkceAuthService } from '../electron/services/auth-pkce';
import { EsiClient } from '../electron/services/esi-client';
import { SkillPlannerService } from '../electron/services/skill-planner-service';

const tempDirs: string[] = [];

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8').replace(/\r\n/g, '\n');
}

function makeClient() {
  const mockAppRepo = {
    getSettings: () => ({ esiCompatibilityDate: '2026-08-18' })
  } as unknown as AppRepository;
  const mockAuth = {
    getValidAccessToken: async () => 'token',
    refreshAccessToken: async () => 'token2'
  } as unknown as PkceAuthService;
  return new EsiClient(mockAppRepo, mockAuth, 5);
}

describe('Transient ESI 5xx error trapping', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop();
      if (dir && fs.existsSync(dir)) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });

  it('retries once on ESI 504 Timeout contacting tranquility and succeeds on 200', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ error: 'Timeout contacting tranquility', timeout: 10 }), {
            status: 504
          });
        }
        return new Response(JSON.stringify([1001, 1002]), {
          status: 200,
          headers: { 'Cache-Control': 'max-age=60' }
        });
      })
    );

    const client = makeClient();
    const res = await client.request<number[]>('/characters/2118034396/implants/', {
      characterId: 2118034396
    });
    expect(calls).toBe(2);
    expect(res).toEqual([1001, 1002]);
  });

  it('falls back to stale cached data when Tranquility returns 504 after expiry', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ charisma: 20 }), {
            status: 200,
            headers: {
              ETag: '"v1"',
              Expires: new Date(Date.now() - 10_000).toUTCString()
            }
          });
        }
        return new Response(JSON.stringify({ error: 'Timeout contacting tranquility' }), {
          status: 504
        });
      })
    );

    const client = makeClient();
    const first = await client.request<{ charisma: number }>('/characters/2118034396/attributes/', {
      characterId: 2118034396
    });
    expect(first).toEqual({ charisma: 20 });

    const second = await client.request<{ charisma: number }>('/characters/2118034396/attributes/', {
      characterId: 2118034396
    });
    expect(second).toEqual({ charisma: 20 });
    expect(calls).toBe(3); // initial + 1 retry after 504 -> returned stale cache
  });

  it('negative-caches uncached 504 failures for 20s so repeated calls do not hammer ESI', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: 'Timeout contacting tranquility' }), {
          status: 504
        });
      })
    );

    const client = makeClient();
    await expect(
      client.request('/characters/2118034396/clones/', { characterId: 2118034396 })
    ).rejects.toThrow('ESI 504');
    expect(calls).toBe(2);

    await expect(
      client.request('/characters/2118034396/clones/', { characterId: 2118034396 })
    ).rejects.toThrow('ESI 504');
    expect(calls).toBe(2); // served from 20s negative cache
  });

  it('traps esi:request in register-handlers & preload and reads local assets in SkillFarmingTab', () => {
    const handlersSrc = readSrc('electron/ipc/register-handlers.ts');
    expect(handlersSrc).toContain('__esiEnvelope: true');
    expect(handlersSrc).toContain('console.warn(`[ESI] ${msg}`)');

    const preloadSrc = readSrc('electron/preload.ts');
    expect(preloadSrc).toContain("'__esiEnvelope' in res");

    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).toContain('window.eveLens.assets.list(null, true)');
    expect(farmingSrc).not.toContain('/characters/${c.characterId}/assets/');
  });

  it('falls back to expired cached data WITHOUT an ETag when ESI returns 504', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ charisma: 17, intelligence: 27, memory: 21, perception: 17, willpower: 17 }), {
            status: 200,
            headers: {
              Expires: new Date(Date.now() - 10_000).toUTCString()
            }
          });
        }
        return new Response(JSON.stringify({ error: 'Timeout contacting tranquility', timeout: 10 }), {
          status: 504
        });
      })
    );

    const client = makeClient();
    const first = await client.request<{ intelligence: number }>('/characters/2118034396/attributes/', {
      characterId: 2118034396
    });
    expect(first.intelligence).toBe(27);

    const second = await client.request<{ intelligence: number }>('/characters/2118034396/attributes/', {
      characterId: 2118034396
    });
    expect(second.intelligence).toBe(27);
    expect(calls).toBe(3);
  });

  it('SkillPlannerService persists attributes, active implants, and skillqueue to SQLite and falls back on 504', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-504-fallback-'));
    tempDirs.push(dir);
    const db = new LocalDatabase(dir);
    await db.init();
    try {
      db.run(
        'INSERT INTO characters (character_id, character_name, refresh_token_enc, token_expires_at, scopes, is_default, added_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
        [2118034396, 'Farm Pilot', 'enc', 9999999999, '[]', 1000]
      );
      db.run('INSERT INTO sde_inv_groups (group_id, category_id, group_name, published) VALUES (255, 16, ?, 1)', ['Gunnery']);
      db.run('INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)', [
        10212,
        740,
        'Memory Augmentation - Improved'
      ]);
      db.run('INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)', [
        3300,
        255,
        'Gunnery'
      ]);

      let failEsi = false;
      const mockEsi = {
        request: async <T,>(reqPath: string): Promise<T> => {
          if (failEsi) {
            throw new Error(`ESI 504 on ${reqPath}: {"error":"Timeout contacting tranquility"}`);
          }
          if (reqPath.includes('/attributes')) {
            return {
              charisma: 17,
              intelligence: 27,
              memory: 21,
              perception: 17,
              willpower: 17
            } as unknown as T;
          }
          if (reqPath.includes('/implants')) {
            return [10212] as unknown as T;
          }
          if (reqPath.includes('/skillqueue')) {
            return [
              {
                queue_position: 0,
                skill_id: 3300,
                finished_level: 5,
                start_date: '2026-12-23T00:00:00.000Z',
                finish_date: '2026-12-24T00:00:00.000Z'
              }
            ] as unknown as T;
          }
          if (reqPath.includes('/skills')) {
            return { skills: [], total_sp: 5_500_000, unallocated_sp: 0 } as unknown as T;
          }
          return [] as unknown as T;
        }
      } as unknown as EsiClient;

      const charRepo = new CharacterRepository(db);
      const svc = new SkillPlannerService(db, charRepo, mockEsi);

      const first = await svc.getSkillMonitor(2118034396);
      expect(first.attributes.intelligence).toBe(27);
      expect(first.implants.map((i) => i.typeId)).toEqual([10212]);
      expect(first.queue.length).toBe(1);
      expect(first.queue[0].skillId).toBe(3300);

      // Simulate Tranquility 504 outage on subsequent reload
      failEsi = true;
      const fallback = await svc.getSkillMonitor(2118034396);
      expect(fallback.attributes).toEqual({
        charisma: 17,
        intelligence: 27,
        memory: 21,
        perception: 17,
        willpower: 17
      });
      expect(fallback.implants.map((i) => i.typeId)).toEqual([10212]);
      expect(fallback.queue.length).toBe(1);
      expect(fallback.queue[0].skillId).toBe(3300);

      // Verify characters.attributes_json was NOT overwritten with 20s
      const row = db.get<{ attributes_json: string }>(
        'SELECT attributes_json FROM characters WHERE character_id = ?',
        [2118034396]
      );
      expect(JSON.parse(row!.attributes_json).intelligence).toBe(27);
    } finally {
      db.close();
    }
  });

  it('SkillFarmingTab routes pilot data through backend IPC + localStorage cache without raw implants/attributes/clones ESI calls', () => {
    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).toContain('window.eveLens.skills.getSkillMonitor');
    expect(farmingSrc).toContain('window.eveLens.fitting.getPilotClones');
    expect(farmingSrc).toContain('eveLens:spFarmerPilotDataCache:v1');
    expect(farmingSrc).not.toContain('/implants/');
    expect(farmingSrc).not.toContain('/attributes/');
    expect(farmingSrc).not.toContain('/clones/');
  });
});
