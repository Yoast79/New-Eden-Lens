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

import { LocalDatabase } from '@electron/db/connection';
import type { CharacterRepository } from '@electron/db/repositories/characterRepo';
import type { EsiClient } from '@electron/services/esi-client';
import { FittingService } from '@electron/services/fitting-service';

const ROOT = process.cwd();
const tempDirs: string[] = [];

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
}

async function createDb(): Promise<LocalDatabase> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-issue16-'));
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

describe('Issue #16: Ship Fitter scopes and pilot clone/implant simulation', () => {
  it('adds scope and owner_label columns to character_fittings in schema and migrations', () => {
    const schema = readSrc('electron/db/schema.sql');
    expect(schema).toContain("scope TEXT NOT NULL DEFAULT 'character'");
    expect(schema).toContain("owner_label TEXT NOT NULL DEFAULT ''");

    const conn = readSrc('electron/db/connection.ts');
    expect(conn).toContain("PRAGMA table_info(character_fittings)");
    expect(conn).toContain("ALTER TABLE character_fittings ADD COLUMN scope");
    expect(conn).toContain("ALTER TABLE character_fittings ADD COLUMN owner_label");
  });

  it('saves, filters, and deletes character, corporation, and alliance fittings', async () => {
    const db = await createDb();
    db.run(
      `INSERT INTO characters (character_id, character_name, refresh_token_enc, token_expires_at, scopes, is_default, added_at)
       VALUES (1001, 'Pilot One', 'tok', 9999999999999, '[]', 1, 1000), (1002, 'Pilot Two', 'tok', 9999999999999, '[]', 0, 1000)`
    );
    db.run(
      `INSERT INTO sde_inv_types (type_id, type_name, group_id, published)
       VALUES (17715, 'Gila', 26, 1)`
    );

    const mockEsi = { request: vi.fn() } as unknown as EsiClient;
    const mockCharRepo = {} as unknown as CharacterRepository;
    const service = new FittingService(db, mockCharRepo, mockEsi);

    service.saveFitting({
      characterId: 1001,
      scope: 'character',
      name: 'Pilot Gila',
      shipTypeId: 17715,
      eftText: '[Gila, Pilot Gila]',
      items: []
    });
    service.saveFitting({
      characterId: 1001,
      scope: 'corporation',
      ownerLabel: 'Home Defense',
      name: 'Corp Doctrine Gila',
      shipTypeId: 17715,
      eftText: '[Gila, Corp Doctrine Gila]',
      items: []
    });
    service.saveFitting({
      characterId: 1001,
      scope: 'alliance',
      ownerLabel: 'Mainline',
      name: 'Alliance Gila',
      shipTypeId: 17715,
      eftText: '[Gila, Alliance Gila]',
      items: []
    });

    // Pilot 1002 sees shared corp/alliance doctrines even when filtering by characterId = 1002 with scope='all'
    const pilot2All = service.listFittings(1002, 'all');
    expect(pilot2All.map((f) => f.name).sort()).toEqual(['Alliance Gila', 'Corp Doctrine Gila']);

    const pilot1Char = service.listFittings(1001, 'character');
    expect(pilot1Char.map((f) => f.name)).toEqual(['Pilot Gila']);

    const corpFits = service.listFittings(1002, 'corporation');
    expect(corpFits).toHaveLength(1);
    expect(corpFits[0].ownerLabel).toBe('Home Defense');
    expect(corpFits[0].characterId).toBeNull();

    const allianceFits = service.listFittings(1002, 'alliance');
    expect(allianceFits).toHaveLength(1);
    expect(allianceFits[0].ownerLabel).toBe('Mainline');

    const afterDelete = service.deleteFitting(corpFits[0].id, 1001, 'all');
    expect(afterDelete.some((f) => f.name === 'Corp Doctrine Gila')).toBe(false);

    db.close();
  });

  it('fetches, caches, and resolves pilot active implants and jump clones in getPilotClones', async () => {
    const db = await createDb();
    db.run(
      `INSERT INTO characters (character_id, character_name, refresh_token_enc, token_expires_at, scopes, is_default, added_at)
       VALUES (2001, 'Clone Pilot', 'tok', 9999999999999, '[]', 1, 1000)`
    );
    db.run(
      `INSERT INTO sde_inv_types (type_id, type_name, group_id, description, published)
       VALUES (19551, 'Mid-grade Snake Alpha', 745, 'Increases <b>velocity</b>.<br>Slot 1.', 1), (13209, 'Inherent Implants Squire PG', 744, 'Adds powergrid.', 1)`
    );
    db.run(
      `INSERT INTO sde_dogma_attributes (attribute_id, attribute_name, display_name, unit_id)
       VALUES (177, 'memoryBonus', 'Memory', NULL), (323, 'powerEngineeringOutputBonus', 'Powergrid Output', 105)`
    );
    db.run(
      `INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value)
       VALUES (19551, 331, 1), (19551, 177, 5), (13209, 331, 6), (13209, 323, 5)`
    );
    db.run(
      `INSERT INTO sde_sta_stations (station_id, station_name, solar_system_id, corporation_id)
       VALUES (60003760, 'Jita IV - Moon 4 - Caldari Navy Assembly Plant', 30000142, 1000035)`
    );

    const requestMock = vi.fn(async (endpoint: string) => {
      if (endpoint.endsWith('/implants/')) return [13209, 19551];
      if (endpoint.endsWith('/clones/')) {
        return {
          home_location: { location_id: 60003760 },
          jump_clones: [
            {
              jump_clone_id: 555,
              location_id: 60003760,
              name: 'PvP Snake',
              implants: [19551]
            }
          ]
        };
      }
      return null;
    });

    const service = new FittingService(
      db,
      {} as unknown as CharacterRepository,
      { request: requestMock } as unknown as EsiClient
    );

    const first = await service.getPilotClones(2001, false);
    expect(requestMock).toHaveBeenCalledTimes(2);
    expect(first.activeImplants.map((i) => `${i.slot}:${i.name}`)).toEqual([
      '1:Mid-grade Snake Alpha',
      '6:Inherent Implants Squire PG'
    ]);
    expect(first.activeImplants[0].effects).toContain('+5 Memory');
    expect(first.activeImplants[0].description).toBe('Increases velocity. Slot 1.');
    expect(first.activeImplants[1].effects).toContain('+5% Powergrid Output');
    expect(service.resolveImplants([13209])[0].effects).toContain('+5% Powergrid Output');
    expect(first.jumpClones[0].name).toBe('PvP Snake');
    expect(first.jumpClones[0].locationName).toContain('Jita IV');

    // Second call uses fresh SQLite character_clones row without calling ESI
    const second = await service.getPilotClones(2001, false);
    expect(requestMock).toHaveBeenCalledTimes(2);
    expect(second.jumpClones).toHaveLength(1);

    // forceRefresh=true hits ESI again
    await service.getPilotClones(2001, true);
    expect(requestMock).toHaveBeenCalledTimes(4);

    db.close();
  });

  it('wires scope filter, save scope selector, and clone selector in ShipFitterModule', () => {
    const src = readSrc('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(src).toContain('aria-label="Simulation Clone"');
    expect(src).toContain('Clone: No Implants');
    expect(src).toContain('Clone: Active');
    expect(src).toContain('effectiveImplantTypeIds');
    expect(src).toContain('summarizeCloneImplants');
    expect(src).toContain('aria-label="Active Clone Implants"');
    expect(src).toContain('group-hover:block');
    expect(src).toContain('imp.effects');
    expect(src).toContain('imp.description');
    expect(src).toContain('window.eveLens.fitting.getPilotClones');
    expect(src).toContain('window.eveLens.fitting.delete');
    expect(src).toContain('Corp / Alliance / Doctrine Label');
  });
});
