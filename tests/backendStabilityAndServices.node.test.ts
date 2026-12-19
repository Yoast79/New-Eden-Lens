import { EventEmitter } from 'events';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { ChildProcess } from 'child_process';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockWindows,
  mockClipboardReadText,
  mockSsoSession,
  mockAuthWindows
} = vi.hoisted(() => {
  const ssoSession = {
    cookies: {
      flushStore: vi.fn().mockResolvedValue(undefined)
    },
    clearStorageData: vi.fn().mockResolvedValue(undefined),
    webRequest: {
      onCompleted: vi.fn()
    }
  };
  return {
    mockWindows: [] as Array<{ isDestroyed: () => boolean; webContents: { send: ReturnType<typeof vi.fn> } }>,
    mockClipboardReadText: vi.fn(() => ''),
    mockSsoSession: ssoSession,
    mockAuthWindows: [] as Array<EventEmitter & {
      isDestroyed: () => boolean;
      close: ReturnType<typeof vi.fn>;
      loadURL: ReturnType<typeof vi.fn>;
      webContents: {
        setWindowOpenHandler: ReturnType<typeof vi.fn>;
        on: ReturnType<typeof vi.fn>;
      };
    }>
  };
});

vi.mock('electron', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EventEmitter: NodeEventEmitter } = require('events') as typeof import('events');
  class MockBrowserWindow extends NodeEventEmitter {
    webContents = {
      setWindowOpenHandler: vi.fn(),
      on: vi.fn(),
      send: vi.fn()
    };
    close = vi.fn(() => {
      this.destroyed = true;
    });
    loadURL = vi.fn().mockResolvedValue(undefined);
    private destroyed = false;
    constructor() {
      super();
      mockAuthWindows.push(this as unknown as (typeof mockAuthWindows)[number]);
    }
    isDestroyed(): boolean {
      return this.destroyed;
    }
    static getAllWindows() {
      return mockWindows;
    }
    static getFocusedWindow() {
      return null;
    }
  }

  return {
    app: {
      getPath: vi.fn(() => os.tmpdir()),
      getAppPath: vi.fn(() => process.cwd())
    },
    BrowserWindow: MockBrowserWindow,
    Notification: {
      isSupported: vi.fn(() => false)
    },
    clipboard: {
      readText: mockClipboardReadText
    },
    nativeImage: {
      createFromPath: vi.fn(() => ({ isEmpty: () => true }))
    },
    safeStorage: {
      isEncryptionAvailable: vi.fn(() => false),
      encryptString: vi.fn((s: string) => Buffer.from(s)),
      decryptString: vi.fn((b: Buffer) => b.toString('utf8'))
    },
    session: {
      fromPartition: vi.fn(() => mockSsoSession)
    },
    shell: {
      openExternal: vi.fn()
    }
  };
});

import blueprintsJson from '@electron/data/blueprints.json';
import { AppRepository } from '@electron/db/repositories/appRepo';
import { AnalyticsService } from '@electron/services/analytics-service';
import { PkceAuthService } from '@electron/services/auth-pkce';
import { CalendarService } from '@electron/services/calendar-service';
import { HitDetectorService } from '@electron/services/hit-detector-service';
import { IndustryService } from '@electron/services/industry-service';
import { IntelService } from '@electron/services/intel-service';
import { KillboardService } from '@electron/services/killboard-service';
import { MailService } from '@electron/services/mail-service';
import { NavigationService } from '@electron/services/navigation-service';
import { BackgroundScheduler } from '@electron/services/scheduler';
import { classifySdeHardwareItem } from '@electron/services/sde-hardware-tree';
import { StandingsService } from '@electron/services/standings-service';
import { WinForegroundMonitor, isEveOrSelfWindowTitle } from '@electron/utils/winForegroundMonitor';
import type { LocalDatabase } from '@electron/db/connection';
import type { CharacterRepository } from '@electron/db/repositories/characterRepo';
import type { EsiClient } from '@electron/services/esi-client';
import type { MarketService } from '@electron/services/market-service';
import type { SkillPlannerService } from '@electron/services/skill-planner-service';

