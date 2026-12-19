import type { ParsedDScanEntry } from '@shared/types/clipboard';
import type {
  DScanGroupSummary,
  LocalPilotIntelDto,
  ManualStandingRow
} from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { EsiClient } from './esi-client';

const CAPITAL_GROUPS = new Set([
  'Carrier',
  'Dreadnought',
  'Lancer Dreadnought',
  'Force Auxiliary',
  'Supercarrier',
  'Titan',
  'Jump Freighter',
  'Capital Industrial Ship'
]);
const LOGI_GROUPS = new Set(['Logistics', 'Logistics Frigate']);
const RECON_CYNO_GROUPS = new Set([
  'Force Recon Ship',
  'Combat Recon Ship',
  'Black Ops',
  'Covert Ops',
  'Stealth Bomber'
]);
const TACKLE_GROUPS = new Set([
  'Interceptor',
  'Interdictor',
  'Heavy Interdiction Cruiser'
]);

function chunkArray<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

const COMMAND_GROUPS = new Set(['Command Ship', 'Command Destroyer', 'Flag Cruiser']);
const T3_GROUPS = new Set(['Strategic Cruiser', 'Tactical Destroyer']);
const BATTLESHIP_GROUPS = new Set(['Battleship', 'Marauder']);
const BATTLECRUISER_GROUPS = new Set(['Battlecruiser', 'Attack Battlecruiser', 'Combat Battlecruiser']);
const CRUISER_GROUPS = new Set(['Cruiser', 'Heavy Assault Cruiser']);
const DESTROYER_GROUPS = new Set(['Destroyer']);
const FRIGATE_GROUPS = new Set(['Frigate', 'Assault Frigate', 'Electronic Attack Ship', 'Corvette', 'Shuttle']);
const MINING_GROUPS = new Set(['Mining Barge', 'Exhumer', 'Expedition Frigate', 'Industrial Command Ship']);
const HAULER_GROUPS = new Set(['Hauler', 'Industrial', 'Blockade Runner', 'Deep Space Transport', 'Freighter']);

function classifyThreatTag(groupName: string, categoryId: number | null): DScanGroupSummary['threatTag'] {
  if (CAPITAL_GROUPS.has(groupName)) return 'CAPITAL';
  if (RECON_CYNO_GROUPS.has(groupName)) return 'RECON/CYNO';
  if (LOGI_GROUPS.has(groupName)) return 'LOGI';
  if (TACKLE_GROUPS.has(groupName)) return 'TACKLE';
  if (COMMAND_GROUPS.has(groupName)) return 'COMMAND';
  if (T3_GROUPS.has(groupName)) return 'T3 CRUISER';
  if (BATTLESHIP_GROUPS.has(groupName)) return 'BATTLESHIP';
  if (BATTLECRUISER_GROUPS.has(groupName)) return 'BATTLECRUISER';
  if (CRUISER_GROUPS.has(groupName)) return 'CRUISER';
  if (DESTROYER_GROUPS.has(groupName)) return 'DESTROYER';
  if (FRIGATE_GROUPS.has(groupName)) return 'FRIGATE';
  if (MINING_GROUPS.has(groupName)) return 'MINING';
  if (HAULER_GROUPS.has(groupName)) return 'HAULER';
  if (categoryId === 18) return 'DRONE';
  if (categoryId === 65 || categoryId === 22 || categoryId === 23 || categoryId === 40) return 'STRUCTURE';
  if (categoryId === 6) return 'COMBAT';
  return 'OTHER';
}

export class IntelService {
  private zkbCharCache = new Map<
    number,
    {
      fetchedAt: number;
      stats: { dangerRatio?: number; shipsDestroyed?: number; shipsLost?: number; soloKills?: number };
    }
  >();
  private zkbTrickleQueue: number[] = [];
  private zkbTrickleTimer: ReturnType<typeof setInterval> | null = null;
  private onPilotStatsUpdatedCb:
    | ((payload: { characterId: number; dangerRatio: number | null; shipsDestroyed: number | null }) => void)
    | null = null;

