import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { FittingStatsDto } from '../shared/types/modules-data';
import { resolveCorporationNamesBatch } from '../src/core/hooks/usePlayerCorporations';
import { computeRouteSecurityBreakdown } from '../src/modules/route-planner/RoutePlannerModule';
import { computeCloneStatDeltas } from '../src/modules/ship-fitter/ShipFitterModule';
import { filterNonOverlappingLabels } from '../src/modules/tactical-map/TacticalMapEve2D';

function readSrc(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8').replace(/\r\n/g, '\n');
}

function makeStats(overrides: Partial<FittingStatsDto> = {}): FittingStatsDto {
  return {
    shipTypeId: 17715,
    shipName: 'Gila',
    dps: 500,
    weaponDps: 100,
    droneDps: 400,
    volley: 1200,
    ehp: 45000,
    shieldHp: 35000,
    armorHp: 6000,
    hullHp: 4000,
    passiveShieldRep: 80,
    activeShieldRep: 0,
    activeArmorRep: 0,
    activeHullRep: 0,
    resists: {
      shield: [50, 60, 70, 75],
      armor: [50, 45, 25, 10],
      hull: [33, 33, 33, 33]
    },
    cpuUsed: 320,
    cpuMax: 450,
    pgUsed: 600,
    pgMax: 850,
    calibrationUsed: 300,
    calibrationMax: 400,
    droneBandwidthUsed: 25,
    droneBandwidthMax: 50,
    droneBayUsed: 50,
    droneBayMax: 100,
    capCapacity: 1800,
    capDeltaPerSec: 12,
    capStablePct: 100,
    capDepletesSec: null,
    targetingRangeKm: 65,
    scanResolution: 220,
    droneControlRangeKm: 60,
    maxVelocity: 380,
    alignTimeSec: 6.5,
    warpSpeedAu: 3.5,
    volumeM3: 10000,
    estimatedValue: 250_000_000,
    highSlots: 5,
    midSlots: 6,
    lowSlots: 3,
    rigSlots: 3,
    subsystemSlots: 0,
    moduleDetails: [],
    missingSkills: [],
    shipTraits: { skillBonuses: [], roleBonuses: [] },
    ...overrides
  };
}

describe('Companion UI audit fixes (Groups 1-3)', () => {
  it('resolveCorporationNamesBatch falls back to /corporations/{id}/ when batch /universe/names/ fails or omits IDs', async () => {
    const cache = new Map<number, { name: string; ticker?: string }>();
    const calls: string[] = [];

    await resolveCorporationNamesBatch(
      [98576302, 98491871],
      async <T,>(reqPath: string): Promise<T> => {
        calls.push(reqPath);
        if (reqPath === '/universe/names/') {
          throw new Error('404 batch');
        }
        if (reqPath === '/corporations/98576302/') {
          return { name: 'Emerald Glen Corp', ticker: 'EGEC' } as unknown as T;
        }
        if (reqPath === '/corporations/98491871/') {
          return { name: 'Star Forge Alliance', ticker: 'SFA' } as unknown as T;
        }
        return null as unknown as T;
      },
      cache
    );

    expect(calls[0]).toBe('/universe/names/');
    expect(cache.get(98576302)).toEqual({ name: 'Emerald Glen Corp', ticker: 'EGEC' });
    expect(cache.get(98491871)).toEqual({ name: 'Star Forge Alliance', ticker: 'SFA' });
  });

  it('filterNonOverlappingLabels keeps higher-priority and forced labels while dropping overlapping lower-priority labels', () => {
    const visible = filterNonOverlappingLabels(
      [
        { x: 100, y: 100, width: 60, height: 12, priority: 0, tieBreaker: 10 },
        { x: 110, y: 104, width: 55, height: 12, priority: 2, tieBreaker: 500 },
        { x: 112, y: 106, width: 50, height: 12, priority: 3, forceShow: true },
        { x: 250, y: 100, width: 50, height: 12, priority: 0, tieBreaker: 5 }
      ],
      2
    );

    expect(visible.map((v) => v.priority)).toEqual([3, 0]);
    expect(visible[0].forceShow).toBe(true);
    expect(visible[1].x).toBe(250);
  });

  it('computeRouteSecurityBreakdown excludes origin and classifies Highsec, Lowsec, and Nullsec jumps accurately', () => {
    const breakdown = computeRouteSecurityBreakdown([
      { security: 0.94 }, // Origin (Jita) - excluded
      { security: 0.45 }, // 0.45 rounds to 0.5 Highsec in EVE
      { security: 0.44 }, // Lowsec
      { security: 0.1 }, // Lowsec
      { security: 0.0 }, // Nullsec
      { security: -0.65 } // Nullsec
    ]);

    expect(breakdown).toEqual({ highSec: 1, lowSec: 2, nullSec: 2 });
    expect(breakdown.highSec + breakdown.lowSec + breakdown.nullSec).toBe(5);
  });

  it('computeCloneStatDeltas computes positive and negative stat deltas vs No Implants baseline', () => {
    const baseline = makeStats();
    const implanted = makeStats({
      dps: 525,
      ehp: 48500,
      capCapacity: 1890,
      cpuMax: 472.5,
      pgMax: 892.5,
      maxVelocity: 399,
      alignTimeSec: 6.18
    });

    const deltas = computeCloneStatDeltas(implanted, baseline);
    expect(deltas).toEqual([
      { label: 'DPS', formatted: '+25 dps', positive: true },
      { label: 'EHP', formatted: '+3.50k ehp', positive: true },
      { label: 'Cap', formatted: '+90 GJ', positive: true },
      { label: 'CPU', formatted: '+22.5 tf', positive: true },
      { label: 'PG', formatted: '+42.5 MW', positive: true },
      { label: 'Vel', formatted: '+19 m/s', positive: true },
      { label: 'Align', formatted: '-0.32 s', positive: true }
    ]);

    expect(computeCloneStatDeltas(baseline, baseline)).toEqual([]);
  });

  it('SkillFarmingTab normalizes -0 and displays ISK unit on PLEX value', () => {
    const src = readSrc('src/modules/skill-planner/SkillFarmingTab.tsx');
    expect(src).toContain('Object.is(v, -0) || v === 0 ? 0 : v');
    expect(src).toContain('Total: {totalProfit > 0 ? \'+\' : \'\'}');
    expect(src).toContain('{fmtIsk(totalOwnedPlex * effectivePlex)} ISK');
  });

  it('LpConversionModule renders an explicit Min ISK/LP label', () => {
    const src = readSrc('src/modules/lp-conversion/LpConversionModule.tsx');
    expect(src).toContain('<span className="whitespace-nowrap">Min ISK/LP</span>');
    expect(src).toContain('aria-label="Minimum ISK per LP"');
  });

  it('AssetsBrowserModule keeps locationFlag and NPC/PLAYER badge in a nowrap group', () => {
    const src = readSrc('src/modules/assets-browser/AssetsBrowserModule.tsx');
    expect(src).toContain('inline-flex shrink-0 items-center gap-1 whitespace-nowrap align-middle');
  });

  it('ShipFitterModule avoids initial zero-stat flash, adds doctrine Push to EVE, and renders Clone Impact', () => {
    const src = readSrc('src/modules/ship-fitter/ShipFitterModule.tsx');
    expect(src).toContain('const isSimLoading = stats === null;');
    expect(src).toContain("aria-label=\"Push doctrine to EVE\"");
    expect(src).toContain('Clone Impact (vs No Implants)');
  });
});
