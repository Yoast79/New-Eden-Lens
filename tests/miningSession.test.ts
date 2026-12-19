import { describe, expect, it } from 'vitest';
import { normalizeMultiboxPilot } from '@shared/utils/miningSession';

describe('normalizeMultiboxPilot', () => {
  it('normalizes canonical MiningTrackerModule pilot records without alteration', () => {
    const res = normalizeMultiboxPilot(
      {
        characterId: 1001,
        characterName: 'Miner One',
        shipName: 'Hulk',
        boostName: 'Porpoise',
        durationSec: 1800,
        totalVolumeM3: 45000,
        totalUnits: 12000,
        rawIsk: 12_500_000,
        compressedIsk: 14_000_000,
        ores: [{ typeName: 'Veldspar', quantity: 12000, volumeM3: 45000 }]
      },
      3600
    );

    expect(res).toEqual({
      characterId: 1001,
      characterName: 'Miner One',
      shipName: 'Hulk',
      boostName: 'Porpoise',
      durationSec: 1800,
      totalVolumeM3: 45000,
      totalUnits: 12000,
      rawIsk: 12_500_000,
      compressedIsk: 14_000_000,
      ores: [{ typeName: 'Veldspar', quantity: 12000, volumeM3: 45000 }]
    });
  });

  it('normalizes legacy PopoutOverlay records using totalRawIsk, totalCompressedIsk, and session fallback duration without NaN', () => {
    const res = normalizeMultiboxPilot(
      {
        characterId: 2002,
        characterName: 'Alt Miner',
        shipName: 'Mining Ship',
        boostName: 'No Boost',
        totalUnits: 5000,
        totalVolumeM3: 500,
        totalRawIsk: 1_500_000,
        totalCompressedIsk: 1_800_000,
        ores: []
      },
      900
    );

    expect(res.durationSec).toBe(900);
    expect(res.rawIsk).toBe(1_500_000);
    expect(res.compressedIsk).toBe(1_800_000);
    expect(Number.isNaN(res.rawIsk / (res.durationSec / 3600))).toBe(false);
    expect(Number.isNaN(res.compressedIsk / (res.durationSec / 3600))).toBe(false);
  });
});
