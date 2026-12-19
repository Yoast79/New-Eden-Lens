import fs from 'fs';
import os from 'os';
import path from 'path';
import { BrowserWindow } from 'electron';
import type { MiningLedgerEntryDto, MiningLedgerSummaryDto } from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { EsiClient } from './esi-client';
import type { MarketService } from './market-service';
import {
  isReadableDirectory,
  listRegularTxtFiles,
  listRegularTxtFilesAsync,
  readRegularFileCapped
} from '../utils/safeLogFs';
import oreReprocessingJson from '../data/ore-reprocessing.json';

interface OreReprocessingSpec {
  typeId: number;
  typeName: string;
  volume: number;
  portionSize: number;
  isCompressed: boolean;
  compressedTypeId: number | null;
  compressedTypeName: string | null;
  materials: Array<{ materialTypeId: number; materialName: string; quantity: number }>;
}

const ORE_SPECS = oreReprocessingJson as OreReprocessingSpec[];
const ORE_BY_TYPE_ID = new Map<number, OreReprocessingSpec>(ORE_SPECS.map((o) => [o.typeId, o]));

interface EsiMiningRow {
  date: string;
  solar_system_id: number;
  type_id: number;
  quantity: number;
}

export interface LiveMiningOreRow {
  typeId: number | null;
  typeName: string;
  quantity: number;
  volumeM3: number;
  rawValueIsk: number;
  compressedValueIsk: number;
  lastUpdatedAt: number;
}

export interface LiveMiningStatusDto {
  running: boolean;
  logDir: string;
  startedAt: number | null;
  regionId: number;
  totalUnits: number;
  totalVolumeM3: number;
  totalRawIsk: number;
  totalCompressedIsk: number;
  ores: LiveMiningOreRow[];
  byCharacter?: Record<
    string,
    {
      totalUnits: number;
      totalVolumeM3: number;
      totalRawIsk: number;
      totalCompressedIsk: number;
      ores: LiveMiningOreRow[];
    }
  >;
}

export class MiningService {
  private logTimer: NodeJS.Timeout | null = null;
  private fileOffsets = new Map<string, number>();
  private fileListeners = new Map<string, string>();
  private liveOres = new Map<string, LiveMiningOreRow>();
  private liveOresByChar = new Map<string, Map<string, LiveMiningOreRow>>();
  private polling = false;
  private livePriceCache = new Map<number, { raw: number; comp: number }>();
  private logDir: string = path.join(os.homedir(), 'Documents', 'EVE', 'logs', 'Gamelogs');
  private startedAt: number | null = null;
  private liveRegionId = 10000002;

  constructor(
    private readonly db: LocalDatabase,
    private readonly esiClient: EsiClient,
    private readonly marketService: MarketService
  ) {}

  getLiveStatus(): LiveMiningStatusDto {
    const ores = Array.from(this.liveOres.values()).sort((a, b) => b.volumeM3 - a.volumeM3);
    const byCharacter: LiveMiningStatusDto['byCharacter'] = {};
    for (const [charName, charMap] of this.liveOresByChar.entries()) {
      const cOres = Array.from(charMap.values()).sort((a, b) => b.volumeM3 - a.volumeM3);
      byCharacter[charName] = {
        totalUnits: cOres.reduce((s, o) => s + o.quantity, 0),
        totalVolumeM3: Number(cOres.reduce((s, o) => s + o.volumeM3, 0).toFixed(1)),
        totalRawIsk: Math.round(cOres.reduce((s, o) => s + o.rawValueIsk, 0)),
        totalCompressedIsk: Math.round(cOres.reduce((s, o) => s + o.compressedValueIsk, 0)),
        ores: cOres
      };
    }
    return {
      running: this.logTimer !== null,
      logDir: this.logDir,
      startedAt: this.startedAt,
      regionId: this.liveRegionId,
      totalUnits: ores.reduce((s, o) => s + o.quantity, 0),
      totalVolumeM3: Number(ores.reduce((s, o) => s + o.volumeM3, 0).toFixed(1)),
      totalRawIsk: Math.round(ores.reduce((s, o) => s + o.rawValueIsk, 0)),
      totalCompressedIsk: Math.round(ores.reduce((s, o) => s + o.compressedValueIsk, 0)),
      ores,
      byCharacter
    };
  }

