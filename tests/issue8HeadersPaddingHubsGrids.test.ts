import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readSrc(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('Issue #8: outer padding, standardized headers, hub tabs, and grid overflow fixes', () => {
  it('standardizes outer padding to p-4 and removes nested p-3 in AllPilotsOverviewTab', () => {
    expect(readSrc('src/modules/intel-tracker/IntelTrackerModule.tsx')).toContain('flex h-full min-h-0 flex-col gap-3 p-4');
    expect(readSrc('src/modules/tactical-map/SightseeingTourTab.tsx')).toContain('flex h-full min-h-0 flex-col gap-3 p-4');
    expect(readSrc('src/modules/wormhole-mapper/WormholeMapperModule.tsx')).toContain('flex h-full min-h-0 flex-col gap-3 p-4');
    expect(readSrc('src/modules/market-tracker/PlexAndHaulingTabs.tsx')).toContain('h-full space-y-3 overflow-y-auto p-4');
    expect(readSrc('src/modules/skill-planner/SkillFarmingTab.tsx')).toContain('h-full min-h-0 overflow-y-auto p-4');
    expect(readSrc('src/modules/farming-tracker/FarmingTrackerModule.tsx')).toContain('flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-4');
    expect(readSrc('src/modules/ship-fitter/ShipFitterModule.tsx')).toContain('flex h-full flex-col gap-3 p-4 overflow-hidden');
    expect(readSrc('src/modules/pilot-analytics/AllPilotsOverviewTab.tsx')).not.toContain('flex flex-col gap-3 p-3');
  });

  it('wraps all hub tab bars and persists active tabs in localStorage', () => {
    for (const hub of [
      'src/modules/tactical-map/NavigationHubModule.tsx',
      'src/modules/intel-hub/IntelHubModule.tsx',
      'src/modules/skill-planner/SkillsHubModule.tsx',
      'src/modules/market-tracker/MarketHubModule.tsx',
      'src/modules/killboard/KillboardHubModule.tsx'
    ]) {
      expect(readSrc(hub)).toContain('flex-wrap items-center gap-1.5 border-b');
    }

    expect(readSrc('src/modules/market-tracker/MarketHubModule.tsx')).toContain('eveLens:marketHubTab');
    expect(readSrc('src/modules/skill-planner/SkillsHubModule.tsx')).toContain('eveLens:skillsHubTab');
    expect(readSrc('src/modules/killboard/KillboardHubModule.tsx')).toContain('eveLens:killboardHubTab');
  });

  it('uses distinct hub/scope tab icons and non-duplicate Mining tab label', () => {
    const navHub = readSrc('src/modules/tactical-map/NavigationHubModule.tsx');
    expect(navHub).toContain('UserCheck');
    expect(navHub).toContain('Sparkles');

    const standings = readSrc('src/modules/standings/StandingsModule.tsx');
    expect(standings).toContain("icon: Landmark");
    expect(standings).toContain("icon: Bookmark");

    expect(readSrc('src/modules/mining-tracker/MiningTrackerModule.tsx')).toContain("'Live Session & Rates'");
  });

  it('fixes Ship Fitter 4-tab grid and Cyno 6-field grid overflows', () => {
    expect(readSrc('src/modules/ship-fitter/ShipFitterModule.tsx')).toContain('grid grid-cols-4 border-b');
    expect(readSrc('src/modules/tactical-map/CynoJumpPlannerTab.tsx')).toContain('sm:grid-cols-2 lg:grid-cols-3');
  });
});
