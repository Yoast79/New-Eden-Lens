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
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}));

import { LocalDatabase } from '@electron/db/connection';
import type { CharacterRepository } from '@electron/db/repositories/characterRepo';
import type { EsiClient } from '@electron/services/esi-client';
import { IntelService } from '@electron/services/intel-service';
import { StandingsService } from '@electron/services/standings-service';

const ROOT = process.cwd();
const tempDirs: string[] = [];

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

async function createDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-issue50-'));
  tempDirs.push(dir);
  const db = new LocalDatabase(dir);
  await db.init();
  return db;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('Upstream #50 bugfixes', () => {
  it('prevents icons, svgs, buttons, and labels from text selection and image dragging', () => {
    const css = readSrc('src/styles/photon.css');
    expect(css).toContain('img,\nsvg,\nbutton,\n[role=\'button\'],\nsummary,\nlabel');
    expect(css).toContain('user-select: none;');
    expect(css).toContain('-webkit-user-drag: none;');
  });

  it('prioritizes Windows .ico in resolveAppIconPath and passes windowIcon to BrowserWindow and setIcon', () => {
    const main = readSrc('electron/main.ts');
    const win32Block = main.slice(
      main.indexOf('export function resolveAppIconPath'),
      main.indexOf('export function loadAppIcon')
    );
    expect(win32Block.indexOf('icon.ico')).toBeLessThan(win32Block.indexOf('Logo Transparent.png'));
    expect(main).toContain('const windowIcon = process.platform === \'win32\' && appIconPath ? appIconPath : appIcon;');
    expect(main).toContain('icon: windowIcon');
  });

  it('StandingsService skips NPC corps, caps org retries to 2, persists manual standings, and preserves cache on note/delete updates', async () => {
    const db = await createDb();
    const esiPaths: string[] = [];

    const mockEsi = {
      request: vi.fn(async (endpoint: string) => {
        esiPaths.push(endpoint);
        if (endpoint === '/universe/factions/') return [];
        if (endpoint === '/universe/names/') return [{ id: 98000001, name: 'Test Player Corp', category: 'corporation' }];
        if (endpoint.endsWith('/contacts/')) {
          return [{ contact_id: 99000001, contact_type: 'character', standing: 5 }];
        }
        if (endpoint.endsWith('/contacts/labels/')) return [];
        return [];
      })
    } as unknown as EsiClient;

    const mockCharRepo = {
      listCharacters: () => [
        {
          characterId: 1001,
          characterName: 'Pilot One',
          corporationId: 1000125, // NPC corp (< 2_000_000)
          allianceId: null,
          scopes: ['esi-characters.read_contacts.v1', 'esi-corporations.read_contacts.v1']
        },
        {
          characterId: 1002,
          characterName: 'Pilot Two',
          corporationId: 98000001,
          allianceId: null,
          scopes: ['esi-corporations.read_contacts.v1']
        },
        {
          characterId: 1003,
          characterName: 'Pilot Three',
          corporationId: 98000001,
          allianceId: null,
          scopes: ['esi-corporations.read_contacts.v1']
        },
        {
          characterId: 1004,
          characterName: 'Pilot Four',
          corporationId: 98000001,
          allianceId: null,
          scopes: ['esi-corporations.read_contacts.v1']
        }
      ]
    } as unknown as CharacterRepository;

    const intelService = new IntelService(db, mockEsi);
    const invalidateSpy = vi.spyOn(intelService, 'invalidateStandingsCache');
    const standingsService = new StandingsService(db, mockCharRepo, mockEsi, intelService);

    const overview = await standingsService.getOverview(true);
    expect(overview.entries.length).toBe(2);
    // NPC corp 1000125 never queried for /contacts/
    expect(esiPaths.some((p) => p.includes('/corporations/1000125/contacts/'))).toBe(false);
    // Player corp 98000001 queried once for /contacts/ (first candidate succeeded, max 2 candidates)
    expect(esiPaths.filter((p) => p === '/corporations/98000001/contacts/').length).toBe(1);

    const callsBeforeWrite = esiPaths.length;
    const afterManual = await standingsService.writeStanding({
      writeToGame: false,
      characterId: null,
      targetName: 'Bad Hostile',
      standing: -10,
      sourceLabel: 'Personal',
      notes: 'Watch out'
    });
    expect(afterManual.entries.some((e) => e.source === 'manual' && e.id.startsWith('manual:') && e.targetName === 'Bad Hostile')).toBe(true);
    expect(invalidateSpy).toHaveBeenCalled();

    standingsService.saveNote(99000001, 'Friendly logi');
    const afterNote = await standingsService.getOverview(false);
    expect(afterNote.entries.find((e) => e.targetId === 99000001)?.notes).toBe('Friendly logi');
    // Zero extra ESI calls triggered by saveNote + getOverview(false)
    expect(esiPaths.length).toBe(callsBeforeWrite);

    const manualEntry = afterNote.entries.find((e) => e.source === 'manual');
    expect(manualEntry?.manualId).toBeDefined();
    standingsService.removeManualStandingFromCache(manualEntry!.manualId!);
    const afterRemove = await standingsService.getOverview(false);
    expect(afterRemove.entries.some((e) => e.source === 'manual')).toBe(false);

    db.close();
  });

  it('StandingsModule guards NPC standings by scope, caches names, and switches scopeTab on save', () => {
    const src = readSrc('src/modules/standings/StandingsModule.tsx');
    expect(src).toContain('esi-characters.read_standings.v1');
    expect(src).toContain('cache.names[String(item.id)] = item.name;');
    expect(src).toContain("setScopeTab(writeToGame ? 'character' : 'manual')");
  });

  it('invalidates SDE caches in FittingService and MarketService and refreshes modules on SDE update', () => {
    expect(readSrc('electron/services/fitting-service.ts')).toContain('invalidateSdeCaches()');
    expect(readSrc('electron/services/market-service.ts')).toContain('invalidateSdeCaches()');
    const handlers = readSrc('electron/ipc/register-handlers.ts');
    expect(handlers).toContain('deps.fittingService.invalidateSdeCaches()');
    expect(handlers).toContain('deps.marketService.invalidateSdeCaches()');
    expect(handlers).toContain('deps.standingsService.removeManualStandingFromCache(id)');
    const appSrc = readSrc('src/App.tsx');
    expect(appSrc).toContain('const handleSdeUpdated = useCallback');
    expect(appSrc).toContain('onSdeUpdated={handleSdeUpdated}');
    expect(appSrc).toContain('onUpdated={handleSdeUpdated}');
  });
});
