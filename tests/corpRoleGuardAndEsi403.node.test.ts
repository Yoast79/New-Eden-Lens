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
import { AppRepository } from '@electron/db/repositories/appRepo';
import { CharacterRepository } from '@electron/db/repositories/characterRepo';
import { AnalyticsService } from '@electron/services/analytics-service';
import {
  CORP_ROLES_SCOPE,
  CORP_WALLET_ROLES,
  CORP_WALLET_SCOPE,
  checkCharacterCorpRoles,
  findFirstCharacterWithCorpRoles
} from '@electron/services/corp-roles';
import { EsiClient } from '@electron/services/esi-client';
import { StructureService } from '@electron/services/structure-service';

const tempDirs: string[] = [];

async function createTempDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-corp-roles-test-'));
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

describe('EsiClient 403 negative caching', () => {
  it('negative-caches 403 on character-scoped request() for 10 minutes and retries after expiry', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));

    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const authStub = { getValidAccessToken: vi.fn(async () => 'tok-1') };
      const esi = new EsiClient(appRepo, authStub as never);

      const fetchMock = vi
        .spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: 'Character does not have required role(s)' }), {
            status: 403,
            headers: { 'Content-Type': 'application/json' }
          })
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ division: 1, balance: 1000 }]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          })
        );

      await expect(
        esi.request('/corporations/98491871/wallets/', { characterId: 1001 })
      ).rejects.toThrow(/ESI 403/);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Second call within 10 minutes hits negative cache without calling fetch
      vi.advanceTimersByTime(5 * 60_000);
      await expect(
        esi.request('/corporations/98491871/wallets/', { characterId: 1001 })
      ).rejects.toThrow(/ESI 403/);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // After 10 minutes, negative cache expires and fetch is attempted again
      vi.advanceTimersByTime(6 * 60_000);
      const ok = await esi.request<Array<{ division: number; balance: number }>>(
        '/corporations/98491871/wallets/',
        { characterId: 1001 }
      );
      expect(ok).toEqual([{ division: 1, balance: 1000 }]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      db.close();
    }
  });

  it('negative-caches 403 on character-scoped requestAllPages() for 10 minutes', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-21T12:00:00Z'));

    const db = await createTempDb();
    try {
      const appRepo = new AppRepository(db);
      const authStub = { getValidAccessToken: vi.fn(async () => 'tok-1') };
      const esi = new EsiClient(appRepo, authStub as never);

      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
        new Response(JSON.stringify({ error: 'Forbidden' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        })
      );

      await expect(
        esi.requestAllPages('/corporations/98491871/blueprints/', { characterId: 1001 })
      ).rejects.toThrow(/ESI 403/);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(4 * 60_000);
      await expect(
        esi.requestAllPages('/corporations/98491871/blueprints/', { characterId: 1001 })
      ).rejects.toThrow(/ESI 403/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      db.close();
    }
  });
});

describe('corp-roles helpers', () => {
  it('verifies allowed, denied, and unknown role states cleanly', async () => {
    const requestMock = vi.fn(async (reqPath: string) => {
      if (reqPath === '/characters/1/roles/') return { roles: ['Director'] };
      if (reqPath === '/characters/2/roles/') return { roles: ['Junior_Accountant'] };
      if (reqPath === '/characters/3/roles/') return { roles: ['Trader'] };
      return { roles: [] };
    });
    const esiStub = { request: requestMock } as unknown as EsiClient;

    expect(
      await checkCharacterCorpRoles(esiStub, 1, CORP_WALLET_ROLES, [CORP_ROLES_SCOPE])
    ).toBe('allowed');
    expect(
      await checkCharacterCorpRoles(esiStub, 2, CORP_WALLET_ROLES, [CORP_ROLES_SCOPE])
    ).toBe('allowed');
    expect(
      await checkCharacterCorpRoles(esiStub, 3, CORP_WALLET_ROLES, [CORP_ROLES_SCOPE])
    ).toBe('denied');
    expect(
      await checkCharacterCorpRoles(esiStub, 4, CORP_WALLET_ROLES, [CORP_WALLET_SCOPE])
    ).toBe('unknown');
    expect(requestMock).toHaveBeenCalledTimes(3);
  });

  it('findFirstCharacterWithCorpRoles skips non-Director members and stops on first authorized member', async () => {
    const requestMock = vi.fn(async (reqPath: string) => {
      if (reqPath === '/characters/10/roles/') return { roles: ['Trader'] };
      if (reqPath === '/characters/20/roles/') return { roles: ['Accountant'] };
      if (reqPath === '/characters/30/roles/') return { roles: ['Director'] };
      return { roles: [] };
    });
    const esiStub = { request: requestMock } as unknown as EsiClient;

    const candidates = [
      { characterId: 10, scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE] },
      { characterId: 20, scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE] },
      { characterId: 30, scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE] }
    ];

    const res = await findFirstCharacterWithCorpRoles(
      esiStub,
      candidates,
      CORP_WALLET_SCOPE,
      CORP_WALLET_ROLES
    );
    expect(res.character?.characterId).toBe(20);
    expect(res.fallbackCandidates).toEqual([]);
    expect(requestMock).toHaveBeenCalledTimes(2);
  });
});