  setOnPilotStatsUpdated(
    cb: (payload: { characterId: number; dangerRatio: number | null; shipsDestroyed: number | null }) => void
  ): void {
    this.onPilotStatsUpdatedCb = cb;
  }

  private async fetchZkbCharStats(cid: number): Promise<{
    dangerRatio?: number;
    shipsDestroyed?: number;
    shipsLost?: number;
    soloKills?: number;
  } | null> {
    try {
      const res = await fetch(`https://zkillboard.com/api/stats/characterID/${cid}/`, {
        headers: { 'User-Agent': 'NewEdenLens/0.1.0', Accept: 'application/json' }
      });
      if (!res.ok) return null;
      const json = (await res.json()) as {
        dangerRatio?: number;
        shipsDestroyed?: number;
        shipsLost?: number;
        soloKills?: number;
      };
      this.zkbCharCache.set(cid, { fetchedAt: Date.now(), stats: json });
      return json;
    } catch {
      return null;
    }
  }

  private enqueueZkbTrickle(ids: number[]): void {
    const existing = new Set(this.zkbTrickleQueue);
    for (const id of ids) {
      if (!existing.has(id)) {
        this.zkbTrickleQueue.push(id);
        existing.add(id);
      }
    }
    if (this.zkbTrickleTimer || this.zkbTrickleQueue.length === 0) return;
    this.zkbTrickleTimer = setInterval(async () => {
      const nextId = this.zkbTrickleQueue.shift();
      if (nextId === undefined) {
        if (this.zkbTrickleTimer) {
          clearInterval(this.zkbTrickleTimer);
          this.zkbTrickleTimer = null;
        }
        return;
      }
      const stats = await this.fetchZkbCharStats(nextId);
      if (stats && this.onPilotStatsUpdatedCb) {
        this.onPilotStatsUpdatedCb({
          characterId: nextId,
          dangerRatio: typeof stats.dangerRatio === 'number' ? stats.dangerRatio : null,
          shipsDestroyed: typeof stats.shipsDestroyed === 'number' ? stats.shipsDestroyed : null
        });
      }
    }, 600);
  }
  private esiStandingsCache = new Map<
    number,
    { map: Map<number, { standing: number; source: string }>; fetchedAt: number }
  >();

  constructor(
    private readonly db: LocalDatabase,
    private readonly esiClient: EsiClient
  ) {}

  invalidateStandingsCache(): void {
    this.esiStandingsCache.clear();
  }

  analyzeDScan(entries: ParsedDScanEntry[]): DScanGroupSummary[] {
    const groupsMap = new Map<string, DScanGroupSummary>();

    for (const entry of entries) {
      const row = entry.typeId
        ? this.db.get<{
            type_id: number;
            type_name: string;
            group_name: string | null;
            category_id: number | null;
            category_name: string | null;
          }>(
            `SELECT t.type_id, t.type_name, g.group_name, g.category_id, c.category_name
             FROM sde_inv_types t
             LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
             LEFT JOIN sde_inv_categories c ON c.category_id = g.category_id
             WHERE t.type_id = ?`,
            [entry.typeId]
          )
        : this.db.get<{
            type_id: number;
            type_name: string;
            group_name: string | null;
            category_id: number | null;
            category_name: string | null;
          }>(
            `SELECT t.type_id, t.type_name, g.group_name, g.category_id, c.category_name
             FROM sde_inv_types t
             LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
             LEFT JOIN sde_inv_categories c ON c.category_id = g.category_id
             WHERE LOWER(t.type_name) = LOWER(?)`,
            [entry.typeName]
          );

      const groupName = row?.group_name ?? 'Unknown';
      const categoryName = row?.category_name ?? 'Unknown';
      const threatTag = classifyThreatTag(groupName, row?.category_id ?? null);

      let group = groupsMap.get(groupName);
      if (!group) {
        group = { groupName, categoryName, threatTag, count: 0, items: [] };
        groupsMap.set(groupName, group);
      }

      group.count += 1;
      const existingItem = group.items.find(
        (i) => i.typeName === (row?.type_name ?? entry.typeName) && i.name === entry.name
      );
      if (existingItem) {
        existingItem.count += 1;
      } else {
        group.items.push({
          typeId: row?.type_id ?? entry.typeId ?? null,
          typeName: row?.type_name ?? entry.typeName,
          name: entry.name,
          distanceRaw: entry.distanceRaw,
          count: 1
        });
      }
    }

    const orderPriority: Record<DScanGroupSummary['threatTag'], number> = {
      CAPITAL: 0,
      'RECON/CYNO': 1,
      LOGI: 2,
      TACKLE: 3,
      COMMAND: 4,
      'T3 CRUISER': 5,
      BATTLESHIP: 6,
      BATTLECRUISER: 7,
      CRUISER: 8,
      DESTROYER: 9,
      FRIGATE: 10,
      COMBAT: 11,
      MINING: 12,
      HAULER: 13,
      STRUCTURE: 14,
      DRONE: 15,
      OTHER: 16
    };

    return Array.from(groupsMap.values()).sort(
      (a, b) => orderPriority[a.threatTag] - orderPriority[b.threatTag] || b.count - a.count
    );
  }