function createFakeChildProcess(): ChildProcess & {
  stdinWrites: string[];
  stdinEnded: boolean;
  emitStdout: (text: string) => void;
} {
  const proc = new EventEmitter() as ChildProcess & {
    stdinWrites: string[];
    stdinEnded: boolean;
    emitStdout: (text: string) => void;
  };
  const stdin = new EventEmitter() as unknown as NodeJS.WritableStream & {
    destroyed: boolean;
    write: (chunk: string) => boolean;
    end: () => void;
  };
  stdin.destroyed = false;
  proc.stdinWrites = [];
  proc.stdinEnded = false;
  stdin.write = (chunk: string) => {
    proc.stdinWrites.push(chunk);
    return true;
  };
  stdin.end = (() => {
    proc.stdinEnded = true;
    stdin.destroyed = true;
  }) as unknown as typeof stdin.end;

  const stdout = new EventEmitter() as NodeJS.ReadableStream;
  proc.stdin = stdin as unknown as ChildProcess['stdin'];
  proc.stdout = stdout as unknown as ChildProcess['stdout'];
  proc.stderr = null;
  Object.defineProperty(proc, 'killed', { value: false, writable: true, configurable: true });
  Object.defineProperty(proc, 'exitCode', { value: null, writable: true, configurable: true });
  proc.kill = vi.fn(() => {
    (proc as { killed: boolean }).killed = true;
    return true;
  });
  proc.emitStdout = (text: string) => {
    stdout.emit('data', Buffer.from(text, 'utf8'));
  };
  return proc;
}

describe('WinForegroundMonitor and title matching', () => {
  it('matches EVE and New Eden Lens titles', () => {
    expect(isEveOrSelfWindowTitle('EVE - Pilot Name')).toBe(true);
    expect(isEveOrSelfWindowTitle('EVE Online Launcher')).toBe(true);
    expect(isEveOrSelfWindowTitle('New Eden Lens - In-Game Overlay')).toBe(true);
    expect(isEveOrSelfWindowTitle('Visual Studio Code')).toBe(false);
  });

  it('spawns only one persistent worker across multiple polls, skips while in-flight, and cleans up on stop', () => {
    const fakeProc = createFakeChildProcess();
    const spawnFn = vi.fn(() => fakeProc);
    const monitor = new WinForegroundMonitor(spawnFn, 'win32');
    const seen: string[] = [];

    monitor.poll((t) => seen.push(t));
    // While waiting for stdout, second poll should not queue another stdin write
    monitor.poll((t) => seen.push(t));
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(fakeProc.stdinWrites).toHaveLength(1);

    fakeProc.emitStdout('EVE - Main Pilot\r\n');
    expect(seen).toEqual(['EVE - Main Pilot']);

    // Next poll reuses the same persistent worker
    monitor.poll((t) => seen.push(t));
    expect(spawnFn).toHaveBeenCalledTimes(1);
    expect(fakeProc.stdinWrites).toHaveLength(2);

    fakeProc.emitStdout('Notepad\n');
    expect(seen).toEqual(['EVE - Main Pilot', 'Notepad']);

    monitor.stop();
    expect(fakeProc.stdinEnded).toBe(true);
    expect(fakeProc.kill).toHaveBeenCalledTimes(1);
  });
});

