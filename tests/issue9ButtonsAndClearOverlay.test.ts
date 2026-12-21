import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = process.cwd();

function readSrc(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function listTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listTsFiles(full));
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Issue #9: buttons, icons, empty-state copy, double clear X, and clipboard IPC', () => {
  it('replaces all raw navigator.clipboard calls in src/ with window.eveLens.clipboard', () => {
    const files = listTsFiles(path.join(ROOT, 'src'));
    const offenders = files
      .filter((f) => fs.readFileSync(f, 'utf8').includes('navigator.clipboard'))
      .map((f) => path.relative(ROOT, f));
    expect(offenders).toEqual([]);
  });

  it('guards GlobalInputClearOverlay against double clear X buttons and defers check until React commits', () => {
    const appSrc = readSrc('src/App.tsx');
    expect(appSrc).toContain('hasBuiltInClearButton');
    expect(appSrc).toContain('data-no-global-clear');
    expect(appSrc).toContain('window.setTimeout');
  });

  it('fixes wrong icons and primary button casing', () => {
    const shipFitter = readSrc('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(shipFitter).toMatch(/<Trash2 className="h-3 w-3" \/>\s*Strip/);

    const whMapper = readSrc('src/modules/wormhole-mapper/WormholeMapperModule.tsx');
    expect(whMapper).toMatch(/<RotateCcw className="h-3 w-3" \/>\s*Reset View/);
    expect(whMapper).not.toContain('LocateFixed');

    const localIntel = readSrc('src/modules/local-intel/LocalIntelModule.tsx');
    expect(localIntel).not.toMatch(/uppercase tracking-wider[^"]*">\s*[^<]*Analyze/);

    const killboard = readSrc('src/modules/killboard/KillboardModule.tsx');
    expect(killboard).not.toMatch(/uppercase tracking-wider[^"]*">\s*<Plus[^/]*\/>\s*Add New/);
  });

  it('aligns empty-state copy to actual button labels', () => {
    expect(readSrc('src/modules/structure-timers/StructureTimersModule.tsx')).toContain('click Sync Structures.');
    expect(readSrc('src/modules/assets-browser/AssetsBrowserModule.tsx')).toContain('Click Sync Assets');
    expect(readSrc('src/modules/mining-tracker/MiningTrackerModule.tsx')).toContain('Click Sync Mining');
    expect(readSrc('src/modules/market-tracker/MarketTrackerModule.tsx')).toContain('Track Investment');
    expect(readSrc('src/modules/intel-hub/HitDetectorTab.tsx')).toContain('Multibox Monitor');
  });

  it('removes competing primary accent styles and duplicate action buttons', () => {
    const standings = readSrc('src/modules/standings/StandingsModule.tsx');
    expect(standings).toMatch(/if \(scopeTab === 'npc'\)\s*\{\s*void loadNpcStandings\(\);/);
    expect(standings).toContain('border-eve-border bg-eve-bg px-2.5 py-1 text-xs font-medium text-eve-text');

    const market = readSrc('src/modules/market-tracker/MarketTrackerModule.tsx');
    expect(market).toContain("'Sync Journal'");
    expect(market).toContain("activeTab !== 'corpWallet'");
    expect(market.match(/>[\s\r\n]*Sync Journal[\s\r\n]*</g)?.length ?? 0).toBe(0);

    const killboard = readSrc('src/modules/killboard/KillboardModule.tsx');
    expect(killboard).not.toContain('+ Add New');

    const analytics = readSrc('src/modules/pilot-analytics/PilotAnalyticsModule.tsx');
    expect(analytics).toContain("activeTab !== 'overview' && (");

    const corpWallet = readSrc('src/modules/market-tracker/CorpWalletTab.tsx');
    expect(corpWallet).toContain('handleRefreshBalances');
    expect(corpWallet).toContain('Corporation Wallet Balances');
  });
});
