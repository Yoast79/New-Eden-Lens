import os from 'os';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { mockSend } = vi.hoisted(() => ({
  mockSend: vi.fn()
}));

vi.mock('electron', () => ({
  app: {
    getAppPath: () => process.cwd(),
    getPath: () => os.tmpdir(),
    isPackaged: false
  },
  BrowserWindow: {
    getAllWindows: () => [
      {
        isDestroyed: () => false,
        webContents: { send: mockSend }
      }
    ]
  }
}));

import { AnalyticsService } from '@electron/services/analytics-service';
import { EsiClient } from '@electron/services/esi-client';
import type { LocalDatabase } from '@electron/db/connection';
import type { AppRepository } from '@electron/db/repositories/appRepo';
import type { CharacterRepository } from '@electron/db/repositories/characterRepo';
import type { SkillPlannerService } from '@electron/services/skill-planner-service';

afterEach(() => {
  mockSend.mockClear();
  vi.restoreAllMocks();
});

describe('EsiClient.getStatus queue depth', () => {
  it('reports queuedRequests while requests wait behind MAX_CONCURRENT_ESI', async () => {
    const esi = new EsiClient(
      { getSettings: () => ({ esiCompatibilityDate: '2026-08-18' }) } as unknown as AppRepository,
      {} as never
    );

    const releases: Array<() => void> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          releases.push(() =>
            resolve(
              new Response(JSON.stringify({ ok: true }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              })
            )
          );
        })
    );

    const p1 = esi.request('/a');
    const p2 = esi.request('/b');
    const p3 = esi.request('/c');
    const p4 = esi.request('/d');

    await vi.waitFor(() => {
      expect(esi.getStatus().activeRequests).toBe(2);
      expect(esi.getStatus().queuedRequests).toBe(2);
    });

    let resolvedCount = 0;
    while (resolvedCount < 4) {
      const release = releases.shift();
      if (release) {
        resolvedCount += 1;
        release();
      }
      await new Promise((r) => setTimeout(r, 15));
    }

    await Promise.all([p1, p2, p3, p4]);
    expect(esi.getStatus().activeRequests).toBe(0);
    expect(esi.getStatus().queuedRequests).toBe(0);
  });
});

describe('AnalyticsService progress events', () => {
  it('emits analytics:progress milestones across syncAndGetAnalytics', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined),
      run: vi.fn(),
      transaction: vi.fn((fn: (raw: unknown) => void) =>
        fn({
          run: vi.fn(),
          prepare: vi.fn(() => ({ run: vi.fn(), free: vi.fn() }))
        })
      )
    } as unknown as LocalDatabase;

    const svc = new AnalyticsService(
      mockDb,
      {
        listCharacters: () => [{ characterId: 1001, characterName: 'Test Pilot', scopes: [] }],
        saveWalletSnapshot: vi.fn()
      } as unknown as CharacterRepository,
      {
        request: vi.fn().mockResolvedValue(null),
        requestAllPages: vi.fn().mockResolvedValue([])
      } as unknown as EsiClient,
      {
        getSkillOverview: vi.fn().mockResolvedValue({
          totalSp: 0,
          unallocatedSp: 0,
          queue: [],
          attributes: null
        }),
        syncCharacterAttributesAndImplants: vi.fn().mockResolvedValue(null)
      } as unknown as SkillPlannerService
    );

    await svc.syncAndGetAnalytics(1001);

    const events = mockSend.mock.calls
      .filter((c) => c[0] === 'analytics:progress')
      .map((c) => c[1] as { pct: number; label: string; scope?: string });

    expect(events.length).toBeGreaterThanOrEqual(6);
    expect(events[0]?.pct).toBe(5);
    expect(events.some((e) => e.label.includes('Test Pilot'))).toBe(true);
    expect(events[events.length - 1]).toEqual({
      pct: 100,
      label: 'Complete',
      scope: 'pilot'
    });
  });

  it('uses requestAllPages for character contracts when counting outstanding contracts', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));

    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined),
      run: vi.fn(),
      transaction: vi.fn((fn: (raw: unknown) => void) =>
        fn({
          run: vi.fn(),
          prepare: vi.fn(() => ({ run: vi.fn(), free: vi.fn() }))
        })
      )
    } as unknown as LocalDatabase;

    const requestAllPages = vi.fn(async (endpoint: string) => {
      if (endpoint === '/characters/1001/contracts/') {
        return [
          { status: 'outstanding' },
          { status: 'finished' },
          { status: 'outstanding' }
        ];
      }
      return [];
    });

    const svc = new AnalyticsService(
      mockDb,
      {
        listCharacters: () => [
          {
            characterId: 1001,
            characterName: 'Contract Pilot',
            scopes: ['esi-contracts.read_character_contracts.v1']
          }
        ],
        saveWalletSnapshot: vi.fn()
      } as unknown as CharacterRepository,
      {
        request: vi.fn().mockResolvedValue(null),
        requestAllPages
      } as unknown as EsiClient,
      {
        getSkillOverview: vi.fn().mockResolvedValue({
          totalSp: 0,
          unallocatedSp: 0,
          queue: [],
          attributes: null
        }),
        syncCharacterAttributesAndImplants: vi.fn().mockResolvedValue(null)
      } as unknown as SkillPlannerService
    );

    const res = await svc.syncAndGetAnalytics(1001);
    expect(requestAllPages).toHaveBeenCalledWith(
      '/characters/1001/contracts/',
      expect.objectContaining({ characterId: 1001 })
    );
    expect(res.outstandingContractsCount).toBe(2);
  });
});