describe('HitDetectorService', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    Object.defineProperty(process, 'platform', { value: originalPlatform });
    vi.restoreAllMocks();
  });

  it('primes offsets when switching directory while running so old combat logs are not replayed', () => {
    const dirA = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-hd-a-'));
    const dirB = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-hd-b-'));
    try {
      const logB = path.join(dirB, '20260101_000000.txt');
      fs.writeFileSync(
        logB,
        'Listener: Test Pilot\n[ 2026.01.01 00:00:01 ] (combat) 250 from Serpentis Rat - Light Neutron Blaster - Hits\n',
        'utf8'
      );

      const svc = new HitDetectorService();
      svc.start(dirA);
      // Switching to dirB while already running must prime offsets for dirB
      svc.start(dirB);
      (svc as unknown as { pollLogs: () => void }).pollLogs();
      expect(svc.getStatus().hits).toEqual({});

      // Appending a new hit after switching directory is detected normally
      fs.appendFileSync(
        logB,
        '[ 2026.01.01 00:00:02 ] (combat) 300 from Guristas Rat - Heavy Missile - Smashes\n',
        'utf8'
      );
      (svc as unknown as { pollLogs: () => void }).pollLogs();
      expect(svc.getStatus().hits['test pilot']?.damage).toBe(300);
      svc.stop();
    } finally {
      fs.rmSync(dirA, { recursive: true, force: true });
      fs.rmSync(dirB, { recursive: true, force: true });
    }
  });

  it('kills focusProc on stop and strips CR/LF from characterName', async () => {
    Object.defineProperty(process, 'platform', { value: 'win32' });
    const fakeProc = createFakeChildProcess();
    const svc = new HitDetectorService();
    (svc as unknown as { focusProc: ChildProcess }).focusProc = fakeProc;

    const ok = await svc.focusEveClient('Pilot\r\nEvil');
    expect(ok).toBe(true);
    expect(fakeProc.stdinWrites).toEqual(['Pilot Evil\n']);

    svc.stop();
    expect(fakeProc.kill).toHaveBeenCalledTimes(1);
  });
});

describe('KillboardService stop/start concurrency', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('prevents duplicate concurrent pollLoops on rapid stop/start', async () => {
    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined),
      run: vi.fn(),
      transaction: vi.fn()
    } as unknown as LocalDatabase;

    let fetchCount = 0;
    let resolveFirstFetch: (() => void) | undefined;
    globalThis.fetch = vi.fn((_url, init) => {
      fetchCount += 1;
      const callIdx = fetchCount;
      return new Promise<Response>((resolve, reject) => {
        if (callIdx === 1) {
          resolveFirstFetch = () =>
            resolve(
              new Response(JSON.stringify({ sequence: 100 }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' }
              })
            );
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        } else {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }
      });
    }) as typeof fetch;

    const svc = new KillboardService(mockDb);
    svc.start(() => null);
    await Promise.resolve();
    svc.stop();
    svc.start(() => null);
    await Promise.resolve();

    // Even if first fetch had resolved late, runId prevents a second loop from continuing
    if (resolveFirstFetch) resolveFirstFetch();
    await Promise.resolve();
    svc.stop();

    expect(fetchCount).toBe(2);
    expect(svc.isRunning()).toBe(false);
  });

  it('routes killmail hydration and /universe/names through EsiClient when provided', async () => {
    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined),
      run: vi.fn(),
      transaction: vi.fn()
    } as unknown as LocalDatabase;

    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      requestedUrls.push(u);
      if (u.includes('/api/stats/')) {
        return new Response(JSON.stringify({ shipsDestroyed: 1, shipsLost: 0, iskDestroyed: 1000, iskLost: 0 }), {
          status: 200
        });
      }
      if (u.includes('/api/')) {
        return new Response(JSON.stringify([{ killmail_id: 999, zkb: { hash: 'abc123', totalValue: 5000 } }]), {
          status: 200
        });
      }
      throw new Error(`Unexpected direct fetch: ${u}`);
    }) as typeof fetch;

    const esiRequest = vi.fn(async (endpoint: string) => {
      if (endpoint === '/latest/killmails/999/abc123/') {
        return {
          killmail_id: 999,
          killmail_time: '2026-01-01T00:00:00Z',
          solar_system_id: 30000142,
          victim: { character_id: 10, ship_type_id: 587 },
          attackers: [{ character_id: 20, final_blow: true, ship_type_id: 587 }]
        };
      }
      if (endpoint === '/universe/names') {
        return [
          { id: 10, name: 'Victim' },
          { id: 20, name: 'Attacker' }
        ];
      }
      return [];
    });

    const svc = new KillboardService(mockDb, { request: esiRequest } as unknown as EsiClient);
    const res = await svc.lookupEntity('character', 20, 'kills', 1, 25);

    expect(res.kills).toHaveLength(1);
    expect(esiRequest).toHaveBeenCalledWith(
      '/latest/killmails/999/abc123/',
      expect.objectContaining({ query: { datasource: 'tranquility' } })
    );
    expect(esiRequest).toHaveBeenCalledWith(
      '/universe/names',
      expect.objectContaining({ method: 'POST', body: [20, 10] })
    );
    expect(requestedUrls.some((u) => u.includes('esi.evetech.net'))).toBe(false);
  });
});