  async analyzeLocalPilots(
    pilotNames: string[],
    activeCharacterId: number | null = null
  ): Promise<LocalPilotIntelDto[]> {
    const uniqueNames = Array.from(new Set(pilotNames.map((n) => n.trim()).filter(Boolean)));
    if (uniqueNames.length === 0) return [];

    // 1. Resolve character IDs via ESI POST /universe/ids (chunked in batches of 200)
    const idChars: Array<{ id: number; name: string }> = [];
    for (const batch of chunkArray(uniqueNames, 200)) {
      const idsRes = await this.esiClient
        .request<{ characters?: Array<{ id: number; name: string }> }>('/universe/ids', {
          method: 'POST',
          body: batch
        })
        .catch(() => ({ characters: [] as Array<{ id: number; name: string }> }));
      if (idsRes.characters) idChars.push(...idsRes.characters);
    }

    const charIdByName = new Map(
      idChars.map((c) => [c.name.toLowerCase(), { id: c.id, name: c.name }])
    );

    const charIds = Array.from(charIdByName.values()).map((c) => c.id);

    // 2. Bulk fetch affiliations (/characters/affiliation) in batches of 200
    const affiliations: Array<{
      character_id: number;
      corporation_id: number;
      alliance_id?: number;
    }> = [];
    for (const batch of chunkArray(charIds, 200)) {
      const res = await this.esiClient
        .request<
          Array<{
            character_id: number;
            corporation_id: number;
            alliance_id?: number;
          }>
        >('/characters/affiliation', { method: 'POST', body: batch })
        .catch(() => []);
      affiliations.push(...res);
    }

    const affById = new Map(affiliations.map((a) => [a.character_id, a]));

    // 3. Resolve corp & alliance names via POST /universe/names
    const orgIds = Array.from(
      new Set(
        affiliations.flatMap((a) => [
          a.corporation_id,
          ...(a.alliance_id ? [a.alliance_id] : [])
        ])
      )
    );
    const orgNamesRes =
      orgIds.length > 0
        ? await this.esiClient
            .request<Array<{ id: number; name: string }>>('/universe/names', {
              method: 'POST',
              body: orgIds
            })
            .catch(() => [])
        : [];
    const orgNameMap = new Map(orgNamesRes.map((o) => [o.id, o.name]));

    // 4. Load Standings (Character / Corporation / Alliance from ESI across all registered characters, cached 5 minutes + Manual from SQLite)
    const cacheKey = activeCharacterId ?? 0;
    let standingByContactId = new Map<number, { standing: number; source: string }>();
    const cached = this.esiStandingsCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < 300_000) {
      standingByContactId = cached.map;
    } else {
      const registeredChars = this.db.all<{
        character_id: number;
        character_name: string;
        corporation_id: number | null;
        alliance_id: number | null;
        scopes: string;
      }>('SELECT character_id, character_name, corporation_id, alliance_id, scopes FROM characters');

      // Order so activeCharacterId is processed last (giving it highest priority on conflicts)
      const orderedChars = [...registeredChars].sort((a, b) => {
        if (a.character_id === activeCharacterId) return 1;
        if (b.character_id === activeCharacterId) return -1;
        return 0;
      });
      if (activeCharacterId !== null && !orderedChars.some((c) => c.character_id === activeCharacterId)) {
        orderedChars.push({
          character_id: activeCharacterId,
          character_name: `Pilot #${activeCharacterId}`,
          corporation_id: null,
          alliance_id: null,
          scopes: ''
        });
      }

      const charInfos = await Promise.all(
        orderedChars.map(async (c) => {
          const info = await this.esiClient
            .request<{ name?: string; corporation_id: number; alliance_id?: number }>(
              `/characters/${c.character_id}`
            )
            .catch(() => null);
          return {
            characterId: c.character_id,
            characterName: info?.name ?? c.character_name ?? `Pilot #${c.character_id}`,
            corporationId: info?.corporation_id ?? c.corporation_id ?? null,
            allianceId: info?.alliance_id ?? c.alliance_id ?? null,
            scopes: (c.scopes ?? '').split(' ').filter(Boolean)
          };
        })
      );

      const orgIdsToName = Array.from(
        new Set(
          charInfos.flatMap((ci) =>
            [ci.corporationId, ci.allianceId].filter((id): id is number => id !== null && id > 0)
          )
        )
      );
      const setterNamesRes =
        orgIdsToName.length > 0
          ? await this.esiClient
              .request<Array<{ id: number; name: string }>>('/universe/names', {
                method: 'POST',
                body: orgIdsToName
              })
              .catch(() => [])
          : [];
      const setterNameMap = new Map(setterNamesRes.map((x) => [x.id, x.name]));

      const corpCandidates = new Map<number, number[]>();
      const allianceCandidates = new Map<number, number[]>();
      const addCandidate = (map: Map<number, number[]>, orgId: number, cid: number, hasScope: boolean) => {
        const list = map.get(orgId) ?? [];
        if (hasScope) {
          list.unshift(cid);
        } else {
          list.push(cid);
        }
        map.set(orgId, list);
      };
      for (const ci of charInfos) {
        if (ci.corporationId) {
          const hasCorpScope = ci.scopes.includes('esi-corporations.read_contacts.v1');
          if (hasCorpScope || ci.scopes.length === 0) {
            addCandidate(corpCandidates, ci.corporationId, ci.characterId, hasCorpScope);
          }
        }
        if (ci.allianceId) {
          const hasAllyScope = ci.scopes.includes('esi-alliances.read_contacts.v1');
          if (hasAllyScope || ci.scopes.length === 0) {
            addCandidate(allianceCandidates, ci.allianceId, ci.characterId, hasAllyScope);
          }
        }
      }

      const fetchOrgContacts = async (
        endpoint: string,
        candidates: number[]
      ): Promise<Array<{ contact_id: number; standing: number }>> => {
        for (const cid of candidates) {
          const res = await this.esiClient
            .request<Array<{ contact_id: number; standing: number }>>(endpoint, {
              characterId: cid
            })
            .catch(() => null);
          if (Array.isArray(res)) return res;
        }
        return [];
      };

      const corpContactsPromises = new Map<number, Promise<Array<{ contact_id: number; standing: number }>>>();
      const allianceContactsPromises = new Map<number, Promise<Array<{ contact_id: number; standing: number }>>>();

      const getCorpContacts = (corpId: number | null): Promise<Array<{ contact_id: number; standing: number }>> => {
        if (!corpId) return Promise.resolve([]);
        const candidates = corpCandidates.get(corpId) ?? [];
        if (candidates.length === 0) return Promise.resolve([]);
        let pending = corpContactsPromises.get(corpId);
        if (!pending) {
          pending = fetchOrgContacts(`/corporations/${corpId}/contacts`, candidates);
          corpContactsPromises.set(corpId, pending);
        }
        return pending;
      };

      const getAllianceContacts = (
        allianceId: number | null
      ): Promise<Array<{ contact_id: number; standing: number }>> => {
        if (!allianceId) return Promise.resolve([]);
        const candidates = allianceCandidates.get(allianceId) ?? [];
        if (candidates.length === 0) return Promise.resolve([]);
        let pending = allianceContactsPromises.get(allianceId);
        if (!pending) {
          pending = fetchOrgContacts(`/alliances/${allianceId}/contacts`, candidates);
          allianceContactsPromises.set(allianceId, pending);
        }
        return pending;
      };

      const charContactsList = await Promise.all(
        charInfos.map(async (ci) => {
          const canReadCharContacts =
            ci.scopes.length === 0 || ci.scopes.includes('esi-characters.read_contacts.v1');
          const [charContacts, corpContacts, allianceContacts] = await Promise.all([
            canReadCharContacts
              ? this.esiClient
                  .request<Array<{ contact_id: number; standing: number }>>(
                    `/characters/${ci.characterId}/contacts`,
                    { characterId: ci.characterId }
                  )
                  .catch(() => [])
              : Promise.resolve([]),
            getCorpContacts(ci.corporationId),
            getAllianceContacts(ci.allianceId)
          ]);
          return { ci, charContacts, corpContacts, allianceContacts };
        })
      );

      for (const { ci, charContacts, corpContacts, allianceContacts } of charContactsList) {
        const pilotLabel = `Pilot: ${ci.characterName}`;
        const corpLabel = ci.corporationId
          ? `Corp: ${setterNameMap.get(ci.corporationId) ?? `#${ci.corporationId}`}`
          : 'Corp';
        const allianceLabel = ci.allianceId
          ? `Alliance: ${setterNameMap.get(ci.allianceId) ?? `#${ci.allianceId}`}`
          : 'Alliance';

        for (const c of allianceContacts) {
          standingByContactId.set(c.contact_id, { standing: c.standing, source: allianceLabel });
        }
        for (const c of corpContacts) {
          standingByContactId.set(c.contact_id, { standing: c.standing, source: corpLabel });
        }
        for (const c of charContacts) {
          standingByContactId.set(c.contact_id, { standing: c.standing, source: pilotLabel });
        }
      }

      this.esiStandingsCache.set(cacheKey, {
        map: standingByContactId,
        fetchedAt: Date.now()
      });
    }

