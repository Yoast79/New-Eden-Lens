import { BrowserWindow } from 'electron';
import type { CharacterRecord } from '@shared/types/esi';
import type {
  AccessibleCorpWalletDto,
  CorpAllianceDetailDto,
  CorpWalletDivisionJournalDto,
  CorpWalletJournalEntryDto,
  ImplantDetailDto,
  OrgSummaryDto,
  PilotAnalyticsDto
} from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import {
  CORP_WALLET_ROLES,
  CORP_WALLET_SCOPE,
  checkCharacterCorpRoles,
  findFirstCharacterWithCorpRoles,
  isEsiForbiddenError,
  isPlayerCorporationId
} from './corp-roles';
import type { EsiClient } from './esi-client';
import type { SkillPlannerService } from './skill-planner-service';

export class AnalyticsService {
  private corpCache = new Map<
    number,
    {
      name: string;
      ticker: string;
      memberCount: number;
      taxRate: number;
      ceoId: number;
      dateFounded: string | null;
      description: string;
      homeStationId: number | null;
      shares: number | null;
      allianceId: number | null;
      url: string | null;
      warEligible: boolean;
    }
  >();
  private allianceCache = new Map<
    number,
    {
      name: string;
      ticker: string;
      executorCorporationId: number | null;
      dateFounded: string | null;
    }
  >();
  private plexPriceCache: { at: number; price: number } | null = null;
  private zkbStatsCache = new Map<number, { at: number; data: Record<string, unknown> | null }>();
  private zkbTopCache = new Map<string, { at: number; killId: number | null; shipTypeId: number | null; value: number }>();
  private charPublicCache = new Map<number, { at: number; birthday: string | null; securityStatus: number | null }>();

  constructor(
    private readonly db: LocalDatabase,
    private readonly characterRepo: CharacterRepository,
    private readonly esiClient: EsiClient,
    private readonly skillPlanner: SkillPlannerService
  ) { }

  private emitProgress(pct: number, label: string, scope: 'pilot' | 'org' = 'pilot'): void {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    const wins =
      typeof BrowserWindow?.getAllWindows === 'function' ? BrowserWindow.getAllWindows() : [];
    for (const win of wins) {
      if (!win.isDestroyed()) {
        win.webContents.send('analytics:progress', { pct: clamped, label, scope });
      }
    }
  }