describe('BackgroundScheduler and AppRepository', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockClipboardReadText.mockReset();
    mockClipboardReadText.mockReturnValue('');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('clears previous timers on repeated start(), avoids polling full app_settings when disabled, and skips destroyed windows', () => {
    const settingsRows = [{ key: 'clipboardAutoWatch', value: 'false' }];
    const mockDb = {
      all: vi.fn(() => settingsRows),
      get: vi.fn(() => ({ value: 'false' })),
      run: vi.fn(),
      transaction: vi.fn()
    } as unknown as LocalDatabase;
    const appRepo = new AppRepository(mockDb);
    const scheduler = new BackgroundScheduler(
      appRepo,
      { listCharacters: () => [] } as unknown as CharacterRepository,
      {} as unknown as EsiClient
    );

    const win = {
      destroyed: false,
      isDestroyed() {
        return this.destroyed;
      },
      webContents: { send: vi.fn() }
    };

    scheduler.start(() => win as unknown as Electron.BrowserWindow);
    scheduler.start(() => win as unknown as Electron.BrowserWindow);

    vi.advanceTimersByTime(3000);
    // Single cached check on first tick, zero full-table queries
    expect((mockDb.all as ReturnType<typeof vi.fn>)).not.toHaveBeenCalled();
    expect((mockDb.get as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);

    settingsRows[0].value = 'true';
    appRepo.updateSettings({ clipboardAutoWatch: true });
    mockClipboardReadText.mockReturnValue('Tritanium\t100');
    vi.advanceTimersByTime(800);
    // Still only 1 send despite two start() calls because old interval was cleared
    expect(win.webContents.send).toHaveBeenCalledTimes(1);

    win.destroyed = true;
    mockClipboardReadText.mockReturnValue('Pyerite\t200');
    vi.advanceTimersByTime(800);
    expect(win.webContents.send).toHaveBeenCalledTimes(1);

    scheduler.stop();
  });
});

describe('PkceAuthService cleanup', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockSsoSession.webRequest.onCompleted.mockClear();
    mockSsoSession.cookies.flushStore.mockClear();
    mockAuthWindows.length = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('clears webRequest listener and closes connections on cleanup', async () => {
    const authService = new PkceAuthService(
      { getSettings: () => ({ esiClientId: 'test-client' }) } as unknown as AppRepository,
      {} as unknown as CharacterRepository
    );

    const waitPromise = (
      authService as unknown as {
        waitForCallbackCode: (state: string, url: string) => Promise<string>;
      }
    ).waitForCallbackCode('state-1', 'https://login.eveonline.com/v2/oauth/authorize');

    // Attach rejection handler immediately to avoid unhandled rejection warning
    const settledRejection = expect(waitPromise).rejects.toThrow(
      'EVE SSO login window was closed before completing authorization.'
    );

    // Wait for http.Server.listen callback
    await vi.waitFor(() => {
      expect(mockAuthWindows.length).toBe(1);
    });

    mockAuthWindows[0].emit('closed');
    await settledRejection;

    expect(mockSsoSession.webRequest.onCompleted).toHaveBeenCalledWith(null);
    expect(mockSsoSession.cookies.flushStore).toHaveBeenCalled();
  });
});

describe('SdeHardwareTree combat drone classification', () => {
  it('classifies Heavy, Medium, Sentry, and Light combat drones accurately', () => {
    const classify = (typeName: string) =>
      classifySdeHardwareItem(null, {
        typeId: 1,
        typeName,
        groupName: 'Combat Drone',
        categoryId: 18,
        dbMarketGroupId: null,
        dbMetaGroupId: null,
        techLevel: 2,
        metaLevel: 5,
        slotKind: 'drone'
      }).sizeTier;

    expect(classify('Praetor II')).toBe('Heavy');
    expect(classify('Berserker II')).toBe('Heavy');
    expect(classify('Wasp II')).toBe('Heavy');
    expect(classify('Gecko')).toBe('Heavy');
    expect(classify('Ogre II')).toBe('Heavy');

    expect(classify('Infiltrator II')).toBe('Medium');
    expect(classify('Hammerhead II')).toBe('Medium');
    expect(classify('Vespa II')).toBe('Medium');
    expect(classify('Valkyrie II')).toBe('Medium');

    expect(classify('Garde II')).toBe('Sentry');
    expect(classify('Curator II')).toBe('Sentry');
    expect(classify('Warden II')).toBe('Sentry');
    expect(classify('Bouncer II')).toBe('Sentry');

    expect(classify('Hobgoblin II')).toBe('Light');
    expect(classify('Warrior II')).toBe('Light');
  });
});

