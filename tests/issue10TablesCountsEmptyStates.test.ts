import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Issue #10: SortableHeader adoption, result counts/caps, and empty states', () => {
  it('uses SortableHeader across all 15 target data tables', () => {
    const modules = [
      'src/modules/tactical-map/StructureBrowserTab.tsx',
      'src/modules/fleet-planner/FleetPlannerModule.tsx',
      'src/modules/industry-calculator/IndustryCalculatorModule.tsx',
      'src/modules/market-tracker/CorpWalletTab.tsx',
      'src/modules/structure-timers/StructureTimersModule.tsx',
      'src/modules/standings/StandingsModule.tsx',
      'src/modules/market-tracker/WalletTab.tsx',
      'src/modules/market-tracker/MarketTrackerModule.tsx',
      'src/modules/tactical-map/SightseeingTourTab.tsx',
      'src/modules/tactical-map/CynoJumpPlannerTab.tsx',
      'src/modules/killboard/KillboardModule.tsx',
      'src/modules/killboard-lookup/KillboardLookupModule.tsx',
      'src/modules/planetary-interaction/PlanetaryInteractionModule.tsx',
      'src/modules/skill-monitor/SkillMonitorModule.tsx',
      'src/modules/mining-tracker/MiningTrackerModule.tsx'
    ];

    for (const mod of modules) {
      const src = readSrc(mod);
      expect(src).toContain("from '@/core/components/SortableHeader'");
      expect(src).toContain('<SortableHeader');
    }
  });

  it('discloses row caps and result counts across capped and filtered views', () => {
    expect(readSrc('src/modules/tactical-map/AgentFinderTab.tsx')).toContain('(capped at 300)');
    expect(readSrc('src/modules/skill-monitor/SkillMonitorModule.tsx')).toContain('showing first 500');
    expect(readSrc('src/modules/market-tracker/WalletTab.tsx')).toContain('capped at 500');
    expect(readSrc('src/modules/tactical-map/StructureBrowserTab.tsx')).toContain('structures');
    expect(readSrc('src/modules/industry-calculator/IndustryCalculatorModule.tsx')).toContain('blueprints');
    expect(readSrc('src/modules/thera-turnur/TheraTurnurModule.tsx')).toContain('connections');
    expect(readSrc('src/modules/lp-conversion/LpConversionModule.tsx')).toContain('offers');
    expect(readSrc('src/modules/standings/StandingsModule.tsx')).toContain('scopeBaseEntries.length');
  });

  it('renders explicit empty states and normalized Saved Sessions headers', () => {
    expect(readSrc('src/modules/farming-tracker/FarmingTrackerModule.tsx')).toContain('No saved farming sessions yet.');
    expect(readSrc('src/modules/market-tracker/WalletTab.tsx')).toContain('No wallet entries match the current filter.');
    expect(readSrc('src/modules/market-tracker/MarketTrackerModule.tsx')).toContain('No journal entries match the current filter.');
    expect(readSrc('src/modules/tactical-map/SightseeingTourTab.tsx')).toContain('No landmarks match your search.');
    expect(readSrc('src/modules/tactical-map/CynoJumpPlannerTab.tsx')).toContain('No systems in jump range match the current filter.');
    expect(readSrc('src/modules/planetary-interaction/PlanetaryInteractionModule.tsx')).toContain('No planetary commodities match your filter.');
    expect(readSrc('src/modules/skill-monitor/SkillMonitorModule.tsx')).toContain('No skills match your search filter.');

    const mining = readSrc('src/modules/mining-tracker/MiningTrackerModule.tsx');
    expect(mining).toContain('No fleet members added yet.');
    expect(mining).toContain('label="Save Name"');
    expect(mining).toContain('label="Est. ISK Unprocessed"');
    expect(mining).toContain('label="Est. ISK Processed"');
  });
});
