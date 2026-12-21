import { describe, expect, it } from 'vitest';
import { computeSystemJumps, sortStationsByJumps } from '@/modules/tactical-map/mapJumpUtils';
import { filterIndustryJobs } from '@/modules/industry-calculator/IndustryCalculatorModule';
import { resolvePollingCharacterIds } from '@/modules/farming-tracker/FarmingTrackerModule';

describe('Issue #3 UI bugfixes', () => {
  describe('mapJumpUtils (LP store station distance sort)', () => {
    it('computes shortest BFS jump counts and sorts stations ascending with unreachable last', () => {
      const edges: Array<[number, number]> = [
        [1, 2],
        [2, 3],
        [3, 4],
        [1, 4] // shortcut: 1 -> 4 is 1 jump
      ];
      const jumps = computeSystemJumps(1, edges);
      expect(jumps.get(1)).toBe(0);
      expect(jumps.get(2)).toBe(1);
      expect(jumps.get(4)).toBe(1);
      expect(jumps.get(3)).toBe(2);
      expect(jumps.has(99)).toBe(false);

      const stations = [
        { stationId: 10, solarSystemId: 99, stationName: 'Unreachable Station' },
        { stationId: 11, solarSystemId: 3, stationName: 'Two Jumps' },
        { stationId: 12, solarSystemId: 4, stationName: 'Beta One Jump' },
        { stationId: 13, solarSystemId: 2, stationName: 'Alpha One Jump' }
      ];

      const unsorted = sortStationsByJumps(stations, jumps, false);
      expect(unsorted.map((s) => s.jumps)).toEqual([null, 2, 1, 1]);

      const sorted = sortStationsByJumps(stations, jumps, true);
      expect(sorted.map((s) => s.stationName)).toEqual([
        'Alpha One Jump',
        'Beta One Jump',
        'Two Jumps',
        'Unreachable Station'
      ]);
      expect(sorted.map((s) => s.jumps)).toEqual([1, 1, 2, null]);
    });
  });

  describe('filterIndustryJobs', () => {
    const now = Date.parse('2026-12-20T12:00:00Z');
    const jobs = [
      { id: 1, status: 'active', endDate: Date.parse('2026-12-20T14:00:00Z') },
      { id: 2, status: 'active', endDate: Date.parse('2026-12-20T11:00:00Z') },
      { id: 3, status: 'ready', endDate: Date.parse('2026-12-20T10:00:00Z') },
      { id: 4, status: 'delivered', endDate: Date.parse('2026-12-19T12:00:00Z') },
      { id: 5, status: 'cancelled', endDate: Date.parse('2026-12-19T12:00:00Z') }
    ];

    it('filters active, ready (including elapsed active), delivered, cancelled, and all', () => {
      expect(filterIndustryJobs(jobs, 'all', now).map((j) => j.id)).toEqual([1, 2, 3, 4, 5]);
      expect(filterIndustryJobs(jobs, 'active', now).map((j) => j.id)).toEqual([1]);
      expect(filterIndustryJobs(jobs, 'ready', now).map((j) => j.id)).toEqual([2, 3]);
      expect(filterIndustryJobs(jobs, 'delivered', now).map((j) => j.id)).toEqual([4]);
      expect(filterIndustryJobs(jobs, 'cancelled', now).map((j) => j.id)).toEqual([5]);
    });
  });

  describe('resolvePollingCharacterIds', () => {
    it('scopes solo polling to soloCharacterId while multibox polls all characters', () => {
      expect(resolvePollingCharacterIds('solo', 2002, [1001, 2002, 3003])).toEqual([2002]);
      expect(resolvePollingCharacterIds('solo', null, [1001, 2002, 3003])).toEqual([1001, 2002, 3003]);
      expect(resolvePollingCharacterIds('multibox', 2002, [1001, 2002, 3003])).toEqual([1001, 2002, 3003]);
    });
  });
});