  startLogWatcher(customDir?: string, regionId?: number): LiveMiningStatusDto {
    if (customDir && isReadableDirectory(customDir)) {
      const sub = path.join(customDir, 'Gamelogs');
      this.logDir = isReadableDirectory(sub) ? sub : customDir;
    }
    if (regionId && regionId !== this.liveRegionId) {
      this.liveRegionId = regionId;
      this.livePriceCache.clear();
    }
    if (this.logTimer) {
      clearInterval(this.logTimer);
      this.logTimer = null;
    }
    this.liveOres.clear();
    this.liveOresByChar.clear();
    this.startedAt = Date.now();
    void this.pollLogs();
    this.logTimer = setInterval(() => void this.pollLogs(), 1500);
    this.broadcastLiveUpdate();
    return this.getLiveStatus();
  }

  stopLogWatcher(): LiveMiningStatusDto {
    if (this.logTimer) {
      clearInterval(this.logTimer);
      this.logTimer = null;
    }
    this.broadcastLiveUpdate();
    return this.getLiveStatus();
  }

  clearLiveLog(): LiveMiningStatusDto {
    this.liveOres.clear();
    this.liveOresByChar.clear();
    this.startedAt = null;
    this.broadcastLiveUpdate();
    return this.getLiveStatus();
  }