describe('AnalyticsService killmail attribution & active ship sync', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('attributes only killmails where target characters are attackers when zKillboard is unreachable', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('zKB offline')) as typeof fetch;

    const killmails = [
      {
        raw_json: JSON.stringify({
          killmail: { attackers: [{ character_id: 90001 }] }
        })
      },
      {
        raw_json: JSON.stringify({
          killmail: { attackers: [{ character_id: 77777 }] }
        })
      }
    ];

    const rawMock = {
      run: vi.fn(),
      prepare: vi.fn(() => ({ run: vi.fn(), free: vi.fn() }))
    };
    const mockDb = {
      all: vi.fn((sql: string) => {
        if (sql.includes('FROM killmails')) return killmails;
        return [];
      }),
      get: vi.fn((sql: string) => {
        if (sql.includes('FROM killmails WHERE victim_character_id')) return { cnt: 0 };
        return undefined;
      }),
      run: vi.fn(),
      transaction: vi.fn((fn: (raw: typeof rawMock) => void) => fn(rawMock))
    } as unknown as LocalDatabase;

    const svc = new AnalyticsService(
      mockDb,
      {
        listCharacters: () => [{ characterId: 90001, characterName: 'Pilot One', scopes: [] }]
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

    const res = await svc.syncAndGetAnalytics(90001);
    expect(res.totalKills).toBe(1);
    expect(res.totalLosses).toBe(0);
  });

  it('preserves undocked active ship in character_assets during syncCharacterFinanceAndClones', async () => {
    const insertedAssets: unknown[][] = [];
    const insertedNames: unknown[][] = [];
    const rawMock = {
      run: vi.fn((sql: string, params?: unknown[]) => {
        if (sql.includes('character_asset_names') && params) {
          insertedNames.push(params);
        }
      }),
      prepare: vi.fn(() => ({
        run: vi.fn((params: unknown[]) => {
          insertedAssets.push(params);
        }),
        free: vi.fn()
      }))
    };

    const mockDb = {
      run: vi.fn(),
      transaction: vi.fn((fn: (raw: typeof rawMock) => void) => fn(rawMock))
    } as unknown as LocalDatabase;

    const mockEsi = {
      request: vi.fn(async (endpoint: string) => {
        if (endpoint.endsWith('/ship')) {
          return { ship_item_id: 555001, ship_name: 'My Loki', ship_type_id: 29990 };
        }
        if (endpoint.endsWith('/location')) {
          return { solar_system_id: 30000142 };
        }
        return null;
      }),
      requestAllPages: vi.fn(async () => [
        {
          item_id: 111001,
          type_id: 34,
          location_id: 60003760,
          location_type: 'station',
          location_flag: 'Hangar',
          quantity: 100,
          is_singleton: false
        }
      ])
    } as unknown as EsiClient;

    const svc = new AnalyticsService(
      mockDb,
      {
        saveWalletSnapshot: vi.fn()
      } as unknown as CharacterRepository,
      mockEsi,
      {} as unknown as SkillPlannerService
    );

    await (
      svc as unknown as { syncCharacterFinanceAndClones: (id: number) => Promise<void> }
    ).syncCharacterFinanceAndClones(90001);
    expect(insertedAssets).toHaveLength(2);
    expect(insertedAssets[1]?.[1]).toBe(555001);
    expect(insertedAssets[1]?.[5]).toBe('InSpace');
    expect(insertedNames).toEqual([[90001, 555001, 'My Loki']]);
  });
});

