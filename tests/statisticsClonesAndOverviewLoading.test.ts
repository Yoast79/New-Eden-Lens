import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SkillPlannerService } from '../electron/services/skill-planner-service';
import type { LocalDatabase } from '../electron/db/connection';
import type { CharacterRepository } from '../electron/db/repositories/characterRepo';
import type { EsiClient } from '../electron/services/esi-client';

const ROOT = process.cwd();

describe('Statistics > Character > Clones & All Pilots Overview loading bar', () => {
  it('SkillPlannerService.resolveImplantDetails resolves names, slots, bonuses, and sorts by slot', () => {
    const mockDb = {
      get: (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM sde_inv_types')) {
          const id = Number(params?.[0]);
          if (id === 10221) return { type_name: 'Ocular Filter - Improved' };
          if (id === 10208) return { type_name: 'Memory Augmentation - Standard' };
          return null;
        }
        return null;
      },
      all: (sql: string, params?: unknown[]) => {
        if (sql.includes('FROM sde_type_dogma')) {
          const id = Number(params?.[0]);
          if (id === 10221) {
            return [
              { attribute_id: 331, value: 4 },
              { attribute_id: 178, value: 5 }
            ];
          }
          if (id === 10208) {
            return [
              { attribute_id: 331, value: 2 },
              { attribute_id: 177, value: 4 }
            ];
          }
        }
        return [];
      }
    } as unknown as LocalDatabase;

    const svc = new SkillPlannerService(
      mockDb,
      {} as CharacterRepository,
      {} as EsiClient
    );

    const details = svc.resolveImplantDetails([10221, 999999, 10208]);
    expect(details).toHaveLength(3);
    expect(details[0]).toMatchObject({
      typeId: 10208,
      name: 'Memory Augmentation - Standard',
      slot: 2,
      bonuses: { memory: 4 }
    });
    expect(details[1]).toMatchObject({
      typeId: 10221,
      name: 'Ocular Filter - Improved',
      slot: 4,
      bonuses: { perception: 5 }
    });
    expect(details[2]).toMatchObject({
      typeId: 999999,
      name: 'Implant #999999',
      slot: null
    });
  });

  it('PilotAnalyticsModule renders clickable Jump Clones with aria-expanded and implant details', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/modules/pilot-analytics/PilotAnalyticsModule.tsx'),
      'utf8'
    );
    expect(src).toContain('expandedCloneIds');
    expect(src).toContain('aria-expanded={isExpanded}');
    expect(src).toContain('jc.implantDetails');
    expect(src).toContain('No implants installed in this clone.');
  });

  it('AllPilotsOverviewTab renders LoadingOverlay on initial load and inline progress bar on refresh', () => {
    const src = fs.readFileSync(
      path.join(ROOT, 'src/modules/pilot-analytics/AllPilotsOverviewTab.tsx'),
      'utf8'
    );
    expect(src).toContain("import { LoadingOverlay } from '@/core/components/LoadingOverlay';");
    expect(src).toContain('setLoadProgress');
    expect(src).toContain('setLoadLabel');
    expect(src).toContain('variant="panel"');
    expect(src).toContain('progressPct={loadProgress}');
  });
});
