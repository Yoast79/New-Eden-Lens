export interface MultiboxPilotOreInput {
  typeName: string;
  quantity: number;
  volumeM3: number;
}

export interface MultiboxPilotInput {
  characterId: number;
  characterName: string;
  shipName?: string;
  boostName?: string;
  durationSec?: number;
  totalVolumeM3?: number;
  totalUnits?: number;
  rawIsk?: number;
  compressedIsk?: number;
  totalRawIsk?: number;
  totalCompressedIsk?: number;
  ores?: MultiboxPilotOreInput[];
}

export interface NormalizedMultiboxPilot {
  characterId: number;
  characterName: string;
  shipName: string;
  boostName: string;
  durationSec: number;
  totalVolumeM3: number;
  totalUnits: number;
  rawIsk: number;
  compressedIsk: number;
  ores: MultiboxPilotOreInput[];
}

/**
 * Normalizes multibox mining pilot summaries across both canonical MiningTrackerModule
 * records and legacy PopoutOverlay records (`totalRawIsk`/`totalCompressedIsk`/missing `durationSec`).
 */
export function normalizeMultiboxPilot(
  raw: MultiboxPilotInput,
  fallbackDurationSec = 1
): NormalizedMultiboxPilot {
  const safeDuration =
    typeof raw.durationSec === 'number' && Number.isFinite(raw.durationSec) && raw.durationSec > 0
      ? Math.round(raw.durationSec)
      : Math.max(1, Math.round(Number(fallbackDurationSec) || 1));

  const rawIsk = Number.isFinite(raw.rawIsk)
    ? Number(raw.rawIsk)
    : Number.isFinite(raw.totalRawIsk)
      ? Number(raw.totalRawIsk)
      : 0;

  const compressedIsk = Number.isFinite(raw.compressedIsk)
    ? Number(raw.compressedIsk)
    : Number.isFinite(raw.totalCompressedIsk)
      ? Number(raw.totalCompressedIsk)
      : 0;

  return {
    characterId: raw.characterId,
    characterName: raw.characterName,
    shipName: raw.shipName || 'Mining Ship',
    boostName: raw.boostName || '-',
    durationSec: safeDuration,
    totalVolumeM3: Number(raw.totalVolumeM3) || 0,
    totalUnits: Number(raw.totalUnits) || 0,
    rawIsk,
    compressedIsk,
    ores: Array.isArray(raw.ores) ? raw.ores : []
  };
}
