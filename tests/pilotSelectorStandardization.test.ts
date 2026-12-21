import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ownerScopeToQueryParams,
  sortCharactersByName,
  sortCorporationsByName
} from '../src/core/components/OwnerScopeSelector';

const ROOT_DIR = path.resolve(__dirname, '..');

function readRel(relPath: string): string {
  return fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
}

describe('Issue #4 PilotSelector and OwnerScopeSelector standardization', () => {
  it('supports optional allLabel, dark option styling, and name sorting in PilotSelector', () => {
    const src = readRel('src/core/components/PilotSelector.tsx');
    expect(src).toContain('allLabel?: string');
    expect(src).toContain('value="all" className="bg-eve-bg text-eve-text"');
    expect(src).toContain('className="bg-eve-bg text-eve-text"');
    expect(src).toContain('localeCompare');
  });

  it('places Corporations before Characters and sorts both in OwnerScopeSelector', () => {
    const src = readRel('src/core/components/OwnerScopeSelector.tsx');
    const corpGroupIdx = src.indexOf('<optgroup label="Corporations"');
    const charGroupIdx = src.indexOf('<optgroup label="Characters"');
    expect(corpGroupIdx).toBeGreaterThan(-1);
    expect(charGroupIdx).toBeGreaterThan(corpGroupIdx);
    expect(src).toContain('sortCharactersByName');
    expect(src).toContain('sortCorporationsByName');
    expect(src).toContain('className="bg-eve-bg text-eve-text"');
  });

  it('sorts characters and corporations alphabetically (case-insensitive)', () => {
    const sortedChars = sortCharactersByName([
      { characterId: 1, characterName: 'zeus' },
      { characterId: 2, characterName: 'Arygon' },
      { characterId: 3, characterName: 'chloe' }
    ]);
    expect(sortedChars.map((c) => c.characterName)).toEqual(['Arygon', 'chloe', 'zeus']);

    const sortedCorps = sortCorporationsByName([
      { corporationId: 2000001, name: 'zeta Works' },
      { corporationId: 2000002, name: 'Alpha Logistics' },
      { corporationId: 2000003, name: 'emerald Syndicate' }
    ]);
    expect(sortedCorps.map((c) => c.name)).toEqual([
      'Alpha Logistics',
      'emerald Syndicate',
      'zeta Works'
    ]);
  });

  it('maps all five OwnerScopeValue kinds via ownerScopeToQueryParams', () => {
    const chars = [
      { characterId: 101, characterName: 'Alpha', corporationId: 98000001 },
      { characterId: 102, characterName: 'Beta', corporationId: 98000002 }
    ];
    expect(ownerScopeToQueryParams({ kind: 'all_with_corp' }, 101, chars)).toEqual({
      characterId: null,
      includeCorp: true,
      corporationId: null,
      corpOnly: false,
      skillPilotId: 101,
      useAllCharactersAssets: true
    });
    expect(ownerScopeToQueryParams({ kind: 'all_chars' }, 101, chars)).toEqual({
      characterId: null,
      includeCorp: false,
      corporationId: null,
      corpOnly: false,
      skillPilotId: 101,
      useAllCharactersAssets: true
    });
    expect(ownerScopeToQueryParams({ kind: 'all_corps' }, 101, chars)).toEqual({
      characterId: null,
      includeCorp: true,
      corporationId: null,
      corpOnly: true,
      skillPilotId: 101,
      useAllCharactersAssets: false
    });
    expect(ownerScopeToQueryParams({ kind: 'corp', corporationId: 98000002 }, 101, chars)).toEqual({
      characterId: null,
      includeCorp: true,
      corporationId: 98000002,
      corpOnly: true,
      skillPilotId: 102,
      useAllCharactersAssets: false
    });
    expect(
      ownerScopeToQueryParams({ kind: 'char', characterId: 101, includeCorp: false }, 102, chars)
    ).toEqual({
      characterId: 101,
      includeCorp: false,
      corporationId: null,
      corpOnly: false,
      skillPilotId: 101,
      useAllCharactersAssets: false
    });
  });

  it('removes the duplicate Standings character selector', () => {
    const src = readRel('src/modules/standings/StandingsModule.tsx');
    expect(src).toContain('<PilotSelector');
    expect(src).not.toContain('All Registered Characters');
  });

  it('uses useAccounts and PilotSelector in CynoJumpPlannerTab instead of auth.listCharacters', () => {
    const src = readRel('src/modules/tactical-map/CynoJumpPlannerTab.tsx');
    expect(src).toContain('useAccounts');
    expect(src).toContain('<PilotSelector');
    expect(src).not.toContain('auth.listCharacters()');
  });

  it('uses PilotSelector across standardized pilot-only modules', () => {
    const files = [
      'src/modules/route-planner/RoutePlannerModule.tsx',
      'src/modules/skill-planner/SkillPlannerModule.tsx',
      'src/modules/skill-monitor/SkillMonitorModule.tsx',
      'src/modules/lp-conversion/LpConversionModule.tsx',
      'src/modules/tactical-map/StructureBrowserTab.tsx',
      'src/modules/pilot-analytics/PilotAnalyticsModule.tsx',
      'src/modules/planetary-interaction/PlanetaryInteractionModule.tsx',
      'src/modules/calendar/CalendarModule.tsx',
      'src/modules/mail/MailModule.tsx',
      'src/modules/market-tracker/MarketTrackerModule.tsx'
    ];
    for (const file of files) {
      expect(readRel(file), `${file} should render PilotSelector`).toContain('<PilotSelector');
    }
  });

  it('uses OwnerScopeSelector in IndustryCalculatorModule and AssetsBrowserModule', () => {
    expect(readRel('src/modules/industry-calculator/IndustryCalculatorModule.tsx')).toContain(
      '<OwnerScopeSelector'
    );
    expect(readRel('src/modules/assets-browser/AssetsBrowserModule.tsx')).toContain(
      '<OwnerScopeSelector'
    );
  });

  it('resolves corporation names via /universe/names/ instead of getAllCorporations in usePlayerCorporations', () => {
    const src = readRel('src/core/hooks/usePlayerCorporations.ts');
    expect(src).toContain('/universe/names/');
    expect(src).not.toContain('getAllCorporations');
  });
});