describe('StandingsService and IntelService org contact resolution', () => {
  it('StandingsService uses a scoped second character when the first lacks corp/alliance contact scope', async () => {
    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined)
    } as unknown as LocalDatabase;

    const chars = [
      {
        characterId: 1,
        characterName: 'Unscoped Pilot',
        corporationId: 98000001,
        allianceId: 99000001,
        scopes: []
      },
      {
        characterId: 2,
        characterName: 'Scoped Director',
        corporationId: 98000001,
        allianceId: 99000001,
        scopes: ['esi-corporations.read_contacts.v1', 'esi-alliances.read_contacts.v1']
      }
    ];

    const esiClient = {
      request: vi.fn(async (endpoint: string, opts?: { characterId?: number }) => {
        if (endpoint === '/corporations/98000001/contacts/' && opts?.characterId === 2) {
          return [{ contact_id: 5001, contact_type: 'character', standing: 5.0 }];
        }
        if (endpoint === '/alliances/99000001/contacts/' && opts?.characterId === 2) {
          return [{ contact_id: 6001, contact_type: 'alliance', standing: -10.0 }];
        }
        if (endpoint === '/universe/names/') {
          return [];
        }
        return [];
      })
    } as unknown as EsiClient;

    const svc = new StandingsService(
      mockDb,
      { listCharacters: () => chars } as unknown as CharacterRepository,
      esiClient,
      {
        clearStandingsCache: vi.fn(),
        listManualStandings: vi.fn(() => [])
      } as unknown as IntelService
    );

    const overview = await svc.getOverview(true);
    expect(overview.entries.some((e) => e.targetId === 5001 && e.ownerKind === 'corporation')).toBe(
      true
    );
    expect(overview.entries.some((e) => e.targetId === 6001 && e.ownerKind === 'alliance')).toBe(
      true
    );
  });

  it('IntelService shares in-flight org contact promises and picks a scoped character', async () => {
    const mockDb = {
      all: vi.fn((sql: string) => {
        if (sql.includes('FROM characters')) {
          return [
            {
              character_id: 1,
              character_name: 'Unscoped Pilot',
              corporation_id: 98000001,
              alliance_id: null,
              scopes: ''
            },
            {
              character_id: 2,
              character_name: 'Scoped Pilot',
              corporation_id: 98000001,
              alliance_id: null,
              scopes: 'esi-corporations.read_contacts.v1'
            }
          ];
        }
        return [];
      })
    } as unknown as LocalDatabase;

    let corpReqCount = 0;
    const esiClient = {
      request: vi.fn(async (endpoint: string, opts?: { body?: unknown }) => {
        if (endpoint === '/universe/ids') {
          return { characters: [{ id: 4242, name: 'Target Pilot' }] };
        }
        if (endpoint === '/characters/affiliation') {
          return [{ character_id: 4242, corporation_id: 98000099 }];
        }
        if (endpoint === '/characters/4242') {
          return { name: 'Target Pilot', corporation_id: 98000099, security_status: 0 };
        }
        if (endpoint === '/corporations/98000001/contacts') {
          corpReqCount += 1;
          await new Promise((r) => setTimeout(r, 10));
          return [{ contact_id: 4242, standing: -10 }];
        }
        if (endpoint.endsWith('/contacts')) {
          return [];
        }
        if (endpoint.startsWith('/characters/')) {
          return { name: 'Pilot', corporation_id: 98000001 };
        }
        if (endpoint === '/universe/names' && Array.isArray(opts?.body)) {
          return (opts.body as number[]).map((id) => ({ id, name: `Org #${id}` }));
        }
        return [];
      })
    } as unknown as EsiClient;

    const intelSvc = new IntelService(mockDb, esiClient);
    const pilots = await intelSvc.analyzeLocalPilots(['Target Pilot'], 1);

    expect(corpReqCount).toBe(1);
    expect(pilots[0]?.standing).toBe(-10);
  });
});

