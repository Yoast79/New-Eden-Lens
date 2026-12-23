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

import { LocalDatabase } from '../electron/db/connection';

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});
import { CharacterRepository } from '../electron/db/repositories/characterRepo';
import type { EsiClient } from '../electron/services/esi-client';
import {
  loadAllSkillPrerequisites,
  SkillPlannerService
} from '../electron/services/skill-planner-service';
import {
  applyExtractionPlanTemplate,
  buildPrereqMapFromCatalog,
  computeFarmEconomics,
  computePilotSpPerHour,
  computePlanWeightedSpPerHour,
  computeSkillDependencyDepths,
  computeSkillLevelProgress,
  computeSkillPlanRemap,
  DEFAULT_FARM_ECONOMICS,
  evaluatePilotRemapStatus,
  EXTRACTION_PLAN_TEMPLATES_KEY,
  FARM_ECONOMICS_KEY,
  formatExtractionPlanForEve,
  formatSkillLevelRoman,
  getDefaultExtractionPlan,
  setDefaultExtractionPlan,
  skillPointsForLevel,
  sortSkillsByDependency
} from '../shared/utils/skillDependencies';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8').replace(/\r\n/g, '\n');
}

describe('SDE skill dependency sorting', () => {
  it('orders multi-tier ship chain with prerequisites strictly before dependents', () => {
    const prereqMap = new Map<number, Array<{ skillId: number; requiredLevel: number }>>([
      [3327, []], // Spaceship Command
      [3330, [{ skillId: 3327, requiredLevel: 2 }]], // Caldari Frigate
      [33091, [{ skillId: 3330, requiredLevel: 3 }]], // Caldari Destroyer
      [3334, [{ skillId: 33091, requiredLevel: 3 }]], // Caldari Cruiser
      [33095, [{ skillId: 3334, requiredLevel: 3 }]], // Caldari Battlecruiser
      [3338, [{ skillId: 33095, requiredLevel: 3 }]] // Caldari Battleship
    ]);

    const shuffled = [
      { skillId: 3338, skillName: 'Caldari Battleship' },
      { skillId: 3334, skillName: 'Caldari Cruiser' },
      { skillId: 3327, skillName: 'Spaceship Command' },
      { skillId: 33095, skillName: 'Caldari Battlecruiser' },
      { skillId: 3330, skillName: 'Caldari Frigate' },
      { skillId: 33091, skillName: 'Caldari Destroyer' }
    ];

    const sorted = sortSkillsByDependency(shuffled, prereqMap);
    expect(sorted.map((s) => s.skillName)).toEqual([
      'Spaceship Command',
      'Caldari Frigate',
      'Caldari Destroyer',
      'Caldari Cruiser',
      'Caldari Battlecruiser',
      'Caldari Battleship'
    ]);
    expect(sorted.map((s) => s.dependencyDepth)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('groups and orders multi-chain extraction plan skills naturally', () => {
    const prereqMap = new Map<number, Array<{ skillId: number; requiredLevel: number }>>([
      [3363, []], // Corporation Management
      [3368, [{ skillId: 3363, requiredLevel: 1 }]], // Diplomatic Relations
      [3364, [{ skillId: 3363, requiredLevel: 3 }]], // Empire Control
      [3365, [{ skillId: 3364, requiredLevel: 3 }]], // Megacorp Management
      [12241, [{ skillId: 3365, requiredLevel: 5 }]], // Sovereignty
      [11584, []], // Anchoring
      [12240, [{ skillId: 11584, requiredLevel: 3 }]] // Starbase Defense Management
    ]);

    const unsorted = [
      { skillId: 12240, skillName: 'Starbase Defense Management' },
      { skillId: 12241, skillName: 'Sovereignty' },
      { skillId: 3365, skillName: 'Megacorp Management' },
      { skillId: 3368, skillName: 'Diplomatic Relations' },
      { skillId: 11584, skillName: 'Anchoring' },
      { skillId: 3364, skillName: 'Empire Control' },
      { skillId: 3363, skillName: 'Corporation Management' }
    ];

    const sorted = sortSkillsByDependency(unsorted, prereqMap);
    const names = sorted.map((s) => s.skillName);

    expect(names.indexOf('Anchoring')).toBeLessThan(names.indexOf('Starbase Defense Management'));
    expect(names.indexOf('Corporation Management')).toBeLessThan(names.indexOf('Diplomatic Relations'));
    expect(names.indexOf('Corporation Management')).toBeLessThan(names.indexOf('Empire Control'));
    expect(names.indexOf('Empire Control')).toBeLessThan(names.indexOf('Megacorp Management'));
    expect(names.indexOf('Megacorp Management')).toBeLessThan(names.indexOf('Sovereignty'));
  });

  it('orders transitive prerequisites even when intermediate skills are omitted from the subset', () => {
    const prereqMap = new Map<number, Array<{ skillId: number; requiredLevel: number }>>([
      [3363, []], // Corporation Management
      [3364, [{ skillId: 3363, requiredLevel: 3 }]], // Empire Control (omitted)
      [3365, [{ skillId: 3364, requiredLevel: 3 }]], // Megacorp Management (omitted)
      [12241, [{ skillId: 3365, requiredLevel: 5 }]] // Sovereignty
    ]);

    const sorted = sortSkillsByDependency(
      [
        { skillId: 12241, skillName: 'Sovereignty' },
        { skillId: 3363, skillName: 'Corporation Management' }
      ],
      prereqMap
    );

    expect(sorted.map((s) => s.skillName)).toEqual(['Corporation Management', 'Sovereignty']);
  });

  it('handles diamond DAGs and cycles without infinite recursion', () => {
    const prereqMap = new Map<number, Array<{ skillId: number; requiredLevel: number }>>([
      [1, []],
      [2, [{ skillId: 1, requiredLevel: 3 }]],
      [3, [{ skillId: 1, requiredLevel: 3 }]],
      [
        4,
        [
          { skillId: 2, requiredLevel: 4 },
          { skillId: 3, requiredLevel: 4 }
        ]
      ],
      [5, [{ skillId: 6, requiredLevel: 1 }]],
      [6, [{ skillId: 5, requiredLevel: 1 }]]
    ]);

    const depths = computeSkillDependencyDepths(prereqMap);
    expect(depths.get(1)).toBe(0);
    expect(depths.get(4)).toBe(2);

    const sorted = sortSkillsByDependency(
      [
        { skillId: 4, skillName: 'Zeta Advanced' },
        { skillId: 3, skillName: 'Beta Branch' },
        { skillId: 2, skillName: 'Alpha Branch' },
        { skillId: 1, skillName: 'Root Skill' },
        { skillId: 5, skillName: 'Cycle A' },
        { skillId: 6, skillName: 'Cycle B' }
      ],
      prereqMap
    );

    const idx = (id: number) => sorted.findIndex((s) => s.skillId === id);
    expect(idx(1)).toBeLessThan(idx(2));
    expect(idx(1)).toBeLessThan(idx(3));
    expect(idx(2)).toBeLessThan(idx(4));
    expect(idx(3)).toBeLessThan(idx(4));
    expect(sorted).toHaveLength(6);
  });

  it('SkillPlannerService loads SDE prerequisites and sorts resolveSkillRequirements & getSkillMonitor', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-skill-deps-'));
    tempDirs.push(dir);
    const db = new LocalDatabase(dir);
    await db.init();
    try {
      db.run(
        'INSERT INTO sde_inv_groups (group_id, category_id, group_name, published) VALUES (255, 16, ?, 1)',
        ['Gunnery']
      );
      db.run(
        'INSERT INTO sde_inv_groups (group_id, category_id, group_name, published) VALUES (6, 6, ?, 1)',
        ['Frigate']
      );

      // Skills: Spaceship Command (3327) <- Caldari Frigate (3330) <- Tactical Frigate (99901)
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)',
        [3327, 255, 'Spaceship Command']
      );
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)',
        [3330, 255, 'Caldari Frigate']
      );
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)',
        [99901, 255, 'Aegis Frigate']
      );
      // Ship target requiring Aegis Frigate I
      db.run(
        'INSERT INTO sde_inv_types (type_id, group_id, type_name, published) VALUES (?, ?, ?, 1)',
        [587, 6, 'Merlin']
      );

      // Rank + prerequisites + training attributes (180 primary, 181 secondary)
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3327, 275, 1]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3327, 180, 167]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3327, 181, 168]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3330, 275, 2]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3330, 182, 3327]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [3330, 277, 2]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [99901, 275, 4]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [99901, 182, 3330]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [99901, 277, 3]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [587, 182, 99901]);
      db.run('INSERT INTO sde_type_dogma_attributes (type_id, attribute_id, value) VALUES (?, ?, ?)', [587, 277, 1]);

      const { prereqMap } = loadAllSkillPrerequisites(db);
      expect(prereqMap.get(3330)).toEqual([
        { skillId: 3327, skillName: 'Spaceship Command', requiredLevel: 2 }
      ]);

      const charRepo = new CharacterRepository(db);
      const mockEsi = {
        request: async <T,>(reqPath: string): Promise<T> => {
          if (reqPath.includes('/attributes')) {
            return {
              charisma: 20,
              intelligence: 20,
              memory: 20,
              perception: 20,
              willpower: 20
            } as unknown as T;
          }
          if (reqPath.includes('/implants')) return [] as unknown as T;
          if (reqPath.includes('/skillqueue')) return [] as unknown as T;
          if (reqPath.includes('/skills')) {
            return { skills: [], total_sp: 0, unallocated_sp: 0 } as unknown as T;
          }
          return [] as unknown as T;
        }
      } as unknown as EsiClient;

      const svc = new SkillPlannerService(db, charRepo, mockEsi);
      const plan = svc.resolveSkillRequirements([{ typeId: 587 }], null);
      expect(plan.map((n) => n.skillName)).toEqual([
        'Spaceship Command',
        'Caldari Frigate',
        'Aegis Frigate'
      ]);
      expect(plan[2].prerequisites).toEqual([
        { skillId: 3330, skillName: 'Caldari Frigate', requiredLevel: 3 }
      ]);

      db.run(
        'INSERT INTO characters (character_id, character_name, refresh_token_enc, token_expires_at, scopes, is_default, added_at) VALUES (?, ?, ?, ?, ?, 1, ?)',
        [1001, 'Test Pilot', 'enc', 9999999999, '[]', 1000]
      );
      const monitor = await svc.getSkillMonitor(1001);
      const rebuiltMap = buildPrereqMapFromCatalog(monitor.skills);
      expect(rebuiltMap.get(99901)).toEqual([{ skillId: 3330, requiredLevel: 3 }]);
      const spaceshipCmd = monitor.skills.find((s) => s.skillId === 3327);
      expect(spaceshipCmd?.primaryAttributeId).toBe(167);
      expect(spaceshipCmd?.secondaryAttributeId).toBe(168);
      expect(formatSkillLevelRoman(4)).toBe('IV');
    } finally {
      db.close();
    }
  });

  it('wires dependency sorting into SkillPlannerModule, SkillFarmingTab, fitting-service, and ShipFitterModule', () => {
    const plannerSrc = readSrc('src/modules/skill-planner/SkillPlannerModule.tsx');
    expect(plannerSrc).toContain("'trainingOrder'");
    expect(plannerSrc).toContain('Requires:');

    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).toContain('sortSkillsByDependency');
    expect(farmingSrc).toContain('buildPrereqMapFromCatalog');

    const fittingSvcSrc = readSrc('electron/services/fitting-service.ts');
    expect(fittingSvcSrc).toContain('loadAllSkillPrerequisites');
    expect(fittingSvcSrc).toContain('sortSkillsByDependency');

    const fitterUiSrc = readSrc('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(fitterUiSrc).toContain('formatSkillLevelRoman');
    expect(fitterUiSrc).toContain('sk.prerequisites');
  });

  it('computeSkillLevelProgress computes 0-5 level completion and SkillFarmingTab renders 0..5 hashmarks', () => {
    expect(computeSkillLevelProgress(0, 0, 1)).toEqual({
      level: 0,
      fillPct: 0,
      spMax: 256000,
      partialPctInNextLevel: 0
    });
    expect(computeSkillLevelProgress(5, 256000, 1).fillPct).toBe(100);
    expect(computeSkillLevelProgress(5, 1280000, 5).fillPct).toBe(100);
    expect(computeSkillLevelProgress(5, 1792000, 7).fillPct).toBe(100);

    const lvl3 = skillPointsForLevel(2, 3);
    const lvl4 = skillPointsForLevel(2, 4);
    expect(computeSkillLevelProgress(3, lvl3, 2).fillPct).toBe(60);
    expect(computeSkillLevelProgress(3, Math.round((lvl3 + lvl4) / 2), 2).fillPct).toBeCloseTo(70, 1);

    const pipsSrc = readSrc('src/core/components/EveSkillPips.tsx');
    expect(pipsSrc).toContain('computeSkillLevelProgress');
    expect(pipsSrc).toContain('partialPctInNextLevel');

    const monitorSrc = readSrc('src/modules/skill-monitor/SkillMonitorModule.tsx');
    expect(monitorSrc).toContain('EveSkillPips');

    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).toContain('EveSkillPips');
    expect(farmingSrc).toContain('computeSkillLevelProgress');
    expect(farmingSrc).toContain('h-full min-h-0 overflow-y-auto p-4');
    expect(farmingSrc).toContain('grid-cols-1 items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3');
    expect(farmingSrc).toContain('h-[480px]');
    expect(farmingSrc).toContain('All &gt; 5.5M');
    expect(farmingSrc).toContain('Custom Plan');
    expect(farmingSrc).toContain('Top Extractable Skills');
    expect(farmingSrc).not.toContain('Keep (M):');
    expect(farmingSrc).not.toContain('Show 5.5M SP Plan');
    expect(farmingSrc).toContain('min-h-0 flex-1 space-y-1 overflow-y-auto');
    expect(farmingSrc).toContain('Saved Plans');
    expect(farmingSrc).toContain('Apply Plan...');
    expect(farmingSrc).toContain('Save as Reusable Plan');
    expect(farmingSrc).toContain('computeFarmEconomics');
    expect(farmingSrc).toContain('computePilotSpPerHour');
    expect(farmingSrc).toContain('FARM_ECONOMICS_KEY');
    expect(farmingSrc).toContain('Omega (Slot 1):');
    expect(farmingSrc).not.toContain('s.skillpointsInSkill % 500_000');
  });

  it('computePilotSpPerHour and computeFarmEconomics compute accurate slot costs and net profit', () => {
    expect(computePilotSpPerHour(null)).toBe(2700);
    expect(computePilotSpPerHour({ per: 32, wil: 26, int: 17, mem: 17, cha: 17 }, 'Perception', 'Willpower')).toBe(2700);
    expect(computePilotSpPerHour({ per: 17, wil: 17, int: 17, mem: 32, cha: 26 }, 'Charisma', 'Willpower')).toBe(2070);
    expect(computePilotSpPerHour({ per: 17, wil: 17, int: 17, mem: 32, cha: 26 })).toBe(2700);

    const quotes = {
      plexSell: 5_000_000,
      extractorSell: 450_000_000,
      extractorBuy: 430_000_000,
      injectorSell: 950_000_000,
      injectorBuy: 900_000_000,
      mptcSell: 2_500_000_000
    };

    const res12m = computeFarmEconomics(DEFAULT_FARM_ECONOMICS, quotes, 5_000_000, 2700);
    expect(res12m.omegaPlexPerMonth).toBe(300);
    expect(res12m.monthlySlotCostIsk).toBe(1_500_000_000);
    expect(res12m.monthlyInjectors).toBeCloseTo(3.888, 3);
    expect(res12m.netMonthlyProfitIsk).toBeGreaterThan(0);

    const resCash = computeFarmEconomics(
      { ...DEFAULT_FARM_ECONOMICS, omegaMode: 'cash_zero', extractorSource: 'nes_sale_112' },
      quotes,
      5_000_000,
      2700
    );
    expect(resCash.monthlySlotCostIsk).toBe(0);
    expect(resCash.extractorCostIsk).toBe(560_000_000);
    expect(resCash.maxPlexBreakEven).toBeNull();
    expect(FARM_ECONOMICS_KEY).toBe('eveLens:spFarmEconomics:v1');
  });

  it('applyExtractionPlanTemplate copies skillIds independently and formatExtractionPlanForEve orders by SDE dependencies', () => {
    const template = {
      id: 'plan-1',
      name: 'Corp Farm',
      skillIds: [12241, 3363, 3364, 3363]
    };
    const applied = applyExtractionPlanTemplate(
      { keepSpM: 5.5, extractAll: true, selectedSkillIds: [] as number[] },
      template
    );
    expect(applied.extractAll).toBe(false);
    expect(applied.selectedSkillIds).toEqual([12241, 3363, 3364]);

    applied.selectedSkillIds.push(99999);
    expect(template.skillIds).toEqual([12241, 3363, 3364, 3363]);
    expect(EXTRACTION_PLAN_TEMPLATES_KEY).toBe('eveLens:spExtractionPlanTemplates:v1');

    const prereqMap = new Map<number, Array<{ skillId: number; requiredLevel: number }>>([
      [3363, []],
      [3364, [{ skillId: 3363, requiredLevel: 3 }]],
      [12241, [{ skillId: 3364, requiredLevel: 5 }]]
    ]);
    const text = formatExtractionPlanForEve(
      [
        { skillId: 12241, skillName: 'Sovereignty', trainedLevel: 0 },
        { skillId: 3364, skillName: 'Empire Control', trainedLevel: 4 },
        { skillId: 3363, skillName: 'Corporation Management', trainedLevel: 5 }
      ],
      prereqMap,
      true
    );
    const lines = text.split('\n');
    expect(lines[0]).toBe('Empire Control V');
    expect(lines[1]).toBe('Sovereignty I');
    expect(lines[lines.length - 1]).toBe('Sovereignty V');
  });

  it('computes per-skill SDE remap, harmonic SP/hr, and pilot remap status without group guessing', () => {
    // Corporation Management skills use Memory (166) / Charisma (164) in EVE SDE
    const corpSkills = [
      { rank: 3, primaryAttributeId: 166, secondaryAttributeId: 164 }, // Anchoring
      { rank: 7, primaryAttributeId: 166, secondaryAttributeId: 164 }, // Starbase Defense Management
      { rank: 5, primaryAttributeId: 166, secondaryAttributeId: 164 } // Empire Control
    ];
    const corpRemap = computeSkillPlanRemap(corpSkills);
    expect(corpRemap).toEqual({
      primary: 'Memory',
      secondary: 'Charisma',
      label: 'Memory / Charisma',
      isMixed: false
    });

    // Jazura attributes: P17 W17 I17 M32 C26 -> 60 * (32 + 26/2) = 2700 SP/hr
    const jazuraAttrs = { per: 17, wil: 17, int: 17, mem: 32, cha: 26 };
    expect(computePlanWeightedSpPerHour(jazuraAttrs, corpSkills)).toBe(2700);
    const jazuraStatus = evaluatePilotRemapStatus(jazuraAttrs, corpRemap);
    expect(jazuraStatus?.needsRemap).toBe(false);

    // Mismatched attributes (P32 W26 I17 M17 C17) on Memory / Charisma plan
    const percAttrs = { per: 32, wil: 26, int: 17, mem: 17, cha: 17 };
    expect(computePlanWeightedSpPerHour(percAttrs, corpSkills)).toBe(1530);
    const mismatchStatus = evaluatePilotRemapStatus(percAttrs, corpRemap);
    expect(mismatchStatus?.needsRemap).toBe(true);

    // Mixed-attribute skills within a plan use rank-weighted harmonic mean
    const mixed = [
      { rank: 1, primaryAttributeId: 166, secondaryAttributeId: 164 }, // 2700 SP/h
      { rank: 1, primaryAttributeId: 167, secondaryAttributeId: 168 } // 1530 SP/h
    ];
    const mixedRemap = computeSkillPlanRemap(mixed);
    expect(mixedRemap?.isMixed).toBe(true);
    expect(computePlanWeightedSpPerHour(jazuraAttrs, mixed)).toBe(1953);
  });

  it('manages default extraction plan selection and wires Add All >5.5M in SkillFarmingTab', () => {
    const plans = [
      { id: 'p1', name: 'SFP1', skillIds: [3363, 3364] },
      { id: 'p2', name: 'SFP2', skillIds: [3327] }
    ];
    expect(getDefaultExtractionPlan(plans)).toBeNull();
    const withDefault = setDefaultExtractionPlan(plans, 'p1');
    expect(getDefaultExtractionPlan(withDefault)?.name).toBe('SFP1');
    expect(withDefault[1].isDefault).toBe(false);

    const cleared = setDefaultExtractionPlan(withDefault, null);
    expect(getDefaultExtractionPlan(cleared)).toBeNull();

    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).not.toContain('getGroupAttributes');
    expect(farmingSrc).not.toContain('Remap Cha');
    expect(farmingSrc).toContain('computeSkillPlanRemap');
    expect(farmingSrc).toContain('computePlanWeightedSpPerHour');
    expect(farmingSrc).toContain('Add All >5.5M');
    expect(farmingSrc).toContain('setDefaultExtractionPlan');
  });

  it('computes 1 Omega (Slot 1) + MPTC (Slots 2-3) economics and applies Weekly NES SP only to Omega slot', () => {
    const quotes = {
      plexSell: 5_000_000,
      extractorSell: 400_000_000,
      extractorBuy: 380_000_000,
      injectorSell: 900_000_000,
      injectorBuy: 850_000_000,
      mptcSell: 2_600_000_000,
      mptcBuy: 2_500_000_000
    };
    const cfg = {
      ...DEFAULT_FARM_ECONOMICS,
      omegaMode: 'plex_12m' as const,
      mptcSource: 'nes_350' as const,
      includeWeeklyNesSp: true,
      salesTaxPct: 0,
      brokerFeePct: 0
    };

    const omegaRes = computeFarmEconomics(cfg, quotes, 5_000_000, 2700, 'omega');
    expect(omegaRes.monthlySlotCostIsk).toBe(300 * 5_000_000);
    expect(omegaRes.monthlySp).toBeGreaterThan(2700 * 24 * 30);

    const mptcNes = computeFarmEconomics(cfg, quotes, 5_000_000, 2700, 'mptc');
    expect(mptcNes.monthlySlotCostIsk).toBe(350 * 5_000_000);
    expect(mptcNes.monthlySp).toBe(2700 * 24 * 30);

    const mptcJita = computeFarmEconomics({ ...cfg, mptcSource: 'jita_sell' }, quotes, 5_000_000, 2700, 'mptc');
    expect(mptcJita.monthlySlotCostIsk).toBe(2_600_000_000);

    const mptcFree = computeFarmEconomics({ ...cfg, mptcSource: 'bundle_zero' }, quotes, 5_000_000, 2700, 'mptc');
    expect(mptcFree.monthlySlotCostIsk).toBe(0);

    const farmingSrc = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(farmingSrc).toContain("const slotKind: FarmSlotKind = idx === 0 ? 'omega' : 'mptc'");
    expect(farmingSrc).toContain('MPTC (Slots 2-3):');
  });
});