describe('AnalyticsService corporation wallet discovery and journal guards', () => {
  it('skips NPC corps and non-Accountant corps with zero /wallets/ calls and selects authorized Director', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      // NPC corp character (should never hit /wallets/)
      charRepo.upsertCharacter({
        characterId: 100,
        characterName: 'Npc Pilot',
        corporationId: 1000167,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE]
      });
      // Player corp with zero wallet-role members
      charRepo.upsertCharacter({
        characterId: 200,
        characterName: 'Line Member',
        corporationId: 98491871,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE]
      });
      // Player corp where first pilot lacks role and second pilot is Director
      charRepo.upsertCharacter({
        characterId: 300,
        characterName: 'Grunt Pilot',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE]
      });
      charRepo.upsertCharacter({
        characterId: 301,
        characterName: 'Corp Director',
        corporationId: 98576302,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE]
      });

      const calledPaths: string[] = [];
      const esiStub = {
        request: vi.fn(async (reqPath: string) => {
          calledPaths.push(reqPath);
          if (reqPath === '/characters/200/roles/') return { roles: [] };
          if (reqPath === '/characters/300/roles/') return { roles: ['Trader'] };
          if (reqPath === '/characters/301/roles/') return { roles: ['Director'] };
          if (reqPath === '/corporations/98576302/wallets/') {
            return [{ division: 1, balance: 5_000_000 }];
          }
          if (reqPath === '/corporations/98576302/') {
            return { name: 'Looney Tunes Logistics', ticker: 'L.T.L', member_count: 5, ceo_id: 301 };
          }
          throw new Error(`Unexpected path ${reqPath}`);
        })
      };

      const analytics = new AnalyticsService(db, charRepo, esiStub as never, {} as never);
      const accessible = await analytics.listAccessibleCorpWallets();

      expect(accessible).toEqual([
        {
          corporationId: 98576302,
          corporationName: 'Looney Tunes Logistics',
          characterId: 301,
          balances: [{ division: 1, balance: 5_000_000 }]
        }
      ]);
      expect(calledPaths).not.toContain('/corporations/1000167/wallets/');
      expect(calledPaths).not.toContain('/corporations/98491871/wallets/');
      expect(calledPaths).toContain('/corporations/98576302/wallets/');
    } finally {
      db.close();
    }
  });

  it('getCorpWalletDivisionJournal returns accessDenied without throwing when role is denied or ESI returns 403', async () => {
    const db = await createTempDb();
    try {
      const charRepo = new CharacterRepository(db);
      charRepo.upsertCharacter({
        characterId: 200,
        characterName: 'Line Member',
        corporationId: 98491871,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE, CORP_ROLES_SCOPE]
      });
      charRepo.upsertCharacter({
        characterId: 201,
        characterName: 'Legacy Scope Pilot',
        corporationId: 98491871,
        accessToken: 'a',
        refreshToken: 'r',
        tokenExpiresAt: Date.now() + 3600_000,
        scopes: [CORP_WALLET_SCOPE]
      });

      const esiStub = {
        request: vi.fn(async (reqPath: string) => {
          if (reqPath === '/characters/200/roles/') return { roles: [] };
          if (reqPath === '/corporations/98491871/wallets/') {
            throw new Error('ESI 403 on /corporations/98491871/wallets/: {"error":"Character does not have required role(s)"}');
          }
          return [];
        })
      };

      const analytics = new AnalyticsService(db, charRepo, esiStub as never, {} as never);

      // Denied by pre-check (no /wallets/ call)
      const deniedByRole = await analytics.getCorpWalletDivisionJournal(98491871, 200, 1);
      expect(deniedByRole).toEqual({ balances: [], journal: [], accessDenied: true });

      // Fallback character without read_corporation_roles scope catches ESI 403 cleanly
      const deniedByEsi = await analytics.getCorpWalletDivisionJournal(98491871, 201, 1);
      expect(deniedByEsi).toEqual({ balances: [], journal: [], accessDenied: true });
    } finally {
      db.close();
    }
  });
});

describe('StructureService role guards', () => {
  it('skips /corporations/{id}/structures for NPC corps and characters without Station_Manager/Director', async () => {
    const db = await createTempDb();
    try {
      const calledPaths: string[] = [];
      const esiStub = {
        request: vi.fn(async (reqPath: string) => {
          calledPaths.push(reqPath);
          if (reqPath === '/characters/100') return { corporation_id: 1000167 };
          if (reqPath === '/characters/200') return { corporation_id: 98491871 };
          if (reqPath === '/corporations/98491871') return { name: 'Test Corp' };
          if (reqPath === '/characters/200/roles/') return { roles: ['Trader'] };
          if (reqPath === '/characters/300') return { corporation_id: 98576302 };
          if (reqPath === '/corporations/98576302') return { name: 'Structure Corp' };
          if (reqPath === '/characters/300/roles/') return { roles: ['Station_Manager'] };
          if (reqPath === '/corporations/98576302/structures') return [];
          return null;
        })
      };

      const structureService = new StructureService(db, esiStub as never);

      await structureService.listStructures(100);
      expect(calledPaths).not.toContain('/corporations/1000167/structures');

      await structureService.listStructures(200);
      expect(calledPaths).not.toContain('/corporations/98491871/structures');

      await structureService.listStructures(300);
      expect(calledPaths).toContain('/corporations/98576302/structures');
    } finally {
      db.close();
    }
  });
});

describe('CorpWalletTab IPC usage regression check', () => {
  it('uses main-process analytics IPC instead of probing /corporations/ wallets from renderer', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/modules/market-tracker/CorpWalletTab.tsx'),
      'utf8'
    );
    expect(src).toContain('listAccessibleCorpWallets');
    expect(src).toContain('getCorpWalletJournal');
    expect(src).not.toMatch(/esi\.request[^\n]*\/corporations\//);
  });
});