describe('IndustryService partially owned sub-component scaling', () => {
  it('scales child material requirements down to actualRuns when sub-components are partially owned', async () => {
    type BpSpec = {
      blueprintTypeId: number;
      blueprintName: string;
      activityId: number;
      productTypeId: number;
      productQuantity: number;
      materials: Array<{ typeId: number; typeName: string; quantity: number }>;
    };
    const bps = blueprintsJson as BpSpec[];
    const byProd = new Map(bps.map((b) => [b.productTypeId, b]));
    const targetBp = bps.find((b) =>
      b.materials.some((m) => m.quantity >= 2 && byProd.get(m.typeId)?.productQuantity === 1)
    );
    expect(targetBp).toBeDefined();

    const subMat = targetBp!.materials.find((m) => {
      const sub = byProd.get(m.typeId);
      return m.quantity >= 2 && sub?.productQuantity === 1 && sub.materials.length > 0;
    })!;
    const subBp = byProd.get(subMat.typeId)!;
    const leafMat = subBp.materials[0]!;
    const ownedSubQty = subMat.quantity - 1;

    const mockDb = {
      all: vi.fn((sql: string) => {
        if (sql.includes('FROM character_assets')) {
          return [{ type_id: subMat.typeId, qty: ownedSubQty }];
        }
        return [];
      }),
      get: vi.fn(() => undefined)
    } as unknown as LocalDatabase;

    const svc = new IndustryService(
      mockDb,
      { request: vi.fn().mockResolvedValue([]) } as unknown as EsiClient,
      { getQuotesForTypes: vi.fn().mockResolvedValue({}) } as unknown as MarketService
    );

    const res = await svc.calculate({
      blueprintTypeId: targetBp!.blueprintTypeId,
      activityId: targetBp!.activityId,
      runs: 1,
      meLevel: 0,
      teLevel: 0,
      structureMeBonusPct: 0,
      structureTeBonusPct: 0,
      rigMeBonusPct: 0,
      rigTeBonusPct: 0,
      facilityTaxPct: 0,
      solarSystemId: null,
      inputRegionId: 10000002,
      outputRegionId: 10000002,
      characterId: null,
      expandSubComponents: true,
      optimizationMode: 'custom',
      craftOverrides: { [subMat.typeId]: 'craft' },
      useOwnedMaterials: true
    });

    const subNode = res.tree.find((n) => n.typeId === subMat.typeId)!;
    expect(subNode.ownedQuantity).toBe(ownedSubQty);
    expect(subNode.buyQuantity).toBe(1);
    expect(subNode.runsNeeded).toBe(1);

    const childLeaf = subNode.children.find((c) => c.typeId === leafMat.typeId)!;
    expect(childLeaf.baseQuantity).toBe(leafMat.quantity);
    expect(childLeaf.adjustedQuantity).toBe(leafMat.quantity);
  });
});

describe('NavigationService jump gates and share code handling', () => {
  it('stores one-way jump gates with bidirectional = 0 and bidirectional gates with 1', () => {
    const runs: Array<{ sql: string; params: unknown[] }> = [];
    const rawMock = {
      run: vi.fn((sql: string, params: unknown[]) => {
        runs.push({ sql, params });
      })
    };
    const systems = new Map([
      ['jita', 30000142],
      ['perimeter', 30000144],
      ['amarr', 30002187],
      ['dodixie', 30002659]
    ]);

    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn((_sql: string, params?: unknown[]) => {
        const name = String(params?.[0] ?? '').toLowerCase();
        const id = systems.get(name);
        return id ? { solar_system_id: id } : undefined;
      }),
      transaction: vi.fn((fn: (raw: typeof rawMock) => void) => fn(rawMock))
    } as unknown as LocalDatabase;

    const svc = new NavigationService(mockDb, {} as unknown as EsiClient);
    svc.importJumpGatesText('Jita -> Perimeter\nAmarr <-> Dodixie');

    expect(runs).toHaveLength(2);
    expect(runs[0]?.params[2]).toBe(0);
    expect(runs[1]?.params[2]).toBe(1);
  });

  it('handles malformed NEL-R1 share codes cleanly without throwing', () => {
    const mockDb = {
      all: vi.fn(() => []),
      get: vi.fn(() => undefined)
    } as unknown as LocalDatabase;

    const svc = new NavigationService(mockDb, {} as unknown as EsiClient);
    const res = svc.resolveRouteShareCode({ shareCode: 'NEL-R1:!!!not-valid-json!!!' });
    expect(res.jumps).toEqual([]);
  });
});

