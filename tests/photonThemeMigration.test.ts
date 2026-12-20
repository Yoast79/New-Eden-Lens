import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('EVE Photon theme migration (Issue #7)', () => {
  const LEGACY_MODULES = [
    'src/modules/killboard-lookup/KillboardLookupModule.tsx',
    'src/modules/lp-conversion/LpConversionModule.tsx',
    'src/modules/skill-monitor/SkillMonitorModule.tsx',
    'src/modules/thera-turnur/TheraTurnurModule.tsx',
    'src/modules/tactical-map/StructureBrowserTab.tsx'
  ];

  it('migrates all 5 legacy modules away from slate-* classes, non-full rounded classes, and bare <h1> headers', () => {
    for (const file of LEGACY_MODULES) {
      const src = readRepoFile(file);
      expect(src, `${file} should have no slate- classes`).not.toMatch(/\bslate-\d+/);
      expect(src, `${file} should have no non-full rounded classes`).not.toMatch(
        /\brounded(?!-full\b)(?:-[a-z0-9]+)?\b/
      );
      expect(src, `${file} should have no bare <h1>`).not.toContain('<h1');
      expect(src, `${file} should use photon-panel`).toContain('photon-panel');
      expect(src, `${file} should use eve-accent`).toContain('eve-accent');
    }
  });

  it('removes hardcoded hex panels and non-full rounded classes from ShipFitterModule', () => {
    const src = readRepoFile('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(src).not.toContain('#101926');
    expect(src).not.toContain('#080f18');
    expect(src).not.toContain('#0b131e');
    expect(src).not.toMatch(/\brounded(?!-full\b)(?:-[a-z0-9]+)?\b/);
  });

  it('cleans up TacticalMapModule and TacticalMapEve2D theme leaks', () => {
    const mapSrc = readRepoFile('src/modules/tactical-map/TacticalMapModule.tsx');
    expect(mapSrc).not.toContain('border-slate-700');
    expect(mapSrc).not.toContain('bg-slate-950');
    expect(mapSrc).not.toContain('accent-sky-400');

    const eve2dSrc = readRepoFile('src/modules/tactical-map/TacticalMapEve2D.tsx');
    expect(eve2dSrc).not.toContain('#12091f');
    expect(eve2dSrc).not.toContain('border-slate-800');
  });

  it('unifies WalletTab account group borders and removes stray rounded classes in AssetsBrowser and Killboard', () => {
    const walletSrc = readRepoFile('src/modules/market-tracker/WalletTab.tsx');
    expect(walletSrc).not.toContain('border-white/60');
    expect(walletSrc).toContain('border-2 border-eve-border-strong bg-eve-panel');

    const assetsSrc = readRepoFile('src/modules/assets-browser/AssetsBrowserModule.tsx');
    expect(assetsSrc).not.toContain('className="rounded p-0.5 text-eve-accent');
    expect(assetsSrc).not.toContain('className="ml-1.5 rounded bg-eve-accent-muted/40');

    const killboardSrc = readRepoFile('src/modules/killboard/KillboardModule.tsx');
    expect(killboardSrc).not.toContain('className="rounded p-0.5 text-eve-muted');
  });
});