  private broadcastLiveUpdate(): void {
    const status = this.getLiveStatus();
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('mining:liveUpdate', status);
      }
    }
  }

  private seedFileOffsets(): void {
    for (const file of listRegularTxtFiles(this.logDir)) {
      this.fileOffsets.set(file.full, file.size);
    }
  }

  private buildPollStateKey(): string {
    const oreKey = Array.from(this.liveOres.entries())
      .map(([k, v]) => `${k}:${v.quantity}:${v.rawValueIsk}`)
      .join('|');
    const charKey = Array.from(this.liveOresByChar.entries())
      .map(
        ([char, map]) =>
          `${char}=[${Array.from(map.entries())
            .map(([k, v]) => `${k}:${v.quantity}:${v.rawValueIsk}`)
            .join(',')}]`
      )
      .join(';');
    return `${oreKey}::${charKey}`;
  }

  private async pollLogs(): Promise<void> {
    if (this.polling || !this.startedAt || !isReadableDirectory(this.logDir)) return;
    this.polling = true;
    try {
      const sinceMs = this.startedAt;
      const prevKey = this.buildPollStateKey();
      this.liveOres.clear();
      this.liveOresByChar.clear();
      try {
        const files = (await listRegularTxtFilesAsync(this.logDir))
          .filter((f) => f.mtimeMs >= sinceMs - 60_000)
          .sort((a, b) => b.mtimeMs - a.mtimeMs)
          .slice(0, 5);

        for (const file of files) {
          try {
            const content = readRegularFileCapped(file.full);
            if (!content) continue;
            let listener = this.fileListeners.get(file.full);
            if (!listener) {
              const lm = /^\s*Listener:\s*(.+)$/im.exec(content.slice(0, 1200));
              if (lm) {
                listener = lm[1].trim();
                this.fileListeners.set(file.full, listener);
              }
            }
            for (const line of content.split(/\r?\n/)) {
              this.parseMiningLine(line, sinceMs, listener);
            }
          } catch {
            // ignore locked files
          }
        }

        // Fetch missing market quotes for any newly seen ore/gas/ice types
        const missingIds = new Set<number>();
        for (const ore of this.liveOres.values()) {
          if (ore.typeId && !this.livePriceCache.has(ore.typeId)) {
            missingIds.add(ore.typeId);
            const spec = ORE_BY_TYPE_ID.get(ore.typeId);
            if (spec?.compressedTypeId) missingIds.add(spec.compressedTypeId);
          }
        }
        if (missingIds.size > 0) {
          try {
            const quotes = await this.marketService.getQuotesForTypes(this.liveRegionId, Array.from(missingIds));
            const fallbackIds: number[] = [];
            for (const ore of this.liveOres.values()) {
              if (!ore.typeId) continue;
              const rawQ = quotes[ore.typeId];
              const rawUnit = rawQ?.sellMin || rawQ?.buyMax || 0;
              const spec = ORE_BY_TYPE_ID.get(ore.typeId);
              const compQ = spec?.compressedTypeId ? quotes[spec.compressedTypeId] : undefined;
              const compUnit = compQ?.sellMin || compQ?.buyMax || rawUnit;
              if (rawUnit > 0 || compUnit > 0) {
                this.livePriceCache.set(ore.typeId, { raw: rawUnit, comp: compUnit });
              } else {
                fallbackIds.push(ore.typeId);
                if (spec?.compressedTypeId) fallbackIds.push(spec.compressedTypeId);
              }
            }
            if (fallbackIds.length > 0 && this.liveRegionId !== 10000002) {
              const jitaQuotes = await this.marketService.getQuotesForTypes(10000002, fallbackIds);
              for (const ore of this.liveOres.values()) {
                if (!ore.typeId || this.livePriceCache.has(ore.typeId)) continue;
                const rawQ = jitaQuotes[ore.typeId];
                const rawUnit = rawQ?.sellMin || rawQ?.buyMax || 0;
                const spec = ORE_BY_TYPE_ID.get(ore.typeId);
                const compQ = spec?.compressedTypeId ? jitaQuotes[spec.compressedTypeId] : undefined;
                const compUnit = compQ?.sellMin || compQ?.buyMax || rawUnit;
                if (rawUnit > 0 || compUnit > 0) {
                  this.livePriceCache.set(ore.typeId, { raw: rawUnit, comp: compUnit });
                }
              }
            }
          } catch {
            // ignore offline quote errors
          }
        }

        const applyPrice = (ore: LiveMiningOreRow) => {
          if (!ore.typeId) return;
          const p = this.livePriceCache.get(ore.typeId);
          if (p) {
            ore.rawValueIsk = Math.round(ore.quantity * p.raw);
            ore.compressedValueIsk = Math.round(ore.quantity * p.comp);
          }
        };
        for (const ore of this.liveOres.values()) applyPrice(ore);
        for (const charMap of this.liveOresByChar.values()) {
          for (const ore of charMap.values()) applyPrice(ore);
        }
      } catch {
        // ignore
      }
      const nextKey = this.buildPollStateKey();
      if (nextKey !== prevKey) {
        this.broadcastLiveUpdate();
      }
    } finally {
      this.polling = false;
    }
  }

  private parseMiningLine(rawLine: string, sinceMs?: number, listenerName?: string): boolean {
    if (!rawLine.toLowerCase().includes('(mining)')) return false;
    if (sinceMs !== undefined) {
      const tsMatch = rawLine.match(/^\[\s*(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})\s*\]/);
      if (tsMatch) {
        const lineMs = Date.UTC(
          Number(tsMatch[1]),
          Number(tsMatch[2]) - 1,
          Number(tsMatch[3]),
          Number(tsMatch[4]),
          Number(tsMatch[5]),
          Number(tsMatch[6])
        );
        if (lineMs < sinceMs) return false;
      }
    }
    const clean = rawLine.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
    const m = /(\d[\d,]*)\s+units?\s+of\s+(.+?)(?:\s+into|\s+to|\s*$)/i.exec(clean);
    if (!m) return false;
    const qty = Number(m[1].replace(/,/g, ''));
    const oreName = m[2].trim();
    if (!Number.isFinite(qty) || qty <= 0 || !oreName) return false;

    const row = this.db.get<{ type_id: number; type_name: string; volume: number | null }>(
      'SELECT type_id, type_name, volume FROM sde_inv_types WHERE LOWER(type_name) = LOWER(?) LIMIT 1',
      [oreName]
    );
    const typeId = row?.type_id ?? null;
    const typeName = row?.type_name ?? oreName;
    const spec = typeId ? ORE_BY_TYPE_ID.get(typeId) : undefined;
    const unitVol = row?.volume ?? spec?.volume ?? 0.1;
    const key = typeName.toLowerCase();
    const existing = this.liveOres.get(key);
    const cachedPrice = typeId ? this.livePriceCache.get(typeId) : undefined;
    const rawUnitIsk = cachedPrice?.raw ?? 0;
    const compUnitIsk = cachedPrice?.comp ?? 0;
    if (existing) {
      existing.quantity += qty;
      existing.volumeM3 = Number((existing.volumeM3 + qty * unitVol).toFixed(1));
      existing.rawValueIsk = Math.round(existing.quantity * rawUnitIsk);
      existing.compressedValueIsk = Math.round(existing.quantity * compUnitIsk);
      existing.lastUpdatedAt = Date.now();
    } else {
      this.liveOres.set(key, {
        typeId,
        typeName,
        quantity: qty,
        volumeM3: Number((qty * unitVol).toFixed(1)),
        rawValueIsk: Math.round(qty * rawUnitIsk),
        compressedValueIsk: Math.round(qty * compUnitIsk),
        lastUpdatedAt: Date.now()
      });
    }
    if (listenerName) {
      let charMap = this.liveOresByChar.get(listenerName);
      if (!charMap) {
        charMap = new Map<string, LiveMiningOreRow>();
        this.liveOresByChar.set(listenerName, charMap);
      }
      const cEx = charMap.get(key);
      if (cEx) {
        cEx.quantity += qty;
        cEx.volumeM3 = Number((cEx.volumeM3 + qty * unitVol).toFixed(1));
        cEx.rawValueIsk = Math.round(cEx.quantity * rawUnitIsk);
        cEx.compressedValueIsk = Math.round(cEx.quantity * compUnitIsk);
        cEx.lastUpdatedAt = Date.now();
      } else {
        charMap.set(key, {
          typeId,
          typeName,
          quantity: qty,
          volumeM3: Number((qty * unitVol).toFixed(1)),
          rawValueIsk: Math.round(qty * rawUnitIsk),
          compressedValueIsk: Math.round(qty * compUnitIsk),
          lastUpdatedAt: Date.now()
        });
      }
    }
    return true;
  }

  async syncLedger(characterId: number, regionId: number): Promise<MiningLedgerSummaryDto> {
    const rawRows = await this.esiClient.request<EsiMiningRow[]>(
      `/characters/${characterId}/mining/`,
      { characterId }
    );
    const rows = Array.isArray(rawRows) ? rawRows : [];

    const allTypeIds = new Set<number>();
    for (const r of rows) {
      allTypeIds.add(r.type_id);
      const spec = ORE_BY_TYPE_ID.get(r.type_id);
      if (spec) {
        if (spec.compressedTypeId) allTypeIds.add(spec.compressedTypeId);
        for (const m of spec.materials) allTypeIds.add(m.materialTypeId);
      }
    }

    const quotes =
      allTypeIds.size > 0
        ? await this.marketService.getQuotesForTypes(regionId, Array.from(allTypeIds))
        : {};

    const pickPrice = (tid: number | null): number => {
      if (!tid) return 0;
      const q = quotes[tid];
      if (!q) return 0;
      return q.sellMin && q.sellMin > 0 ? q.sellMin : q.buyMax ?? 0;
    };

    const entries: MiningLedgerEntryDto[] = rows
      .map((r) => {
        const spec = ORE_BY_TYPE_ID.get(r.type_id);
        const sysRow = this.db.get<{ solar_system_name: string }>(
          'SELECT solar_system_name FROM sde_solar_systems WHERE solar_system_id = ?',
          [r.solar_system_id]
        );
        const typeRow = !spec
          ? this.db.get<{ type_name: string; volume: number | null }>(
              'SELECT type_name, volume FROM sde_inv_types WHERE type_id = ?',
              [r.type_id]
            )
          : null;

        const typeName = spec?.typeName ?? typeRow?.type_name ?? `Type #${r.type_id}`;
        const unitVol = spec?.volume ?? typeRow?.volume ?? 0.1;
        const portionSize = spec?.portionSize ?? 100;
        const rawUnitPrice = pickPrice(r.type_id);
        const compressedUnitPrice = pickPrice(spec?.compressedTypeId ?? null);

        let reprocessedPerPortion = 0;
        const materials = (spec?.materials ?? []).map((m) => {
          reprocessedPerPortion += m.quantity * pickPrice(m.materialTypeId);
          return {
            materialTypeId: m.materialTypeId,
            materialName: m.materialName,
            quantityPerPortion: m.quantity
          };
        });
        const reprocessedUnitValue = portionSize > 0 ? reprocessedPerPortion / portionSize : 0;

        return {
          date: r.date,
          solarSystemId: r.solar_system_id,
          solarSystemName: sysRow?.solar_system_name ?? `System #${r.solar_system_id}`,
          typeId: r.type_id,
          typeName,
          quantity: r.quantity,
          volumeM3: r.quantity * unitVol,
          rawUnitPrice,
          compressedTypeId: spec?.compressedTypeId ?? null,
          compressedTypeName: spec?.compressedTypeName ?? null,
          compressedUnitPrice,
          reprocessedUnitValue,
          rawTotalIsk: r.quantity * rawUnitPrice,
          compressedTotalIsk:
            compressedUnitPrice > 0 ? r.quantity * compressedUnitPrice : r.quantity * rawUnitPrice,
          reprocessedBaseTotalIsk: r.quantity * reprocessedUnitValue,
          portionSize,
          materials
        };
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.compressedTotalIsk - a.compressedTotalIsk);

    return {
      characterId,
      hubRegionId: regionId,
      entries,
      syncedAt: Date.now()
    };
  }
}