  async syncAndGetAnalytics(characterId: number | null): Promise<PilotAnalyticsDto> {
    this.emitProgress(5, 'Preparing pilot analytics...', 'pilot');
    const allChars = this.characterRepo.listCharacters();
    const targetIds =
      characterId !== null ? [characterId] : allChars.map((c) => c.characterId);

    for (let i = 0; i < targetIds.length; i++) {
      const cid = targetIds[i];
      const cName = allChars.find((c) => c.characterId === cid)?.characterName ?? `Pilot #${cid}`;
      const pct = 10 + Math.round((i / Math.max(1, targetIds.length)) * 35);
      this.emitProgress(
        pct,
        `Syncing wallet, journal & assets (${i + 1}/${targetIds.length}: ${cName})...`,
        'pilot'
      );
      await this.syncCharacterFinanceAndClones(cid);
    }

    const now = Date.now();
    this.emitProgress(48, 'Syncing global market prices...', 'pilot');
    await this.ensureGlobalPricesSynced(now);

    const rawSnapshots =
      targetIds.length > 0
        ? this.db.all<{
            character_id: number;
            balance: number;
            estimated_asset_value: number;
            captured_at: number;
          }>(
            `SELECT character_id, balance, estimated_asset_value, captured_at
             FROM wallet_snapshots
             WHERE character_id IN (${targetIds.map(() => '?').join(',')})
             ORDER BY captured_at ASC`,
            targetIds
          )
        : [];

    // Smooth timeline by bucketing into 10-minute intervals and carrying forward per-character balances
    const BUCKET_MS = 10 * 60 * 1000;
    const bucketMap = new Map<number, Map<number, { balance: number; assetVal: number }>>();
    for (const s of rawSnapshots) {
      const bucket = Math.floor(s.captured_at / BUCKET_MS) * BUCKET_MS;
      let m = bucketMap.get(bucket);
      if (!m) {
        m = new Map();
        bucketMap.set(bucket, m);
      }
      m.set(s.character_id, {
        balance: s.balance,
        assetVal: s.estimated_asset_value
      });
    }
    const carry = new Map<number, { balance: number; assetVal: number }>();
    const walletHistory = Array.from(bucketMap.keys())
      .sort((a, b) => a - b)
      .map((bucket) => {
        const updates = bucketMap.get(bucket)!;
        for (const [cid, val] of updates.entries()) {
          carry.set(cid, val);
        }
        let bal = 0;
        let ast = 0;
        for (const val of carry.values()) {
          bal += val.balance;
          ast += val.assetVal;
        }
        return {
          capturedAt: bucket,
          balance: bal,
          estimatedAssetValue: ast
        };
      });

    const latestByChar = new Map<number, { balance: number; assetVal: number }>();
    for (const cid of targetIds) {
      const latest = this.db.get<{ balance: number; estimated_asset_value: number }>(
        'SELECT balance, estimated_asset_value FROM wallet_snapshots WHERE character_id = ? ORDER BY captured_at DESC LIMIT 1',
        [cid]
      );
      if (latest) {
        latestByChar.set(cid, {
          balance: latest.balance,
          assetVal: latest.estimated_asset_value
        });
      }
    }

    let totalWalletBalance = 0;
    let snapshotAssetValue = 0;
    for (const v of latestByChar.values()) {
      totalWalletBalance += v.balance;
      snapshotAssetValue += v.assetVal;
    }

    // Journal ticks
    const journalRows = await this.getWalletJournal(characterId);
    const sumSince = (ms: number) =>
      journalRows
        .filter((j) => now - j.date <= ms)
        .reduce((acc, j) => acc + j.amount, 0);

    const isk24h = sumSince(24 * 3600 * 1000);
    const isk7d = sumSince(7 * 24 * 3600 * 1000);
    const isk30d = sumSince(30 * 24 * 3600 * 1000);
    const iskPerHour = Math.round(sumSince(3600 * 1000));

    // Live Jita PLEX price (typeId 44992)
    this.emitProgress(53, 'Fetching live PLEX price & valuing assets...', 'pilot');
    const plexUnitPriceIsk = await this.getLivePlexPrice(now);

    // Assets audit (single-item top asset & hull-only top ship + owner)
    const assetRows =
      targetIds.length > 0
        ? this.db.all<{
          type_id: number;
          character_id: number;
          character_name: string | null;
          quantity: number;
          type_name: string | null;
          category_id: number | null;
          sell_price: number | null;
        }>(
          `SELECT a.type_id, a.character_id, c.character_name, SUM(a.quantity) AS quantity, t.type_name, g.category_id,
                    COALESCE(
                      (SELECT MIN(m.price) FROM market_orders_cache m
                       WHERE m.region_id IN (10000002, 19000001) AND m.type_id = a.type_id AND m.is_buy_order = 0),
                      NULLIF(gp.average_price, 0),
                      NULLIF(gp.adjusted_price, 0),
                      0
                    ) AS sell_price
             FROM character_assets a
             LEFT JOIN characters c ON c.character_id = a.character_id
             LEFT JOIN sde_inv_types t ON t.type_id = a.type_id
             LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
             LEFT JOIN market_global_prices gp ON gp.type_id = a.type_id
             WHERE a.character_id IN (${targetIds.map(() => '?').join(',')})
               AND COALESCE(a.is_blueprint_copy, 0) = 0
             GROUP BY a.character_id, a.type_id`,
          targetIds
        )
        : [];

    let mostExpensiveAssetName: string | null = null;
    let mostExpensiveAssetValue = 0;
    let mostExpensiveAssetOwner: string | null = null;
    let mostExpensiveShipName: string | null = null;
    let mostExpensiveShipValue = 0;
    let mostExpensiveShipOwner: string | null = null;
    let shipAssetValue = 0;
    let itemAssetValue = 0;
    let plexCount = 0;

    for (const a of assetRows) {
      const unit = a.type_id === 44992 && plexUnitPriceIsk > 0 ? plexUnitPriceIsk : (a.sell_price ?? 0);
      const total = unit * a.quantity;
      const owner = a.character_name ?? `Pilot #${a.character_id}`;
      if (a.type_id === 44992) {
        plexCount += a.quantity;
      }
      if (a.category_id === 6) {
        shipAssetValue += total;
        if (unit > mostExpensiveShipValue) {
          mostExpensiveShipValue = unit;
          mostExpensiveShipName = a.type_name ?? `Ship #${a.type_id}`;
          mostExpensiveShipOwner = owner;
        }
      } else {
        itemAssetValue += total;
      }
      // Single-item value (not entire stack!)
      if (unit > mostExpensiveAssetValue) {
        mostExpensiveAssetValue = unit;
        mostExpensiveAssetName = a.type_name ?? `Type #${a.type_id}`;
        mostExpensiveAssetOwner = owner;
      }
    }

    const totalAssetValue = shipAssetValue + itemAssetValue > 0 ? shipAssetValue + itemAssetValue : snapshotAssetValue;
    const plexValueIsk = plexCount * plexUnitPriceIsk;

    // Contracts, Market Orders, Skills, Character Birthday & Sec Status
    let outstandingContractsCount = 0;
    let activeBuyOrdersCount = 0;
    let activeSellOrdersCount = 0;
    let sellOrdersValueIsk = 0;
    let escrowIsk = 0;
    let totalSkillpoints = 0;
    let unallocatedSkillpoints = 0;
    let birthday: string | null = null;
    let securityStatus: number | null = null;

    const charsMeta = this.characterRepo.listCharacters();
    let metaDone = 0;
    this.emitProgress(
      58,
      `Syncing orders, contracts & skills (0/${Math.max(1, targetIds.length)})...`,
      'pilot'
    );
    await Promise.all(
      targetIds.map(async (cid) => {
        const meta = charsMeta.find((c) => c.characterId === cid);
        const [orders, contracts, skills, pub] = await Promise.all([
          meta?.scopes.includes('esi-markets.read_character_orders.v1')
            ? this.esiClient
                .request<Array<{ is_buy_order?: boolean; price: number; volume_remain: number; escrow?: number }>>(
                  `/characters/${cid}/orders/`,
                  { characterId: cid }
                )
                .catch(() => [])
            : Promise.resolve([]),
          meta?.scopes.includes('esi-contracts.read_character_contracts.v1')
            ? this.esiClient
                .requestAllPages<{ status: string }>(`/characters/${cid}/contracts/`, {
                  characterId: cid
                })
                .catch(() => [])
            : Promise.resolve([]),
          meta?.scopes.includes('esi-skills.read_skills.v1')
            ? this.esiClient
                .request<{ total_sp?: number; unallocated_sp?: number }>(
                  `/characters/${cid}/skills/`,
                  { characterId: cid }
                )
                .catch(() => null)
            : Promise.resolve(null),
          this.getCharacterPublicInfo(cid, now)
        ]);

        for (const o of Array.isArray(orders) ? orders : []) {
          if (o.is_buy_order) {
            activeBuyOrdersCount += 1;
            escrowIsk += o.escrow ?? 0;
          } else {
            activeSellOrdersCount += 1;
            sellOrdersValueIsk += o.price * o.volume_remain;
          }
        }
        for (const ct of Array.isArray(contracts) ? contracts : []) {
          if (ct.status === 'outstanding') outstandingContractsCount += 1;
        }
        if (skills) {
          totalSkillpoints += skills.total_sp ?? 0;
          unallocatedSkillpoints += skills.unallocated_sp ?? 0;
        } else {
          const spRow = this.db.get<{ sp: number }>(
            'SELECT COALESCE(SUM(skillpoints_in_skill), 0) AS sp FROM character_skills WHERE character_id = ?',
            [cid]
          );
          totalSkillpoints += spRow?.sp ?? 0;
        }

        if (targetIds.length === 1 && pub) {
          birthday = pub.birthday;
          securityStatus = pub.securityStatus;
        }
        metaDone += 1;
        const pct = 58 + Math.round((metaDone / Math.max(1, targetIds.length)) * 16);
        this.emitProgress(
          pct,
          `Syncing orders, contracts & skills (${metaDone}/${targetIds.length})...`,
          'pilot'
        );
      })
    );

    const characterAgeDays = birthday
      ? Math.max(0, Math.floor((now - Date.parse(birthday)) / (24 * 3600 * 1000)))
      : null;

    const combinedWealthIsk = totalWalletBalance + totalAssetValue + sellOrdersValueIsk + escrowIsk;
    // Live PLEX-to-USD conversion using EVE Store 500 PLEX = $19.99 rate
    const usdWorth = plexUnitPriceIsk > 0 ? (combinedWealthIsk / plexUnitPriceIsk) * (19.99 / 500) : 0;

    // zKillboard combat stats + Top Dangerous Ship + Biggest Kill/Loss + Monthly Timeline
    let totalKills = 0;
    let soloKills = 0;
    let totalLosses = 0;
    let iskDestroyed = 0;
    let iskLost = 0;
    let dangerRatioSum = 0;
    let gangRatioSum = 0;
    let zkbCount = 0;
    const shipKillsMap = new Map<string, { kills: number; owner: string }>();
    const monthMap = new Map<string, { month: string; timestamp: number; kills: number; losses: number; iskDestroyed: number; iskLost: number }>();

    let biggestKillValue = 0;
    let biggestKillName: string | null = null;
    let biggestKillId: number | null = null;
    let biggestKillOwner: string | null = null;
    let biggestLossValue = 0;
    let biggestLossName: string | null = null;
    let biggestLossId: number | null = null;
    let biggestLossOwner: string | null = null;

    let zkbDone = 0;
    this.emitProgress(
      76,
      `Fetching zKillboard combat stats (0/${Math.max(1, targetIds.length)})...`,
      'pilot'
    );
    await Promise.all(
      targetIds.map(async (cid) => {
        const ownerName = charsMeta.find((c) => c.characterId === cid)?.characterName ?? `Pilot #${cid}`;
        const [stats, topKill, topLoss] = await Promise.all([
          this.fetchZkbStats(cid, now),
          this.fetchZkbBiggest(cid, 'kills', now),
          this.fetchZkbBiggest(cid, 'losses', now)
        ]);
        zkbDone += 1;
        const pct = 76 + Math.round((zkbDone / Math.max(1, targetIds.length)) * 16);
        this.emitProgress(
          pct,
          `Fetching zKillboard combat stats (${zkbDone}/${targetIds.length})...`,
          'pilot'
        );

        if (stats) {
          zkbCount += 1;
          totalKills += Number(stats.shipsDestroyed ?? 0);
          soloKills += Number(stats.soloKills ?? 0);
          totalLosses += Number(stats.shipsLost ?? 0);
          iskDestroyed += Number(stats.iskDestroyed ?? 0);
          iskLost += Number(stats.iskLost ?? 0);
          dangerRatioSum += Number(stats.dangerRatio ?? 0);
          gangRatioSum += Number(stats.gangRatio ?? 0);

          const topLists = Array.isArray(stats.topLists)
            ? (stats.topLists as Array<{ type?: string; values?: Array<{ shipName?: string; name?: string; kills?: number }> }>)
            : [];
          const shipList = topLists.find((t) => t.type === 'shipType')?.values ?? [];
          for (const s of shipList) {
            const sName = s.shipName ?? s.name;
            if (sName && s.kills) {
              const prev = shipKillsMap.get(sName);
              if (!prev) {
                shipKillsMap.set(sName, { kills: s.kills, owner: ownerName });
              } else {
                prev.kills += s.kills;
              }
            }
          }

          const months = (stats.months ?? {}) as Record<
            string,
            { year?: number; month?: number; shipsDestroyed?: number; shipsLost?: number; iskDestroyed?: number; iskLost?: number }
          >;
          for (const [k, m] of Object.entries(months)) {
            if (!m || typeof m !== 'object') continue;
            const y = m.year ?? Number(k.slice(0, 4));
            const mo = m.month ?? Number(k.slice(4, 6));
            if (!y || !mo) continue;
            const label = `${y}-${String(mo).padStart(2, '0')}`;
            const ts = Date.UTC(y, mo - 1, 1);
            const prev = monthMap.get(label) ?? {
              month: label,
              timestamp: ts,
              kills: 0,
              losses: 0,
              iskDestroyed: 0,
              iskLost: 0
            };
            prev.kills += m.shipsDestroyed ?? 0;
            prev.losses += m.shipsLost ?? 0;
            prev.iskDestroyed += m.iskDestroyed ?? 0;
            prev.iskLost += m.iskLost ?? 0;
            monthMap.set(label, prev);
          }
        }

        if (topKill && topKill.value > biggestKillValue) {
          biggestKillValue = topKill.value;
          biggestKillId = topKill.killId;
          biggestKillName = this.resolveTypeName(topKill.shipTypeId) ?? 'Unknown Hull';
          biggestKillOwner = ownerName;
        }
        if (topLoss && topLoss.value > biggestLossValue) {
          biggestLossValue = topLoss.value;
          biggestLossId = topLoss.killId;
          biggestLossName = this.resolveTypeName(topLoss.shipTypeId) ?? 'Unknown Hull';
          biggestLossOwner = ownerName;
        }
      })
    );

    // Fallback to local killmails if zKillboard was unreachable
    if (zkbCount === 0 && targetIds.length > 0) {
      const targetIdSet = new Set(targetIds);
      totalLosses =
        this.db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM killmails WHERE victim_character_id IN (${targetIds.map(() => '?').join(',')})`,
          targetIds
        )?.cnt ?? 0;
      const localKms = this.db.all<{ raw_json: string }>('SELECT raw_json FROM killmails');
      let matchedKills = 0;
      for (const row of localKms) {
        try {
          const parsed = JSON.parse(row.raw_json) as {
            killmail?: { attackers?: Array<{ character_id?: number }> };
            attackers?: Array<{ character_id?: number }>;
          };
          const attackers = parsed.killmail?.attackers ?? parsed.attackers ?? [];
          if (attackers.some((a) => typeof a.character_id === 'number' && targetIdSet.has(a.character_id))) {
            matchedKills += 1;
          }
        } catch {
          // ignore malformed raw_json
        }
      }
      totalKills = matchedKills;
    }

    let topDangerousShipName: string | null = null;
    let topDangerousShipKills = 0;
    let topDangerousShipOwner: string | null = null;
    for (const [sName, info] of shipKillsMap.entries()) {
      if (info.kills > topDangerousShipKills) {
        topDangerousShipKills = info.kills;
        topDangerousShipName = sName;
        topDangerousShipOwner = info.owner;
      }
    }

    const groupKills = Math.max(0, totalKills - soloKills);
    const dangerRatio = zkbCount > 0 ? Math.round(dangerRatioSum / zkbCount) : 0;
    const gangRatio = zkbCount > 0 ? Math.round(gangRatioSum / zkbCount) : 0;
    const kdRatio = totalLosses > 0 ? Number((totalKills / totalLosses).toFixed(2)) : totalKills;
    const combatHistory = Array.from(monthMap.values()).sort((a, b) => a.timestamp - b.timestamp);

    // Clones for active character (or first)
    const cloneTarget = targetIds[0] ?? null;
    let clones: PilotAnalyticsDto['clones'] = {
      homeLocationId: null,
      lastCloneJumpDate: null,
      cooldownRemainingSec: 0,
      activeImplants: [],
      jumpClones: []
    };

    if (cloneTarget !== null) {
      this.emitProgress(95, 'Syncing clone & implant status...', 'pilot');
      const cloneRow = this.db.get<{
        home_location_id: number | null;
        last_clone_jump_date: number | null;
        jump_clones_json: string;
      }>('SELECT * FROM character_clones WHERE character_id = ?', [cloneTarget]);
      const impRes = await this.skillPlanner
        .syncCharacterAttributesAndImplants(cloneTarget)
        .catch(() => null);

      const lastJump = cloneRow?.last_clone_jump_date ?? null;
      const cooldownEnd = lastJump ? lastJump + 24 * 3600 * 1000 : 0;
      const cooldownRemainingSec = Math.max(0, Math.floor((cooldownEnd - now) / 1000));

      const parsedClones: Array<{
        jumpCloneId: number;
        locationId: number;
        locationName?: string;
        name: string;
        implants: number[];
        implantDetails?: ImplantDetailDto[];
      }> = cloneRow ? JSON.parse(cloneRow.jump_clones_json) : [];

      await this.resolveCloneLocationNames(
        parsedClones.map((c) => c.locationId),
        cloneTarget,
        now
      );

      for (const jc of parsedClones) {
        const cachedLoc = this.db.get<{ name: string }>(
          'SELECT name FROM location_names_cache WHERE location_id = ?',
          [jc.locationId]
        );
        jc.locationName = cachedLoc?.name ?? `Location #${jc.locationId}`;
        jc.implantDetails = this.skillPlanner.resolveImplantDetails(
          Array.isArray(jc.implants) ? jc.implants : []
        );
      }

      clones = {
        homeLocationId: cloneRow?.home_location_id ?? null,
        lastCloneJumpDate: lastJump,
        cooldownRemainingSec,
        activeImplants: impRes?.implants ?? [],
        jumpClones: parsedClones
      };
    }