    const manualRows = this.listManualStandings();
    const manualByName = new Map(manualRows.map((m) => [m.targetName.trim().toLowerCase(), m]));

    // 5. Check zKillboard public stats (cache + immediate 15 + background trickle)
    const zkbStatsMap = new Map<
      number,
      { dangerRatio?: number; shipsDestroyed?: number; shipsLost?: number; soloKills?: number }
    >();
    const nowMs = Date.now();
    const uncachedIds: number[] = [];
    for (const cid of charIds) {
      const cached = this.zkbCharCache.get(cid);
      if (cached && nowMs - cached.fetchedAt < 6 * 60 * 60 * 1000) {
        zkbStatsMap.set(cid, cached.stats);
      } else {
        uncachedIds.push(cid);
      }
    }

    const zkbTargets = uncachedIds.slice(0, 15);
    await Promise.all(
      zkbTargets.map(async (cid) => {
        const stats = await this.fetchZkbCharStats(cid);
        if (stats) zkbStatsMap.set(cid, stats);
      })
    );

    const trickleTargets = uncachedIds.slice(15);
    if (trickleTargets.length > 0) {
      this.enqueueZkbTrickle(trickleTargets);
    }

    const results: LocalPilotIntelDto[] = uniqueNames.map((rawName) => {
      const matched = charIdByName.get(rawName.toLowerCase());
      const aff = matched ? affById.get(matched.id) : undefined;
      const corpName = aff ? (orgNameMap.get(aff.corporation_id) ?? null) : null;
      const allianceName = aff?.alliance_id ? (orgNameMap.get(aff.alliance_id) ?? null) : null;

      // Resolve standing priority: Manual (exact pilot/corp/alliance) > Character > Corp > Alliance
      const manualMatch =
        manualByName.get(rawName.toLowerCase()) ??
        (corpName ? manualByName.get(corpName.toLowerCase()) : undefined) ??
        (allianceName ? manualByName.get(allianceName.toLowerCase()) : undefined);

      const esiStanding = matched
        ? (standingByContactId.get(matched.id) ??
            (aff?.corporation_id ? standingByContactId.get(aff.corporation_id) : undefined) ??
            (aff?.alliance_id ? standingByContactId.get(aff.alliance_id) : undefined))
        : undefined;

      const standing = manualMatch ? manualMatch.standing : (esiStanding?.standing ?? null);
      const standingSource = manualMatch
        ? `In-App: ${manualMatch.sourceLabel || 'Manual'}`
        : (esiStanding?.source ?? null);

      if (!matched) {
        return {
          name: rawName,
          characterId: null,
          corporationId: null,
          corporationName: null,
          allianceId: null,
          allianceName: null,
          securityStatus: null,
          dangerRatio: null,
          shipsDestroyed: null,
          shipsLost: null,
          standing,
          standingSource,
          threatBadges: []
        };
      }

      const zkb = zkbStatsMap.get(matched.id);
      const badges: string[] = [];

      const dangerRatio = zkb?.dangerRatio ?? null;
      const shipsDestroyed = zkb?.shipsDestroyed ?? null;
      const shipsLost = zkb?.shipsLost ?? null;

      if (dangerRatio !== null && dangerRatio >= 75) badges.push('HIGH DANGER');
      if ((zkb?.soloKills ?? 0) >= 25) badges.push('SOLO HUNTER');
      if (shipsDestroyed !== null && shipsDestroyed >= 500) badges.push('VETERAN PVPER');
      if (shipsDestroyed !== null && shipsLost !== null && shipsDestroyed > 30 && shipsLost < 10) {
        badges.push('POTENTIAL CYNO/ALT');
      }

      return {
        name: matched.name,
        characterId: matched.id,
        corporationId: aff?.corporation_id ?? null,
        corporationName: corpName,
        allianceId: aff?.alliance_id ?? null,
        allianceName,
        securityStatus: null,
        dangerRatio,
        shipsDestroyed,
        shipsLost,
        standing,
        standingSource,
        threatBadges: badges
      };
    });

