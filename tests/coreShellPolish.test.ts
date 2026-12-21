import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { FACTION_THEMES } from '@shared/constants/eve';
import { MODULE_REGISTRY } from '../src/modules/registry';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

describe('Core shell polish and dead UI cleanup (Issue #12)', () => {
  it('syncs FACTION_THEMES secondarySwatch with --eve-panel in photon.css', () => {
    const css = readRepoFile('src/styles/photon.css');
    for (const theme of FACTION_THEMES) {
      const re = new RegExp(`\\[data-theme='${theme.id}'\\][\\s\\S]*?--eve-panel:\\s*(#[0-9a-fA-F]{6})`);
      const match = re.exec(css);
      expect(match, `Missing --eve-panel for theme ${theme.id}`).not.toBeNull();
      expect(theme.secondarySwatch.toLowerCase()).toBe(match![1].toLowerCase());
    }
  });

  it('gives MODULE_REGISTRY unique sequential defaultOrder values 1..N', () => {
    const orders = MODULE_REGISTRY.map((m) => m.defaultOrder);
    expect(orders).toEqual(MODULE_REGISTRY.map((_, i) => i + 1));
    expect(new Set(orders).size).toBe(MODULE_REGISTRY.length);
  });

  it('removes orphaned dead UI files while preserving active SdeWizardModal', () => {
    const deletedPaths = [
      'src/core/components/ThemeSwitcherPopover.tsx',
      'src/modules/shared/PlaceholderModule.tsx',
      'src/modules/shared/WorkInProgressModule.tsx',
      'src/modules/wip-modules.ts'
    ];
    for (const rel of deletedPaths) {
      expect(fs.existsSync(path.resolve(process.cwd(), rel)), `${rel} should be deleted`).toBe(false);
    }
    expect(fs.existsSync(path.resolve(process.cwd(), 'src/core/components/SdeWizardModal.tsx'))).toBe(true);
  });

  it('keeps TopBar free of duplicate formatDtCountdown, Eve Time typo, and hardcoded badge colors', () => {
    const src = readRepoFile('src/core/components/TopBar.tsx');
    expect(src.match(/const formatDtCountdown/g)?.length ?? 0).toBe(1);
    expect(src).toContain('EVE Time');
    expect(src).not.toContain('Eve Time');
    expect(src).not.toMatch(/\b(?:amber|emerald|rose)-\d{3}\b/);
  });

  it('uses num-mono and removes dead Miner ternary branches in MultiboxGridBar', () => {
    const src = readRepoFile('src/core/components/MultiboxGridBar.tsx');
    expect(src).not.toContain('font-mono');
    expect(src.match(/modeLabel === 'Miner' \?/g)?.length ?? 0).toBe(1);
  });

  it('wraps Recharts charts in SafeResponsiveContainer across WalletTab, PilotAnalyticsModule, and MarketTrackerModule', () => {
    for (const rel of [
      'src/modules/market-tracker/WalletTab.tsx',
      'src/modules/pilot-analytics/PilotAnalyticsModule.tsx',
      'src/modules/market-tracker/MarketTrackerModule.tsx'
    ]) {
      const src = readRepoFile(rel);
      expect(src).toContain('SafeResponsiveContainer');
      expect(src).not.toContain('<ResponsiveContainer');
    }
  });
});