    this.emitProgress(100, 'Complete', 'pilot');
    return {
      totalWalletBalance,
      totalAssetValue,
      shipAssetValue,
      itemAssetValue,
      plexCount,
      plexUnitPriceIsk,
      plexValueIsk,
      sellOrdersValueIsk,
      escrowIsk,
      combinedWealthIsk,
      usdWorth,
      outstandingContractsCount,
      activeBuyOrdersCount,
      activeSellOrdersCount,
      totalSkillpoints,
      unallocatedSkillpoints,
      birthday,
      securityStatus,
      characterAgeDays,
      mostExpensiveAssetName,
      mostExpensiveAssetValue,
      mostExpensiveAssetOwner,
      mostExpensiveShipName,
      mostExpensiveShipValue,
      mostExpensiveShipOwner,
      topDangerousShipName,
      topDangerousShipKills,
      topDangerousShipOwner,
      totalKills,
      soloKills,
      groupKills,
      totalLosses,
      iskDestroyed,
      iskLost,
      dangerRatio,
      gangRatio,
      biggestKillValue,
      biggestKillName,
      biggestKillId,
      biggestKillOwner,
      biggestLossValue,
      biggestLossName,
      biggestLossId,
      biggestLossOwner,
      iskPerHour,
      isk24h,
      isk7d,
      isk30d,
      kdRatio,
      walletHistory,
      combatHistory,
      journalTicks: journalRows,
      clones
    };
  }

  async getWalletJournal(characterId: number | null): Promise<PilotAnalyticsDto['journalTicks']> {
    const targetIds =
      characterId !== null
        ? [characterId]
        : this.characterRepo.listCharacters().map((c) => c.characterId);
    if (targetIds.length === 0) return [];

    // Ensure fresh journal sync when requested
    await Promise.all(
      targetIds.map(async (cid) => {
        const j = await this.esiClient
          .request<
            Array<{
              id: number;
              date: string;
              ref_type: string;
              amount: number;
              balance?: number;
              first_party_id?: number;
              second_party_id?: number;
              reason?: string;
            }>
          >(`/characters/${cid}/wallet/journal`, { characterId: cid })
          .catch(() => null);
        if (j && j.length > 0) {
          this.db.transaction((raw) => {
            const stmt = raw.prepare(
              `INSERT OR IGNORE INTO wallet_journal (
                 character_id, journal_id, date, ref_type, amount, balance, first_party_id, second_party_id, reason
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            );
            try {
              for (const row of j) {
                stmt.run([
                  cid,
                  row.id,
                  Date.parse(row.date),
                  row.ref_type,
                  row.amount,
                  row.balance ?? null,
                  row.first_party_id ?? null,
                  row.second_party_id ?? null,
                  row.reason ?? ''
                ]);
              }
            } finally {
              stmt.free();
            }
          });
        }
      })
    );

    const rows = this.db.all<{
      journal_id: number;
      character_id: number;
      character_name: string | null;
      date: number;
      ref_type: string;
      amount: number;
      balance: number | null;
      first_party_id: number | null;
      second_party_id: number | null;
      reason: string | null;
    }>(
      `SELECT w.journal_id, w.character_id, c.character_name, w.date, w.ref_type, w.amount, w.balance, w.first_party_id, w.second_party_id, w.reason
       FROM wallet_journal w
       LEFT JOIN characters c ON c.character_id = w.character_id
       WHERE w.character_id IN (${targetIds.map(() => '?').join(',')})
       ORDER BY w.date DESC
       LIMIT 10000`,
      targetIds
    );

    const partyIds = new Set<number>();
    for (const j of rows) {
      const otherId =
        j.first_party_id && j.first_party_id !== j.character_id
          ? j.first_party_id
          : j.second_party_id && j.second_party_id !== j.character_id
            ? j.second_party_id
            : null;
      if (otherId && otherId > 0) partyIds.add(otherId);
    }

    const partyNameMap = new Map<number, string>();
    const idsArr = Array.from(partyIds);
    for (let i = 0; i < idsArr.length; i += 500) {
      const chunk = idsArr.slice(i, i + 500);
      try {
        const resolved = await this.esiClient.request<Array<{ id: number; name: string }>>(
          '/universe/names/',
          { method: 'POST', body: chunk }
        );
        if (Array.isArray(resolved)) {
          for (const item of resolved) {
            partyNameMap.set(item.id, item.name);
          }
        }
      } catch {
        // ignore transient name resolution error
      }
    }

    return rows.map((j) => {
      const rawReason = (j.reason ?? '').trim();
      const isBountyOrNumeric =
        j.ref_type === 'bounty_prizes' ||
        j.ref_type === 'bounty_prize' ||
        /^[\d\s,.:;-]+$/.test(rawReason);
      const otherId =
        j.first_party_id && j.first_party_id !== j.character_id
          ? j.first_party_id
          : j.second_party_id && j.second_party_id !== j.character_id
            ? j.second_party_id
            : null;
      return {
        journalId: j.journal_id,
        characterId: j.character_id,
        characterName: j.character_name ?? `Pilot #${j.character_id}`,
        date: j.date,
        refType: j.ref_type,
        amount: j.amount,
        balance: j.balance ?? null,
        counterpartyName: otherId ? (partyNameMap.get(otherId) ?? `Entity #${otherId}`) : '',
        reason: isBountyOrNumeric ? '' : rawReason
      };
    });
  }

  private resolveTypeName(typeId: number | null): string | null {
    if (!typeId) return null;
    const row = this.db.get<{ type_name: string }>(
      'SELECT type_name FROM sde_inv_types WHERE type_id = ?',
      [typeId]
    );
    return row?.type_name ?? null;
  }

  private async getLivePlexPrice(now: number): Promise<number> {
    if (this.plexPriceCache && now - this.plexPriceCache.at < 10 * 60 * 1000) {
      return this.plexPriceCache.price;
    }
    const orders = await this.esiClient
      .request<Array<{ price: number }>>('/markets/10000002/orders/', {
        query: { order_type: 'sell', type_id: 44992 }
      })
      .catch(() => []);
    let minSell = 0;
    for (const o of Array.isArray(orders) ? orders : []) {
      if (o.price > 0 && (minSell === 0 || o.price < minSell)) {
        minSell = o.price;
      }
    }
    if (minSell === 0) {
      const gp = this.db.get<{ average_price: number }>(
        'SELECT average_price FROM market_global_prices WHERE type_id = 44992'
      );
      minSell = gp?.average_price ?? 0;
    }
    if (minSell > 0) {
      this.plexPriceCache = { at: now, price: minSell };
    }
    return minSell;
  }

  private async getCharacterPublicInfo(characterId: number, now: number) {
    const cached = this.charPublicCache.get(characterId);
    if (cached && now - cached.at < 10 * 60 * 1000) return cached;
    const raw = await this.esiClient
      .request<{ birthday?: string; security_status?: number }>(`/characters/${characterId}/`)
      .catch(() => null);
    const info = {
      at: now,
      birthday: raw?.birthday ?? null,
      securityStatus: raw?.security_status !== undefined ? Number(raw.security_status.toFixed(2)) : null
    };
    this.charPublicCache.set(characterId, info);
    return info;
  }

  private async fetchZkbStats(characterId: number, now: number): Promise<Record<string, unknown> | null> {
    const cached = this.zkbStatsCache.get(characterId);
    if (cached && now - cached.at < 10 * 60 * 1000) return cached.data;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://zkillboard.com/api/stats/characterID/${characterId}/`, {
        headers: { 'User-Agent': 'NewEdenLens/0.6.0' },
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (!res.ok) {
        this.zkbStatsCache.set(characterId, { at: now, data: null });
        return null;
      }
      const data = (await res.json()) as Record<string, unknown>;
      this.zkbStatsCache.set(characterId, { at: now, data });
      return data;
    } catch {
      return null;
    }
  }

  private async fetchZkbOrgStats(
    kind: 'corporationID' | 'allianceID',
    id: number,
    now: number
  ) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://zkillboard.com/api/stats/${kind}/${id}/`, {
        headers: { 'User-Agent': 'NewEdenLens/0.6.0' },
        signal: controller.signal
      });
      clearTimeout(timeout);
      if (!res.ok) return null;
      const stats = (await res.json()) as Record<string, unknown>;
      const topLists = Array.isArray(stats.topLists)
        ? (stats.topLists as Array<{
            type?: string;
            values?: Array<{ characterName?: string; shipName?: string; name?: string; kills?: number }>;
          }>)
        : [];
      const topChar = topLists.find((t) => t.type === 'character')?.values?.[0];
      const topShip = topLists.find((t) => t.type === 'shipType')?.values?.[0];
      return {
        totalKills: Number(stats.shipsDestroyed ?? 0),
        totalLosses: Number(stats.shipsLost ?? 0),
        iskDestroyed: Number(stats.iskDestroyed ?? 0),
        iskLost: Number(stats.iskLost ?? 0),
        topKillerName: topChar?.characterName ?? topChar?.name ?? null,
        topKillerKills: Number(topChar?.kills ?? 0),
        topShipName: topShip?.shipName ?? topShip?.name ?? null,
        topShipKills: Number(topShip?.kills ?? 0)
      };
    } catch {
      return null;
    }
  }

  private async fetchZkbBiggest(
    characterId: number,
    kind: 'kills' | 'losses',
    now: number
  ): Promise<{ killId: number | null; shipTypeId: number | null; value: number } | null> {
    const cacheKey = `${characterId}:${kind}`;
    const cached = this.zkbTopCache.get(cacheKey);
    if (cached && now - cached.at < 15 * 60 * 1000) return cached;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(
        `https://zkillboard.com/api/${kind}/characterID/${characterId}/page/1/`,
        {
          headers: { 'User-Agent': 'NewEdenLens/0.6.0' },
          signal: controller.signal
        }
      );
      clearTimeout(timeout);
      if (!res.ok) return null;
      const list = (await res.json()) as Array<{
        killmail_id?: number;
        victim?: { ship_type_id?: number };
        zkb?: { totalValue?: number };
      }>;
      let best = { at: now, killId: null as number | null, shipTypeId: null as number | null, value: 0 };
      for (const km of Array.isArray(list) ? list : []) {
        const val = km.zkb?.totalValue ?? 0;
        if (val > best.value) {
          best = {
            at: now,
            killId: km.killmail_id ?? null,
            shipTypeId: km.victim?.ship_type_id ?? null,
            value: val
          };
        }
      }
      this.zkbTopCache.set(cacheKey, best);
      return best;
    } catch {
      return null;
    }
  }

  private async ensureGlobalPricesSynced(now: number): Promise<void> {
    const latest = this.db.get<{ updated_at: number }>(
      'SELECT updated_at FROM market_global_prices LIMIT 1'
    );
    if (latest && now - latest.updated_at < 60 * 60 * 1000) return;

    const prices = await this.esiClient
      .request<Array<{ type_id: number; average_price?: number; adjusted_price?: number }>>(
        '/markets/prices'
      )
      .catch(() => null);
    if (!prices || prices.length === 0) return;

    this.db.transaction((raw) => {
      const stmt = raw.prepare(
        `INSERT OR REPLACE INTO market_global_prices (type_id, average_price, adjusted_price, updated_at)
         VALUES (?, ?, ?, ?)`
      );
      try {
        for (const p of prices) {
          stmt.run([p.type_id, p.average_price ?? 0, p.adjusted_price ?? 0, now]);
        }
      } finally {
        stmt.free();
      }
    });
  }

  private async resolveCloneLocationNames(
    locationIds: number[],
    characterId: number,
    now: number
  ): Promise<void> {
    const unique = Array.from(new Set(locationIds.filter((id) => id > 0)));
    if (unique.length === 0) return;
    const cached = new Set(
      this.db
        .all<{ location_id: number }>('SELECT location_id FROM location_names_cache')
        .map((r) => r.location_id)
    );
    const missingStations = unique.filter((id) => !cached.has(id) && id >= 60_000_000 && id < 64_000_000);
    if (missingStations.length > 0) {
      const resolved = await this.esiClient
        .request<Array<{ id: number; name: string }>>('/universe/names', {
          method: 'POST',
          body: missingStations
        })
        .catch(() => []);
      for (const r of resolved) {
        this.db.run(
          'INSERT OR REPLACE INTO location_names_cache (location_id, name, updated_at) VALUES (?, ?, ?)',
          [r.id, r.name, now]
        );
      }
    }
    const missingStructures = unique.filter((id) => !cached.has(id) && id >= 1_000_000_000_000);
    for (const sid of missingStructures) {
      const info = await this.esiClient
        .request<{ name?: string }>(`/universe/structures/${sid}`, { characterId })
        .catch(() => null);
      if (info?.name) {
        this.db.run(
          'INSERT OR REPLACE INTO location_names_cache (location_id, name, updated_at) VALUES (?, ?, ?)',
          [sid, info.name, now]
        );
      }
    }
  }

  private async syncCharacterFinanceAndClones(characterId: number): Promise<void> {
    const [wallet, journal, assets, clones, activeShip, activeLoc] = await Promise.all([
      this.esiClient.request<number>(`/characters/${characterId}/wallet`, { characterId }).catch(() => null),
      this.esiClient
        .request<
          Array<{
            id: number;
            date: string;
            ref_type: string;
            amount: number;
            balance?: number;
            first_party_id?: number;
            second_party_id?: number;
            reason?: string;
          }>
        >(`/characters/${characterId}/wallet/journal`, { characterId })
        .catch(() => null),
      this.esiClient
        .requestAllPages<{
          item_id: number;
          type_id: number;
          location_id: number;
          location_type: string;
          location_flag: string;
          quantity: number;
          is_singleton: boolean;
          is_blueprint_copy?: boolean;
        }>(`/characters/${characterId}/assets`, { characterId })
        .catch(() => null),
      this.esiClient
        .request<{
          home_location?: { location_id: number };
          last_clone_jump_date?: string;
          jump_clones?: Array<{
            jump_clone_id: number;
            location_id: number;
            name?: string;
            implants: number[];
          }>;
        }>(`/characters/${characterId}/clones`, { characterId })
        .catch(() => null),
      this.esiClient
        .request<{ ship_item_id: number; ship_name: string; ship_type_id: number }>(
          `/characters/${characterId}/ship`,
          { characterId }
        )
        .catch(() => null),
      this.esiClient
        .request<{ solar_system_id: number; station_id?: number; structure_id?: number }>(
          `/characters/${characterId}/location`,
          { characterId }
        )
        .catch(() => null)
    ]);

    const now = Date.now();
    if (wallet !== null) {
      this.characterRepo.saveWalletSnapshot(characterId, wallet, 0);
    }

    if (journal) {
      this.db.transaction((raw) => {
        const stmt = raw.prepare(
          `INSERT OR IGNORE INTO wallet_journal (
             character_id, journal_id, date, ref_type, amount, balance, first_party_id, second_party_id, reason
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        try {
          for (const j of journal) {
            stmt.run([
              characterId,
              j.id,
              Date.parse(j.date) || now,
              j.ref_type,
              j.amount,
              j.balance ?? null,
              j.first_party_id ?? null,
              j.second_party_id ?? null,
              j.reason ?? ''
            ]);
          }
        } finally {
          stmt.free();
        }
      });
    }

    if (assets) {
      const mergedAssets = [...assets];
      if (
        activeShip?.ship_item_id &&
        !mergedAssets.some((a) => a.item_id === activeShip.ship_item_id)
      ) {
        const locId =
          activeLoc?.station_id ?? activeLoc?.structure_id ?? activeLoc?.solar_system_id ?? 0;
        const locType = activeLoc?.station_id
          ? 'station'
          : activeLoc?.structure_id
            ? 'other'
            : 'solar_system';
        if (locId > 0) {
          mergedAssets.push({
            item_id: activeShip.ship_item_id,
            type_id: activeShip.ship_type_id,
            location_id: locId,
            location_type: locType,
            location_flag: activeLoc?.station_id || activeLoc?.structure_id ? 'Hangar' : 'InSpace',
            quantity: 1,
            is_singleton: true,
            is_blueprint_copy: false
          });
        }
      }

      this.db.transaction((raw) => {
        raw.run('DELETE FROM character_assets WHERE character_id = ?', [characterId]);
        const stmt = raw.prepare(
          `INSERT INTO character_assets (
             character_id, item_id, type_id, location_id, location_type, location_flag, quantity, is_singleton, is_blueprint_copy, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        );
        try {
          for (const a of mergedAssets) {
            stmt.run([
              characterId,
              a.item_id,
              a.type_id,
              a.location_id,
              a.location_type,
              a.location_flag,
              a.quantity,
              a.is_singleton ? 1 : 0,
              a.is_blueprint_copy ? 1 : 0,
              now
            ]);
          }
          if (activeShip?.ship_item_id && activeShip.ship_name) {
            raw.run(
              'INSERT OR REPLACE INTO character_asset_names (character_id, item_id, name) VALUES (?, ?, ?)',
              [characterId, activeShip.ship_item_id, activeShip.ship_name]
            );
          }
        } finally {
          stmt.free();
        }
      });
    }

    if (clones) {
      this.db.run(
        `INSERT INTO character_clones (
           character_id, home_location_id, last_clone_jump_date, active_implants_json, jump_clones_json, updated_at
         ) VALUES (?, ?, ?, '[]', ?, ?)
         ON CONFLICT(character_id) DO UPDATE SET
           home_location_id = excluded.home_location_id,
           last_clone_jump_date = excluded.last_clone_jump_date,
           jump_clones_json = excluded.jump_clones_json,
           updated_at = excluded.updated_at`,
        [
          characterId,
          clones.home_location?.location_id ?? null,
          clones.last_clone_jump_date ? Date.parse(clones.last_clone_jump_date) : null,
          JSON.stringify(
            (clones.jump_clones ?? []).map((jc) => ({
              jumpCloneId: jc.jump_clone_id,
              locationId: jc.location_id,
              name: jc.name ?? `Clone #${jc.jump_clone_id}`,
              implants: jc.implants ?? []
            }))
          ),
          now
        ]
      );
    }
  }

  private async fetchCorpInfo(corpId: number) {
    const cached = this.corpCache.get(corpId);
    if (cached) return cached;
    const raw = await this.esiClient
      .request<{
        name: string;
        ticker: string;
        member_count: number;
        tax_rate: number;
        ceo_id: number;
        date_founded?: string;
        description?: string;
        home_station_id?: number;
        shares?: number;
        alliance_id?: number;
        url?: string;
        war_eligible?: boolean;
      }>(`/corporations/${corpId}/`)
      .catch(() => null);
    if (!raw) return null;
    const info = {
      name: raw.name,
      ticker: raw.ticker,
      memberCount: raw.member_count ?? 0,
      taxRate: raw.tax_rate ?? 0,
      ceoId: raw.ceo_id ?? 0,
      dateFounded: raw.date_founded ?? null,
      description: raw.description ?? '',
      homeStationId: raw.home_station_id ?? null,
      shares: raw.shares ?? null,
      allianceId: raw.alliance_id ?? null,
      url: raw.url ?? null,
      warEligible: Boolean(raw.war_eligible)
    };
    this.corpCache.set(corpId, info);
    return info;
  }

  private async fetchAllianceInfo(allianceId: number) {
    const cached = this.allianceCache.get(allianceId);
    if (cached) return cached;
    const raw = await this.esiClient
      .request<{
        name: string;
        ticker: string;
        executor_corporation_id?: number;
        date_founded?: string;
      }>(`/alliances/${allianceId}/`)
      .catch(() => null);
    if (!raw) return null;
    const info = {
      name: raw.name,
      ticker: raw.ticker,
      executorCorporationId: raw.executor_corporation_id ?? null,
      dateFounded: raw.date_founded ?? null
    };
    this.allianceCache.set(allianceId, info);
    return info;
  }

  async getOrgSummaries(): Promise<OrgSummaryDto[]> {
    const chars = this.characterRepo.listCharacters();
    const results: OrgSummaryDto[] = [];

    await Promise.all(
      chars.map(async (c) => {
        let corpId = c.corporationId;
        let allianceId = c.allianceId;

        if (!corpId) {
          const pub = await this.esiClient
            .request<{ corporation_id?: number; alliance_id?: number }>(
              `/characters/${c.characterId}/`
            )
            .catch(() => null);
          if (pub?.corporation_id) {
            corpId = pub.corporation_id;
            allianceId = pub.alliance_id ?? null;
            this.db.run(
              'UPDATE characters SET corporation_id = ?, alliance_id = ? WHERE character_id = ?',
              [corpId, allianceId, c.characterId]
            );
          }
        }

        const corp = corpId ? await this.fetchCorpInfo(corpId) : null;
        if (!allianceId && corp?.allianceId) allianceId = corp.allianceId;
        const alliance = allianceId ? await this.fetchAllianceInfo(allianceId) : null;

        results.push({
          characterId: c.characterId,
          corporationId: corpId ?? null,
          corporationName: corp?.name ?? null,
          corporationTicker: corp?.ticker ?? null,
          allianceId: allianceId ?? null,
          allianceName: alliance?.name ?? null,
          allianceTicker: alliance?.ticker ?? null
        });
      })
    );

    return results;
  }

  async getCorpAllianceDetail(characterId: number | null): Promise<CorpAllianceDetailDto> {
    this.emitProgress(10, 'Loading corporation & alliance profile...', 'org');
    const chars = this.characterRepo.listCharacters();
    const target =
      (characterId !== null ? chars.find((c) => c.characterId === characterId) : null) ??
      chars.find((c) => c.isMain) ??
      chars[0] ??
      null;

    if (!target) return { corporation: null, alliance: null };

    const pub = await this.esiClient
      .request<{ corporation_id?: number; alliance_id?: number }>(
        `/characters/${target.characterId}/`
      )
      .catch(() => null);

    const corpId = pub?.corporation_id ?? target.corporationId;
    if (!corpId) return { corporation: null, alliance: null };

    const corp = await this.fetchCorpInfo(corpId);
    if (!corp) return { corporation: null, alliance: null };

    const allianceId = pub?.alliance_id ?? corp.allianceId ?? target.allianceId;
    const corpCandidates = [
      target,
      ...chars.filter((c) => c.characterId !== target.characterId && c.corporationId === corpId)
    ];
    const [alliance, ceoRes, walletsRes, allianceCorps] = await Promise.all([
      allianceId ? this.fetchAllianceInfo(allianceId) : Promise.resolve(null),
      corp.ceoId
        ? this.esiClient
            .request<{ name?: string }>(`/characters/${corp.ceoId}/`)
            .catch(() => null)
        : Promise.resolve(null),
      this.fetchCorpWalletsForCandidates(corpId, corpCandidates).then((r) => r?.balances ?? null),
      allianceId
        ? this.esiClient
            .request<number[]>(`/alliances/${allianceId}/corporations/`)
            .catch(() => [])
        : Promise.resolve([])
    ]);

    const execCorp = alliance?.executorCorporationId
      ? await this.fetchCorpInfo(alliance.executorCorporationId)
      : null;

    const execCeoRes = execCorp?.ceoId
      ? await this.esiClient
          .request<{ name?: string }>(`/characters/${execCorp.ceoId}/`)
          .catch(() => null)
      : null;

    // Resolve member corporations of the alliance (up to 40 to keep ESI fast)
    const memberCorpIds = Array.isArray(allianceCorps) ? allianceCorps : [];
    const corpIdsToLoad = memberCorpIds.slice(0, 40);
    if (
      alliance?.executorCorporationId &&
      !corpIdsToLoad.includes(alliance.executorCorporationId)
    ) {
      corpIdsToLoad.unshift(alliance.executorCorporationId);
    }

    const memberCorporations: Array<{
      corporationId: number;
      name: string;
      ticker: string;
      memberCount: number;
      ceoName: string;
      isExecutor: boolean;
    }> = [];

    for (let i = 0; i < corpIdsToLoad.length; i += 10) {
      const batch = corpIdsToLoad.slice(i, i + 10);
      const loadedCount = Math.min(i + batch.length, corpIdsToLoad.length);
      const pct = 20 + Math.round((loadedCount / Math.max(1, corpIdsToLoad.length)) * 62);
      this.emitProgress(
        pct,
        `Loading alliance member corporations (${loadedCount}/${corpIdsToLoad.length})...`,
        'org'
      );
      await Promise.all(
        batch.map(async (mcId) => {
          const mc = await this.fetchCorpInfo(mcId);
          if (!mc) return;
          const mcCeo = mc.ceoId
            ? await this.esiClient
                .request<{ name?: string }>(`/characters/${mc.ceoId}/`)
                .catch(() => null)
            : null;
          memberCorporations.push({
            corporationId: mcId,
            name: mc.name,
            ticker: mc.ticker,
            memberCount: mc.memberCount,
            ceoName: mcCeo?.name ?? `Pilot #${mc.ceoId}`,
            isExecutor: mcId === alliance?.executorCorporationId
          });
        })
      );
    }

    memberCorporations.sort((a, b) => {
      if (a.isExecutor !== b.isExecutor) return a.isExecutor ? -1 : 1;
      return b.memberCount - a.memberCount;
    });

    const totalMembers = memberCorporations.reduce((s, m) => s + m.memberCount, 0);

    let homeStationName: string | null = null;
    if (corp.homeStationId) {
      const st = await this.esiClient
        .request<{ name?: string }>(`/universe/stations/${corp.homeStationId}/`)
        .catch(() => null);
      homeStationName = st?.name ?? `Station #${corp.homeStationId}`;
    }

    this.emitProgress(88, 'Fetching corporation & alliance killboard stats...', 'org');
    const [corpCombat, allianceCombat] = await Promise.all([
      this.fetchZkbOrgStats('corporationID', corpId, Date.now()),
      allianceId ? this.fetchZkbOrgStats('allianceID', allianceId, Date.now()) : Promise.resolve(null)
    ]);

    this.emitProgress(100, 'Complete', 'org');
    return {
      corporation: {
        corporationId: corpId,
        name: corp.name,
        ticker: corp.ticker,
        memberCount: corp.memberCount,
        taxRate: corp.taxRate,
        ceoId: corp.ceoId,
        ceoName: ceoRes?.name ?? `Pilot #${corp.ceoId}`,
        dateFounded: corp.dateFounded,
        description: corp.description,
        homeStationId: corp.homeStationId,
        homeStationName,
        shares: corp.shares,
        allianceId: allianceId ?? null,
        allianceName: alliance?.name ?? null,
        url: corp.url,
        warEligible: corp.warEligible,
        wallets: Array.isArray(walletsRes) ? walletsRes : undefined,
        combatStats: corpCombat
      },
      alliance:
        alliance && allianceId
          ? {
              allianceId,
              name: alliance.name,
              ticker: alliance.ticker,
              executorCorporationId: alliance.executorCorporationId,
              executorCorpName: execCorp?.name ?? null,
              executorCeoId: execCorp?.ceoId ?? null,
              executorCeoName: execCeoRes?.name ?? (execCorp?.ceoId ? `Pilot #${execCorp.ceoId}` : null),
              dateFounded: alliance.dateFounded,
              memberCorporationsCount: memberCorpIds.length,
              totalMembers,
              combatStats: allianceCombat,
              memberCorporations
            }
          : null
    };
  }

  private async fetchCorpWalletsForCandidates(
    corpId: number,
    candidates: CharacterRecord[]
  ): Promise<{ characterId: number; balances: Array<{ division: number; balance: number }> } | null> {
    if (!isPlayerCorporationId(corpId) || candidates.length === 0) {
      return null;
    }

    const { character, fallbackCandidates } = await findFirstCharacterWithCorpRoles(
      this.esiClient,
      candidates,
      CORP_WALLET_SCOPE,
      CORP_WALLET_ROLES
    );

    const orderedToTry = character ? [character] : fallbackCandidates;
    for (const candidate of orderedToTry) {
      const balances = await this.esiClient
        .request<Array<{ division: number; balance: number }>>(`/corporations/${corpId}/wallets/`, {
          characterId: candidate.characterId
        })
        .catch(() => null);
      if (Array.isArray(balances)) {
        return { characterId: candidate.characterId, balances };
      }
    }

    return null;
  }

  private async groupCharactersByCorporation(): Promise<Map<number, CharacterRecord[]>> {
    const chars = this.characterRepo.listCharacters();
    const byCorp = new Map<number, CharacterRecord[]>();

    for (const c of chars) {
      let corpId = c.corporationId;
      if (!corpId) {
        const pub = await this.esiClient
          .request<{ corporation_id?: number; alliance_id?: number }>(
            `/characters/${c.characterId}/`
          )
          .catch(() => null);
        if (pub?.corporation_id) {
          corpId = pub.corporation_id;
          this.db.run(
            'UPDATE characters SET corporation_id = ?, alliance_id = ? WHERE character_id = ?',
            [corpId, pub.alliance_id ?? null, c.characterId]
          );
        }
      }
      if (!corpId) continue;
      const list = byCorp.get(corpId) ?? [];
      list.push({ ...c, corporationId: corpId });
      byCorp.set(corpId, list);
    }

    return byCorp;
  }

  async listAccessibleCorpWallets(): Promise<AccessibleCorpWalletDto[]> {
    const byCorp = await this.groupCharactersByCorporation();
    const results: AccessibleCorpWalletDto[] = [];

    await Promise.all(
      Array.from(byCorp.entries()).map(async ([corpId, corpChars]) => {
        if (!isPlayerCorporationId(corpId)) return;
        const walletRes = await this.fetchCorpWalletsForCandidates(corpId, corpChars);
        if (!walletRes) return;
        const corp = await this.fetchCorpInfo(corpId);
        results.push({
          corporationId: corpId,
          corporationName: corp?.name ?? `Corp #${corpId}`,
          characterId: walletRes.characterId,
          balances: walletRes.balances
        });
      })
    );

    return results.sort((a, b) =>
      a.corporationName.localeCompare(b.corporationName, undefined, { sensitivity: 'base' })
    );
  }

  async getCorpWalletDivisionJournal(
    corporationId: number,
    characterId: number,
    division: number
  ): Promise<CorpWalletDivisionJournalDto> {
    if (!isPlayerCorporationId(corporationId) || division < 1 || division > 7) {
      return { balances: [], journal: [], accessDenied: true };
    }

    const character = this.characterRepo
      .listCharacters()
      .find((c) => c.characterId === characterId);
    if (!character || !character.scopes.includes(CORP_WALLET_SCOPE)) {
      return { balances: [], journal: [], accessDenied: true };
    }

    const roleStatus = await checkCharacterCorpRoles(
      this.esiClient,
      characterId,
      CORP_WALLET_ROLES,
      character.scopes
    );
    if (roleStatus === 'denied') {
      return { balances: [], journal: [], accessDenied: true };
    }

    try {
      const [balRes, jrRes] = await Promise.all([
        this.esiClient.request<Array<{ division: number; balance: number }>>(
          `/corporations/${corporationId}/wallets/`,
          { characterId }
        ),
        this.esiClient.request<CorpWalletJournalEntryDto[]>(
          `/corporations/${corporationId}/wallets/${division}/journal/`,
          { characterId }
        )
      ]);
      return {
        balances: Array.isArray(balRes) ? balRes : [],
        journal: Array.isArray(jrRes) ? jrRes : []
      };
    } catch (err) {
      if (isEsiForbiddenError(err)) {
        return { balances: [], journal: [], accessDenied: true };
      }
      return {
        balances: [],
        journal: [],
        error: err instanceof Error ? err.message : 'Failed to load corporation wallet.'
      };
    }
  }

  async getAllCorporations(): Promise<Array<NonNullable<CorpAllianceDetailDto['corporation']>>> {
    this.emitProgress(15, 'Resolving linked corporations...', 'org');
    const charsByCorp = await this.groupCharactersByCorporation();

    const out: Array<NonNullable<CorpAllianceDetailDto['corporation']>> = [];
    let corpsDone = 0;
    await Promise.all(
      Array.from(charsByCorp.entries()).map(async ([corpId, corpChars]) => {
        const corp = await this.fetchCorpInfo(corpId);
        if (!corp) {
          corpsDone += 1;
          return;
        }
        const [ceoRes, walletRes, combatStats] = await Promise.all([
          corp.ceoId
            ? this.esiClient
                .request<{ name?: string }>(`/characters/${corp.ceoId}/`)
                .catch(() => null)
            : Promise.resolve(null),
          this.fetchCorpWalletsForCandidates(corpId, corpChars),
          this.fetchZkbOrgStats('corporationID', corpId, Date.now())
        ]);
        const walletsRes = walletRes?.balances ?? null;
        let homeStationName: string | null = null;
        if (corp.homeStationId) {
          const st = await this.esiClient
            .request<{ name?: string }>(`/universe/stations/${corp.homeStationId}/`)
            .catch(() => null);
          homeStationName = st?.name ?? `Station #${corp.homeStationId}`;
        }
        out.push({
          corporationId: corpId,
          name: corp.name,
          ticker: corp.ticker,
          memberCount: corp.memberCount,
          taxRate: corp.taxRate,
          ceoId: corp.ceoId,
          ceoName: ceoRes?.name ?? `Pilot #${corp.ceoId}`,
          dateFounded: corp.dateFounded,
          description: corp.description,
          homeStationId: corp.homeStationId,
          homeStationName,
          shares: corp.shares,
          allianceId: corp.allianceId,
          url: corp.url,
          warEligible: corp.warEligible,
          wallets: Array.isArray(walletsRes) && walletsRes.length > 0 ? walletsRes : undefined,
          pilots: corpChars.map((c) => c.characterName),
          combatStats
        });
        corpsDone += 1;
        const pct = 25 + Math.round((corpsDone / Math.max(1, charsByCorp.size)) * 67);
        this.emitProgress(pct, `Loading corporation details (${corpsDone}/${charsByCorp.size})...`, 'org');
      })
    );

    this.emitProgress(100, 'Complete', 'org');
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }
}

