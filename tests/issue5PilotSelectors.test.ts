import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('Character-scoped pilot selectors & AccountManagerModal selection (Issue #5)', () => {
  const PILOT_MODULES = [
    'src/modules/mining-tracker/MiningTrackerModule.tsx',
    'src/modules/ship-fitter/ShipFitterModule.tsx',
    'src/modules/fleet-planner/FleetPlannerModule.tsx',
    'src/modules/local-intel/LocalIntelModule.tsx',
    'src/modules/intel-tracker/IntelTrackerModule.tsx',
    'src/modules/killboard-lookup/KillboardLookupModule.tsx'
  ];

  it('all 6 character-scoped modules import and render PilotSelector using effectiveCharId', () => {
    for (const file of PILOT_MODULES) {
      const src = readRepoFile(file);
      expect(src, `${file} should import PilotSelector`).toContain('PilotSelector');
      expect(src, `${file} should render <PilotSelector`).toContain('<PilotSelector');
      expect(src, `${file} should compute effectiveCharId`).toContain('effectiveCharId');
    }
  });

  it('none of the 6 character-scoped modules pass raw activeCharacterId to ESI/IPC actions', () => {
    expect(readRepoFile('src/modules/mining-tracker/MiningTrackerModule.tsx')).not.toContain(
      'syncLedger(activeCharacterId'
    );
    expect(readRepoFile('src/modules/mining-tracker/MiningTrackerModule.tsx')).not.toContain(
      'getFleetLocations(activeCharacterId)'
    );

    const shipFitter = readRepoFile('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(shipFitter).not.toContain('fitting.list(activeCharacterId)');
    expect(shipFitter).not.toContain('syncFromEsi(activeCharacterId)');
    expect(shipFitter).not.toContain('pushToEsi(activeCharacterId');
    expect(shipFitter).toContain('Skills: ${selectedPilotName}');

    const fleetPlanner = readRepoFile('src/modules/fleet-planner/FleetPlannerModule.tsx');
    expect(fleetPlanner).not.toContain('getFleetLocations(activeCharacterId)');
    expect(fleetPlanner).not.toContain('fitting.list(activeCharacterId)');

    const localIntel = readRepoFile('src/modules/local-intel/LocalIntelModule.tsx');
    expect(localIntel).not.toContain('characterId: activeCharacterId');
    expect(localIntel).toContain('selectedPilotName');

    const intelTracker = readRepoFile('src/modules/intel-tracker/IntelTrackerModule.tsx');
    expect(intelTracker).not.toContain('charIds.add(activeCharacterId)');

    const kbLookup = readRepoFile('src/modules/killboard-lookup/KillboardLookupModule.tsx');
    expect(kbLookup).not.toContain('Load Active Pilot');
    expect(kbLookup).toContain('selectedPilotName');
  });

  it('PilotSelector sorts characters A-Z by characterName and supports allLabel', () => {
    const selector = readRepoFile('src/core/components/PilotSelector.tsx');
    expect(selector).toContain('sortedCharacters');
    expect(selector).toContain('localeCompare');
    expect(selector).toContain('allLabel');
  });

  it('MarketTrackerModule scopes investments to selectedCharId and uses PilotSelector on Market & Investments', () => {
    const market = readRepoFile('src/modules/market-tracker/MarketTrackerModule.tsx');
    expect(market).toContain('listInvestments(selectedCharId)');
    expect(market).toContain("activeTab !== 'corpWallet'");
    expect(market).toContain('<PilotSelector');
    expect(market).not.toContain("activeTab !== 'market' && (\n          <div className=\"flex items-center gap-2\">");
  });

  it('AccountManagerModal wires Set Active Pilot and Active badge, with no dead onSetDefault prop', () => {
    const modal = readRepoFile('src/core/components/AccountManagerModal.tsx');
    expect(modal).not.toContain('onSetDefault');
    expect(modal).toContain('Set Active Pilot');
    expect(modal).toContain('isActive && !char.isMain');
  });
});