describe('MailService transient failure cache preservation', () => {
  it('preserves cached mail headers when /mail/ fails transiently', async () => {
    const upserts: unknown[][] = [];
    const cachedHeaders = [
      {
        mail_id: 101,
        subject: 'Fleet Ping',
        from: 90002,
        timestamp: '2026-01-01T00:00:00Z',
        is_read: false,
        labels: [1]
      }
    ];
    const mockDb = {
      get: vi.fn((sql: string) => {
        if (sql.includes('FROM mail_sync_cache')) {
          return {
            headers_json: JSON.stringify(cachedHeaders),
            labels_json: JSON.stringify({ total_unread_count: 1, labels: [] }),
            lists_json: '[]',
            notifications_json: '[]',
            unread_count: 1,
            synced_at: Date.now() - 240_000
          };
        }
        return undefined;
      }),
      all: vi.fn(() => []),
      run: vi.fn((sql: string, params?: unknown[]) => {
        if (sql.includes('INSERT INTO mail_sync_cache') && params) {
          upserts.push(params);
        }
      })
    } as unknown as LocalDatabase;

    const esiClient = {
      getStatus: () => ({ rateLimitedUntil: null }),
      request: vi.fn(async (endpoint: string) => {
        if (endpoint.endsWith('/mail/')) {
          throw new Error('503 Service Unavailable');
        }
        if (endpoint.endsWith('/mail/labels/')) {
          return { total_unread_count: 1, labels: [] };
        }
        if (endpoint.endsWith('/notifications/')) {
          return [];
        }
        return [];
      })
    } as unknown as EsiClient;

    const svc = new MailService(
      mockDb,
      {
        listCharacters: () => [
          {
            characterId: 90001,
            characterName: 'Mail Pilot',
            scopes: ['esi-mail.read_mail.v1', 'esi-characters.read_notifications.v1']
          }
        ]
      } as unknown as CharacterRepository,
      esiClient
    );

    const summary = await svc.getMailbox(90001, false);
    expect(summary.headers).toHaveLength(1);
    expect(summary.headers[0]?.subject).toBe('Fleet Ping');
    expect(upserts[0]?.[1]).toBe(JSON.stringify(cachedHeaders));
  });
});

describe('CalendarService detailCache refresh and TTL', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('bypasses detailCache on forceRefresh and refreshes expired entries after 15 minutes', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    let detailVersion = 1;
    const esiClient = {
      request: vi.fn(async (endpoint: string) => {
        if (endpoint === '/characters/90001/calendar/') {
          return [
            {
              event_id: 501,
              event_date: '2026-01-02T18:00:00Z',
              title: 'Stratop',
              importance: 1
            }
          ];
        }
        if (endpoint === '/characters/90001/calendar/501/') {
          const v = detailVersion;
          return {
            event_id: 501,
            owner_id: 90001,
            owner_name: 'FC',
            owner_type: 'character' as const,
            title: `Stratop v${v}`,
            date: '2026-01-02T18:00:00Z',
            duration: 60,
            text: `Notes v${v}`
          };
        }
        return null;
      })
    } as unknown as EsiClient;

    const svc = new CalendarService(
      { all: vi.fn(() => []) } as unknown as LocalDatabase,
      {
        listCharacters: () => [
          {
            characterId: 90001,
            characterName: 'Cal Pilot',
            scopes: ['esi-calendar.read_calendar_events.v1']
          }
        ]
      } as unknown as CharacterRepository,
      esiClient
    );

    const first = await svc.getCalendar(90001, false);
    expect(first.events[0]?.title).toBe('Stratop v1');

    // Cached within 15 min when forceRefresh is false
    detailVersion = 2;
    const second = await svc.getCalendar(90001, false);
    expect(second.events[0]?.title).toBe('Stratop v1');

    // forceRefresh = true bypasses detailCache
    const forced = await svc.getCalendar(90001, true);
    expect(forced.events[0]?.title).toBe('Stratop v2');

    // After 16 minutes, detailCache expires automatically
    detailVersion = 3;
    vi.advanceTimersByTime(16 * 60 * 1000);
    const expired = await svc.getCalendar(90001, false);
    expect(expired.events[0]?.title).toBe('Stratop v3');
  });
});
