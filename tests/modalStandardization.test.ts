import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { dispatchTopModalEscape, registerModalEscape } from '@/core/components/ModalShell';

const ROOT = resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(ROOT, relPath), 'utf8');
}

describe('Modal standardization & destructive delete guards (Issue #11)', () => {
  it('ModalShell provides role=dialog, aria-modal, Escape, backdrop dismissal, Close button, and photon-header', () => {
    const src = readRepoFile('src/core/components/ModalShell.tsx');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain("e.key === 'Escape'");
    expect(src).toContain('bg-black/75');
    expect(src).toContain('aria-label="Close"');
    expect(src).toContain('photon-header');
  });

  it('ModalShell Escape stack dispatches only to the topmost open modal', () => {
    let outerCalls = 0;
    let innerCalls = 0;
    const unregOuter = registerModalEscape(() => {
      outerCalls += 1;
    });
    const unregInner = registerModalEscape(() => {
      innerCalls += 1;
    });

    expect(dispatchTopModalEscape()).toBe(true);
    expect(innerCalls).toBe(1);
    expect(outerCalls).toBe(0);

    unregInner();
    expect(dispatchTopModalEscape()).toBe(true);
    expect(outerCalls).toBe(1);

    unregOuter();
    expect(dispatchTopModalEscape()).toBe(false);
  });

  it('ConfirmModal wraps ModalShell, supports danger/warning/accent variants, defaults z-[110], and places Cancel before confirmLabel', () => {
    const src = readRepoFile('src/core/components/ConfirmModal.tsx');
    expect(src).toContain("from './ModalShell'");
    expect(src).toContain('<ModalShell');
    expect(src).toContain('z-[110]');
    expect(src).toContain("'danger'");
    expect(src).toContain("'warning'");
    expect(src).toContain("'accent'");
    const cancelIdx = src.indexOf('Cancel');
    const confirmIdx = src.indexOf('{confirmLabel}');
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(confirmIdx).toBeGreaterThan(cancelIdx);
  });

  it('AccountManagerModal has Escape handler, dialog ARIA attributes, Close aria-label, and Cancel left of Confirm Delete', () => {
    const src = readRepoFile('src/core/components/AccountManagerModal.tsx');
    expect(src).toContain('Escape');
    expect(src).toContain('role="dialog"');
    expect(src).toContain('aria-modal="true"');
    expect(src).toContain('aria-label="Close"');
    const cancelIdx = src.indexOf('Cancel');
    const confirmIdx = src.indexOf('Confirm Delete');
    expect(cancelIdx).toBeGreaterThan(-1);
    expect(confirmIdx).toBeGreaterThan(cancelIdx);
  });

  it('SettingsModal and App.tsx wire ModalShell, onOpenSdeWizard, themed checkbox, and accessible update prompts', () => {
    const settingsSrc = readRepoFile('src/core/components/SettingsModal.tsx');
    expect(settingsSrc).toContain('ModalShell');
    expect(settingsSrc).toContain('onOpenSdeWizard');
    expect(settingsSrc).toContain('accent-[var(--eve-accent)]');

    const appSrc = readRepoFile('src/App.tsx');
    expect(appSrc).toContain('onOpenSdeWizard');
    expect(appSrc).toContain('<SdeWizardModal');
    expect(appSrc).toContain('<ModalShell');
  });

  it('all core modals import and render ModalShell', () => {
    const coreModals = [
      'src/core/components/ModuleHelpModal.tsx',
      'src/core/components/MotdModal.tsx',
      'src/core/components/DonationModal.tsx',
      'src/core/components/HelpModal.tsx',
      'src/core/components/QuickSetupModal.tsx',
      'src/core/components/SdeWizardModal.tsx',
      'src/core/components/ModuleManagerModal.tsx'
    ];
    for (const file of coreModals) {
      const src = readRepoFile(file);
      expect(src, `${file} should import ModalShell`).toContain('ModalShell');
      expect(src, `${file} should render <ModalShell`).toContain('<ModalShell');
    }
  });

  it('LocalIntelModule uses ModalShell, renders standError inside modal, and uses ConfirmModal for zKill', () => {
    const src = readRepoFile('src/modules/local-intel/LocalIntelModule.tsx');
    expect(src).toContain('<ModalShell');
    expect(src).toContain('standError');
    expect(src).toContain('<ConfirmModal');
  });

  it('StructureTimersModule defines CUSTOM_STRUCTURE_TYPES and CUSTOM_TIMER_TYPES and uses ModalShell for Edit Custom Timer', () => {
    const src = readRepoFile('src/modules/structure-timers/StructureTimersModule.tsx');
    expect(src).toContain('CUSTOM_STRUCTURE_TYPES');
    expect(src).toContain('CUSTOM_TIMER_TYPES');
    expect(src).toContain("'Anchoring'");
    expect(src).toContain("'War'");
    expect(src).toContain('<ModalShell');
  });

  it('all hand-rolled confirm replacements and destructive action modules import and render ConfirmModal', () => {
    const confirmModules = [
      'src/modules/lp-conversion/LpConversionModule.tsx',
      'src/modules/ship-fitter/ShipFitterModule.tsx',
      'src/core/components/PopoutOverlay.tsx',
      'src/modules/standings/StandingsModule.tsx',
      'src/modules/mail/MailModule.tsx',
      'src/modules/calendar/CalendarModule.tsx',
      'src/modules/wormhole-mapper/WormholeMapperModule.tsx',
      'src/modules/route-planner/RoutePlannerModule.tsx',
      'src/modules/killboard/KillboardModule.tsx',
      'src/modules/intel-hub/HitDetectorTab.tsx',
      'src/modules/skill-planner/SkillPlannerModule.tsx',
      'src/modules/skill-planner/SkillFarmingTab.tsx',
      'src/modules/mining-tracker/MiningTrackerModule.tsx',
      'src/modules/market-tracker/MarketTrackerModule.tsx'
    ];
    for (const file of confirmModules) {
      const src = readRepoFile(file);
      expect(src, `${file} should import ConfirmModal`).toContain('ConfirmModal');
      expect(src, `${file} should render <ConfirmModal`).toContain('<ConfirmModal');
    }
  });

  it('live EVE ESI delete buttons in StandingsModule and MailModule do not bypass ConfirmModal', () => {
    const standingsSrc = readRepoFile('src/modules/standings/StandingsModule.tsx');
    expect(standingsSrc).not.toContain('onClick={() => void handleDeleteEntry(entry)}');
    expect(standingsSrc).toContain('setPendingDeleteEntry(entry)');

    const mailSrc = readRepoFile('src/modules/mail/MailModule.tsx');
    expect(mailSrc).not.toContain('onClick={() => void handleDelete(selectedHeader)}');
    expect(mailSrc).not.toContain('onClick={() => handleDeleteSingleComm(selectedComm)}');
    expect(mailSrc).toContain('setPendingDeleteMail(selectedHeader)');
    expect(mailSrc).toContain('setPendingDeleteComm(selectedComm)');
  });
});