    const getTier = (s: number | null): number => {
      if (s !== null && s <= -10) return 0; // 1. standing -10
      if (s !== null && s <= -5) return 1;  // 2. standing -5 (or <= -5)
      if (s !== null && s < 0) return 2;    // 3. standing < 0
      if (s === null || s === 0) return 3;  // 4. neutral -> Danger Level
      return 4;                             // 5. standing > 0
    };

    return results.sort((a, b) => {
      const ta = getTier(a.standing);
      const tb = getTier(b.standing);
      if (ta !== tb) return ta - tb;
      if (ta <= 2 && a.standing !== b.standing) {
        return (a.standing ?? 0) - (b.standing ?? 0);
      }
      if (ta === 4 && a.standing !== b.standing) {
        return (a.standing ?? 0) - (b.standing ?? 0);
      }
      return (b.dangerRatio ?? -1) - (a.dangerRatio ?? -1);
    });
  }

  listManualStandings(): ManualStandingRow[] {
    const rows = this.db.all<{
      id: number;
      target_name: string;
      standing: number;
      source_label: string;
      notes: string;
      updated_at: number;
    }>('SELECT * FROM manual_standings ORDER BY standing ASC, target_name ASC');

    return rows.map((r) => ({
      id: r.id,
      targetName: r.target_name,
      standing: r.standing,
      sourceLabel: r.source_label,
      notes: r.notes,
      updatedAt: r.updated_at
    }));
  }

  upsertManualStanding(input: {
    targetName: string;
    standing: number;
    sourceLabel: string;
    notes?: string;
  }): ManualStandingRow[] {
    this.db.run(
      `INSERT INTO manual_standings (target_name, standing, source_label, notes, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(target_name) DO UPDATE SET
         standing = excluded.standing,
         source_label = excluded.source_label,
         notes = excluded.notes,
         updated_at = excluded.updated_at`,
      [input.targetName.trim(), input.standing, input.sourceLabel, input.notes ?? '', Date.now()]
    );
    return this.listManualStandings();
  }

  deleteManualStanding(id: number): ManualStandingRow[] {
    this.db.run('DELETE FROM manual_standings WHERE id = ?', [id]);
    return this.listManualStandings();
  }
}

