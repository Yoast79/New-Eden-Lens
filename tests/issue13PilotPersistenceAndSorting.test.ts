import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { sortCharactersByName } from '../src/core/hooks/useSyncedPilot';

const ROOT = process.cwd();

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Issue #13: pilot persistence across pages/sub-tabs and A-Z raw select sorting', () => {
  it('sortCharactersByName sorts characters A-Z without mutating the input array', () => {
    const input = [
      { characterId: 3, characterName: 'Zeus' },
      { characterId: 1, characterName: 'Arygon' },
      { characterId: 2, characterName: 'Kirania' }
    ];
    const sorted = sortCharactersByName(input);
    expect(sorted.map((c) => c.characterName)).toEqual(['Arygon', 'Kirania', 'Zeus']);
    expect(input.map((c) => c.characterName)).toEqual(['Zeus', 'Arygon', 'Kirania']);
  });

  it('useSyncedPilot and useSyncedOwnerScope preserve aggregate modes and propagate pilot changes via selectCharacter', () => {
    const src = readSrc('src/core/hooks/useSyncedPilot.ts');
    expect(src).toContain('selectCharacter');
    expect(src).toContain("prev === null ? null : activeCharacterId");
    expect(src).toContain("prev.kind === 'char' && prev.characterId !== activeCharacterId");
  });

  it('IndustryCalculatorModule shares one OwnerScopeValue across Crafting Calculator, Blueprint Browser, and Active Jobs', () => {
    const src = readSrc('src/modules/industry-calculator/IndustryCalculatorModule.tsx');
    expect(src).toContain('useSyncedOwnerScope');
    expect(src).toContain('const [industryScope, setIndustryScope] = useSyncedOwnerScope');
    expect(src).not.toContain('setBpScope');
    expect(src).not.toContain('setJobsScope');
    expect(src.match(/value=\{industryScope\}/g)?.length ?? 0).toBe(3);
  });

  it('sorts the remaining raw character select lists A-Z using sortCharactersByName', () => {
    expect(readSrc('src/modules/tactical-map/TacticalMapModule.tsx')).toContain('sortCharactersByName(characters)');
    expect(readSrc('src/modules/skill-planner/SkillFarmingTab.tsx')).toContain('sortCharactersByName(availableToAdd)');
    expect(readSrc('src/modules/standings/StandingsModule.tsx')).toContain('sortCharactersByName(characters)');

    const additionalSorted = [
      'src/modules/mail/MailModule.tsx',
      'src/modules/calendar/CalendarModule.tsx',
      'src/modules/intel-tracker/IntelTrackerModule.tsx',
      'src/modules/killboard/KillboardModule.tsx',
      'src/core/components/MultiboxGridBar.tsx'
    ];
    for (const rel of additionalSorted) {
      const src = readSrc(rel);
      expect(src).toContain('sortCharactersByName(characters)');
      expect(src).not.toMatch(/\{characters\.map\(\((?:c|ch)\)\s*=>\s*\(\s*<(?:option|button)/);
    }
  });
});
