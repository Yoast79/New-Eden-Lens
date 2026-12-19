import { BrowserWindow } from 'electron';
import type {
  CommunicationDto,
  MailDetailDto,
  MailHeaderDto,
  MailRecipientDto,
  MailSummaryDto
} from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import type { EsiClient } from './esi-client';

interface EsiNotification {
  notification_id: number;
  sender_id: number;
  sender_type: 'character' | 'corporation' | 'alliance' | 'faction' | 'other';
  text?: string;
  timestamp: string;
  type: string;
  is_read?: boolean;
}

function formatNotificationType(rawType: string): string {
  return rawType
    .replace(/Msg\d*$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
}

const ENTITY_ID_KEYS = new Set([
  'owner_id', 'ownerid', 'character_id', 'charid', 'corporation_id', 'corpid',
  'alliance_id', 'allianceid', 'victim_id', 'victimid', 'aggressor_id', 'aggressorid',
  'aggressorcorpid', 'aggressorallianceid', 'issuer_id', 'issuerid', 'acceptor_id',
  'acceptorid', 'invokingcharid', 'sender_id', 'senderid', 'target_id', 'targetid',
  'againstid', 'declaredbyid', 'location_id', 'locationid', 'station_id', 'stationid',
  'faction_id', 'factionid', 'region_id', 'regionid', 'constellation_id', 'constellationid',
  'winner_id', 'winnerid', 'creator_id', 'creatorid'
]);

const TYPE_ID_KEYS = new Set([
  'type_id', 'typeid', 'ship_type_id', 'shiptypeid', 'module_type_id', 'ammo_type_id'
]);

const SYSTEM_ID_KEYS = new Set([
  'solar_system_id', 'solarsystemid', 'system_id', 'systemid'
]);

const STRUCTURE_ID_KEYS = new Set(['structure_id', 'structureid']);

const ISK_KEYS = new Set([
  'ticket_price', 'ticketprice', 'amount', 'isk', 'payout', 'cost', 'price', 'bounty',
  'tax', 'reward', 'collateral', 'total'
]);

function normalizeKeyLabel(rawKey: string): string {
  const spaced = rawKey
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = spaced.toLowerCase();
  if (lower === 'type id' || lower === 'typeid') return 'Item';
  if (lower === 'location id' || lower === 'locationid') return 'Location';
  if (lower === 'owner id' || lower === 'ownerid') return 'Owner';
  if (lower === 'solar system id' || lower === 'solarsystemid' || lower === 'system id') {
    return 'Solar System';
  }
  if (lower === 'corporation id' || lower === 'corp id') return 'Corporation';
  if (lower === 'alliance id') return 'Alliance';
  if (lower === 'character id' || lower === 'char id') return 'Pilot';
  if (lower === 'station id') return 'Station';
  if (lower === 'structure id') return 'Structure';
  if (lower === 'raffle id') return 'Raffle ID';
  return spaced.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function formatNotificationText(
  text: string | undefined,
  resolveId: (keyNorm: string, id: number) => string | null
): string {
  if (!text) return 'No additional details.';
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  // Handle YAML list-of-lists used by NPCStandingsLost / NPCStandingsGained:
  // - - <entityId>
  // - <senderId>
  // - <delta>
  // - <min>
  // - <max>
  // - <newStanding?>
  if (lines.some((l) => /^-\s*-\s*\d+$/.test(l))) {
    const out: string[] = [];
    let i = 0;
    while (i < lines.length) {
      const m = lines[i].match(/^-\s*-\s*(\d+)$/);
      if (m) {
        const vals: number[] = [Number(m[1])];
        i++;
        while (i < lines.length && !/^-\s*-\s*\d+$/.test(lines[i])) {
          const item = lines[i].match(/^-\s*(-?\d+(?:\.\d+)?)$/);
          if (item) vals.push(Number(item[1]));
          i++;
        }
        const entityId = vals[0];
        const delta = vals[2];
        const newStanding = vals[5];
        const entityName = resolveId('entityid', entityId) ?? `Entity #${entityId}`;
        if (typeof delta === 'number' && Number.isFinite(delta)) {
          const sign = delta >= 0 ? '+' : '';
          const newStr =
            typeof newStanding === 'number' && Number.isFinite(newStanding)
              ? ` (New: ${newStanding.toFixed(2)})`
              : '';
          out.push(`${entityName}: ${sign}${delta.toFixed(2)} standing${newStr}`);
        } else {
          out.push(entityName);
        }
      } else {
        out.push(lines[i]);
        i++;
      }
    }
    return out.join('\n');
  }

  return lines
    .map((line) => {
      const idx = line.indexOf(':');
      if (idx > 0) {
        const rawKey = line.slice(0, idx).trim();
        const keyNorm = rawKey.toLowerCase();
        const val = line.slice(idx + 1).trim();
        const label = normalizeKeyLabel(rawKey);
        const num = Number(val);

        if (
          Number.isInteger(num) &&
          num > 0 &&
          (ENTITY_ID_KEYS.has(keyNorm) ||
            TYPE_ID_KEYS.has(keyNorm) ||
            SYSTEM_ID_KEYS.has(keyNorm) ||
            STRUCTURE_ID_KEYS.has(keyNorm))
        ) {
          const resolved = resolveId(keyNorm, num);
          if (resolved) return `${label}: ${resolved}`;
        }

        if (Number.isFinite(num) && ISK_KEYS.has(keyNorm)) {
          return `${label}: ${num.toLocaleString('en-US', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
          })} ISK`;
        }

        return `${label}: ${val}`;
      }
      return line;
    })
    .join('\n');
}

interface EsiMailHeader {
  mail_id: number;
  from: number;
  subject: string;
  timestamp: string;
  is_read?: boolean;
  labels?: number[];
  recipients?: Array<{
    recipient_id: number;
    recipient_type: 'character' | 'corporation' | 'alliance' | 'mailing_list';
  }>;
}

interface EsiMailLabelsResponse {
  total_unread_count?: number;
  labels?: Array<{
    label_id: number;
    name: string;
    unread_count?: number;
    color?: string;
  }>;
}

export class MailService {
  private nameCache = new Map<number, { name: string; category: string }>();
  private failedIds = new Set<number>();
  private dbCacheLoaded = false;
  private factionsLoaded = false;
  private mailboxCache = new Map<string, { data: MailSummaryDto; fetchedAt: number }>();
  private inFlightMailbox = new Map<string, Promise<MailSummaryDto>>();

  constructor(
    private readonly db: LocalDatabase,
    private readonly characterRepo: CharacterRepository,
    private readonly esiClient: EsiClient
  ) {}

  private ensureDbNameCacheLoaded(): void {
    if (this.dbCacheLoaded) return;
    this.dbCacheLoaded = true;
    const now = Date.now();
    const rows = this.db.all<{
      entity_id: number;
      name: string;
      category: string;
      failed: number;
      updated_at: number;
    }>('SELECT entity_id, name, category, failed, updated_at FROM mail_name_cache');
    for (const r of rows) {
      if (r.failed) {
        if (now - r.updated_at < 24 * 3600 * 1000) {
          this.failedIds.add(r.entity_id);
        }
      } else if (r.name) {
        this.nameCache.set(r.entity_id, { name: r.name, category: r.category });
      }
    }
  }

  private persistCachedName(id: number, name: string, category: string, failed = false): void {
    if (failed) {
      this.failedIds.add(id);
    } else {
      this.nameCache.set(id, { name, category });
    }
    this.db.run(
      `INSERT INTO mail_name_cache (entity_id, name, category, failed, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(entity_id) DO UPDATE SET
         name = excluded.name,
         category = excluded.category,
         failed = excluded.failed,
         updated_at = excluded.updated_at`,
      [id, name, category, failed ? 1 : 0, Date.now()]
    );
  }

  invalidateCache(): void {
    this.mailboxCache.clear();
  }

  private emitProgress(pct: number, label: string): void {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('mail:progress', { pct, label });
      }
    }
  }

  private async ensureFactionsLoaded(): Promise<void> {
    if (this.factionsLoaded) return;
    this.factionsLoaded = true;
    const factions = await this.esiClient
      .request<Array<{ faction_id: number; name: string }>>('/universe/factions/')
      .catch(() => null);
    for (const f of Array.isArray(factions) ? factions : []) {
      if (f.faction_id && f.name) {
        this.nameCache.set(f.faction_id, { name: f.name, category: 'faction' });
      }
    }
  }

  private async resolveBatch(chunk: number[]): Promise<void> {
    if (chunk.length === 0) return;
    try {
      const rows = await this.esiClient.request<
        Array<{ id: number; name: string; category: string }>
      >('/universe/names/', {
        method: 'POST',
        body: chunk
      });
      for (const r of Array.isArray(rows) ? rows : []) {
        this.persistCachedName(r.id, r.name, r.category, false);
      }
    } catch {
      if (chunk.length > 1) {
        const status = this.esiClient.getStatus();
        if (status.rateLimitedUntil && Date.now() < status.rateLimitedUntil) {
          return;
        }
        const mid = Math.ceil(chunk.length / 2);
        await this.resolveBatch(chunk.slice(0, mid));
        await this.resolveBatch(chunk.slice(mid));
      } else {
        const id = chunk[0];
        const status = this.esiClient.getStatus();
        if (status.rateLimitedUntil && Date.now() < status.rateLimitedUntil) {
          return;
        }
        const ch = await this.esiClient
          .request<{ name?: string }>(`/characters/${id}/`)
          .catch(() => null);
        if (ch?.name) {
          this.persistCachedName(id, ch.name, 'character', false);
          return;
        }
        const corp = await this.esiClient
          .request<{ name?: string }>(`/corporations/${id}/`)
          .catch(() => null);
        if (corp?.name) {
          this.persistCachedName(id, corp.name, 'corporation', false);
          return;
        }
        const ally = await this.esiClient
          .request<{ name?: string }>(`/alliances/${id}/`)
          .catch(() => null);
        if (ally?.name) {
          this.persistCachedName(id, ally.name, 'alliance', false);
          return;
        }
        const st = await this.esiClient
          .request<{ name?: string }>(`/universe/stations/${id}/`)
          .catch(() => null);
        if (st?.name) {
          this.persistCachedName(id, st.name, 'station', false);
          return;
        }
        this.persistCachedName(id, '', 'unknown', true);
      }
    }
  }

  private async resolveTypeNames(typeIds: number[]): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const missing: number[] = [];
    for (const id of Array.from(new Set(typeIds))) {
      if (id <= 0) continue;
      const cached = this.nameCache.get(id);
      if (cached) {
        out.set(id, cached.name);
        continue;
      }
      const row = this.db.get<{ type_name: string }>(
        'SELECT type_name FROM sde_inv_types WHERE type_id = ?',
        [id]
      );
      if (row?.type_name) {
        this.persistCachedName(id, row.type_name, 'inventory_type', false);
        out.set(id, row.type_name);
      } else if (!this.failedIds.has(id)) {
        missing.push(id);
      }
    }
    for (const id of missing) {
      const status = this.esiClient.getStatus();
      if (status.rateLimitedUntil && Date.now() < status.rateLimitedUntil) break;
      const res = await this.esiClient
        .request<{ name?: string }>(`/universe/types/${id}/`)
        .catch(() => null);
      if (res?.name) {
        this.persistCachedName(id, res.name, 'inventory_type', false);
        out.set(id, res.name);
      } else {
        this.persistCachedName(id, '', 'inventory_type', true);
      }
    }
    return out;
  }

  private async resolveSystemNames(systemIds: number[]): Promise<Map<number, string>> {
    const out = new Map<number, string>();
    const missing: number[] = [];
    for (const id of Array.from(new Set(systemIds))) {
      if (id <= 0) continue;
      const cached = this.nameCache.get(id);
      if (cached) {
        out.set(id, cached.name);
        continue;
      }
      const row = this.db.get<{ solar_system_name: string }>(
        'SELECT solar_system_name FROM sde_solar_systems WHERE solar_system_id = ?',
        [id]
      );
      if (row?.solar_system_name) {
        this.persistCachedName(id, row.solar_system_name, 'solar_system', false);
        out.set(id, row.solar_system_name);
      } else if (!this.failedIds.has(id)) {
        missing.push(id);
      }
    }
    for (const id of missing) {
      const status = this.esiClient.getStatus();
      if (status.rateLimitedUntil && Date.now() < status.rateLimitedUntil) break;
      const res = await this.esiClient
        .request<{ name?: string }>(`/universe/systems/${id}/`)
        .catch(() => null);
      if (res?.name) {
        this.persistCachedName(id, res.name, 'solar_system', false);
        out.set(id, res.name);
      } else {
        this.persistCachedName(id, '', 'solar_system', true);
      }
    }
    return out;
  }

  private async resolveNames(ids: number[]): Promise<void> {
    this.ensureDbNameCacheLoaded();
    await this.ensureFactionsLoaded();
    for (const c of this.characterRepo.listCharacters()) {
      if (!this.nameCache.has(c.characterId)) {
        this.nameCache.set(c.characterId, { name: c.characterName, category: 'character' });
      }
    }
    const missing = Array.from(new Set(ids)).filter(
      (id) => id > 0 && !this.nameCache.has(id) && !this.failedIds.has(id)
    );
    if (missing.length === 0) return;

    for (let i = 0; i < missing.length; i += 100) {
      await this.resolveBatch(missing.slice(i, i + 100));
    }
  }

  async getUnreadCount(characterId: number | null): Promise<number> {
    const chars =
      characterId !== null
        ? this.characterRepo.listCharacters().filter((c) => c.characterId === characterId)
        : this.characterRepo.listCharacters();

    let total = 0;
    await Promise.all(
      chars.map(async (c) => {
        if (!c.scopes.includes('esi-mail.read_mail.v1')) return;
        const res = await this.esiClient
          .request<EsiMailLabelsResponse>(`/characters/${c.characterId}/mail/labels/`, {
            characterId: c.characterId
          })
          .catch(() => null);
        total += res?.total_unread_count ?? 0;
      })
    );
    return total;
  }

  async getMailbox(characterId: number | null, forceRefresh = false): Promise<MailSummaryDto> {
    const cacheKey = characterId === null ? 'all' : String(characterId);
    const cached = this.mailboxCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.fetchedAt < 25_000) {
      this.emitProgress(100, 'Complete');
      return cached.data;
    }

    const existing = this.inFlightMailbox.get(cacheKey);
    if (existing) {
      return existing;
    }

    const task = this.fetchMailboxInternal(characterId, forceRefresh).then((res) => {
      this.mailboxCache.set(cacheKey, { data: res, fetchedAt: Date.now() });
      return res;
    });

    this.inFlightMailbox.set(cacheKey, task);
    try {
      return await task;
    } finally {
      this.inFlightMailbox.delete(cacheKey);
    }
  }

  private async fetchMailboxInternal(
    characterId: number | null,
    forceRefresh: boolean
  ): Promise<MailSummaryDto> {
    this.ensureDbNameCacheLoaded();
    this.emitProgress(8, 'Checking cached mail & communications...');
    const chars =
      characterId !== null
        ? this.characterRepo.listCharacters().filter((c) => c.characterId === characterId)
        : this.characterRepo.listCharacters();

    const rawHeaders: Array<{ charId: number; charName: string; item: EsiMailHeader }> = [];
    const rawNotifications: Array<{ charId: number; charName: string; item: EsiNotification }> = [];
    const labelMap = new Map<number, { labelId: number; name: string; unreadCount: number; color: string }>();
    const mailingLists: Array<{ mailingListId: number; name: string }> = [];
    const seenLists = new Set<number>();
    let unreadCount = 0;
    const idsToResolve: number[] = [];
    const typeIdsToResolve: number[] = [];
    const systemIdsToResolve: number[] = [];
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let idx = 0; idx < chars.length; idx += 1) {
      const c = chars[idx];
      const canReadMail = c.scopes.includes('esi-mail.read_mail.v1');
      const canReadNotifs = c.scopes.includes('esi-characters.read_notifications.v1');
      if (!canReadMail && !canReadNotifs) continue;

      const pct = Math.round(10 + ((idx + 1) / Math.max(1, chars.length)) * 55);
      this.emitProgress(pct, `Syncing ${c.characterName} (${idx + 1}/${chars.length})...`);

      const dbRow = this.db.get<{
        headers_json: string;
        labels_json: string;
        lists_json: string;
        notifications_json: string;
        unread_count: number;
        synced_at: number;
      }>('SELECT * FROM mail_sync_cache WHERE character_id = ?', [c.characterId]);

      const esiStatus = this.esiClient.getStatus();
      const cooldownActive = Boolean(
        esiStatus.rateLimitedUntil && Date.now() < esiStatus.rateLimitedUntil
      );
      const cacheAgeMs = dbRow ? Date.now() - dbRow.synced_at : Infinity;
      const cacheFresh = cacheAgeMs < 180_000;
      const reuseHeavyEndpoints =
        Boolean(dbRow) && (!forceRefresh ? cacheAgeMs < 600_000 : cacheAgeMs < 120_000);

      let hdrs: EsiMailHeader[] = [];
      let lblRes: EsiMailLabelsResponse | null = null;
      let lists: Array<{ mailing_list_id: number; name: string }> = [];
      let notifs: EsiNotification[] = [];

      if (dbRow && ((!forceRefresh && cacheFresh) || cooldownActive)) {
        try {
          hdrs = JSON.parse(dbRow.headers_json) as EsiMailHeader[];
          lblRes = JSON.parse(dbRow.labels_json) as EsiMailLabelsResponse | null;
          lists = JSON.parse(dbRow.lists_json) as Array<{ mailing_list_id: number; name: string }>;
          notifs = JSON.parse(dbRow.notifications_json) as EsiNotification[];
        } catch {
          // ignore malformed cache
        }
      } else {
        let prevHdrs: EsiMailHeader[] = [];
        let prevLblRes: EsiMailLabelsResponse | null = null;
        let prevLists: Array<{ mailing_list_id: number; name: string }> = [];
        let prevNotifs: EsiNotification[] = [];
        if (dbRow) {
          try {
            prevHdrs = JSON.parse(dbRow.headers_json) as EsiMailHeader[];
            prevLblRes = JSON.parse(dbRow.labels_json) as EsiMailLabelsResponse | null;
            prevLists = JSON.parse(dbRow.lists_json) as Array<{ mailing_list_id: number; name: string }>;
            prevNotifs = JSON.parse(dbRow.notifications_json) as EsiNotification[];
          } catch {
            // ignore
          }
        }
        const cachedLists = reuseHeavyEndpoints ? prevLists : [];
        const cachedNotifs = reuseHeavyEndpoints ? prevNotifs : [];

        const [fHdrs, fLblRes, fLists, fNotifs] = await Promise.all([
          canReadMail
            ? this.esiClient
                .request<EsiMailHeader[]>(`/characters/${c.characterId}/mail/`, {
                  characterId: c.characterId
                })
                .catch(() => null)
            : Promise.resolve([] as EsiMailHeader[]),
          canReadMail
            ? this.esiClient
                .request<EsiMailLabelsResponse>(`/characters/${c.characterId}/mail/labels/`, {
                  characterId: c.characterId
                })
                .catch(() => null)
            : Promise.resolve(null),
          canReadMail && !reuseHeavyEndpoints
            ? this.esiClient
                .request<Array<{ mailing_list_id: number; name: string }>>(
                  `/characters/${c.characterId}/mail/lists/`,
                  { characterId: c.characterId }
                )
                .catch(() => null)
            : Promise.resolve(cachedLists),
          canReadNotifs && !reuseHeavyEndpoints
            ? this.esiClient
                .request<EsiNotification[]>(`/characters/${c.characterId}/notifications/`, {
                  characterId: c.characterId
                })
                .catch(() => null)
            : Promise.resolve(cachedNotifs)
        ]);

        const hdrsFailed = canReadMail && fHdrs === null;
        const lblsFailed = canReadMail && fLblRes === null;
        const listsFailed = canReadMail && !reuseHeavyEndpoints && fLists === null;
        const notifsFailed = canReadNotifs && !reuseHeavyEndpoints && fNotifs === null;

        hdrs = Array.isArray(fHdrs) ? fHdrs : hdrsFailed && dbRow ? prevHdrs : [];
        lblRes = fLblRes !== null ? fLblRes : lblsFailed && dbRow ? prevLblRes : null;
        lists = Array.isArray(fLists) ? fLists : listsFailed && dbRow ? prevLists : [];
        notifs = Array.isArray(fNotifs) ? fNotifs : notifsFailed && dbRow ? prevNotifs : [];

        const anyLiveSuccess =
          (canReadMail &&
            (Array.isArray(fHdrs) ||
              fLblRes !== null ||
              (!reuseHeavyEndpoints && Array.isArray(fLists)))) ||
          (canReadNotifs && !reuseHeavyEndpoints && Array.isArray(fNotifs));

        if (anyLiveSuccess || !dbRow) {
          const nextSyncedAt = hdrsFailed && dbRow ? dbRow.synced_at : Date.now();
          this.db.run(
            `INSERT INTO mail_sync_cache (
               character_id, headers_json, labels_json, lists_json, notifications_json, unread_count, synced_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(character_id) DO UPDATE SET
               headers_json = excluded.headers_json,
               labels_json = excluded.labels_json,
               lists_json = excluded.lists_json,
               notifications_json = excluded.notifications_json,
               unread_count = excluded.unread_count,
               synced_at = excluded.synced_at`,
            [
              c.characterId,
              JSON.stringify(hdrs),
              JSON.stringify(lblRes),
              JSON.stringify(lists),
              JSON.stringify(notifs),
              lblRes?.total_unread_count ?? 0,
              nextSyncedAt
            ]
          );
        }

        if (idx + 1 < chars.length) {
          await sleep(300);
        }
      }

      if (lblRes) {
        unreadCount += lblRes.total_unread_count ?? 0;
        for (const l of lblRes.labels ?? []) {
          const prev = labelMap.get(l.label_id);
          if (prev) {
            prev.unreadCount += l.unread_count ?? 0;
          } else {
            labelMap.set(l.label_id, {
              labelId: l.label_id,
              name: l.name,
              unreadCount: l.unread_count ?? 0,
              color: l.color ?? '#00F0FF'
            });
          }
        }
      }

      for (const ml of Array.isArray(lists) ? lists : []) {
        this.nameCache.set(ml.mailing_list_id, { name: ml.name, category: 'mailing_list' });
        if (!seenLists.has(ml.mailing_list_id)) {
          seenLists.add(ml.mailing_list_id);
          mailingLists.push({ mailingListId: ml.mailing_list_id, name: ml.name });
        }
      }

      for (const h of Array.isArray(hdrs) ? hdrs : []) {
        rawHeaders.push({ charId: c.characterId, charName: c.characterName, item: h });
        if (h.from) idsToResolve.push(h.from);
        for (const r of h.recipients ?? []) {
          if (r.recipient_type !== 'mailing_list') idsToResolve.push(r.recipient_id);
        }
      }

      for (const n of Array.isArray(notifs) ? notifs : []) {
        rawNotifications.push({ charId: c.characterId, charName: c.characterName, item: n });
        if (n.sender_id && n.sender_id > 0) {
          idsToResolve.push(n.sender_id);
        }
        if (n.text) {
          for (const line of n.text.split(/\r?\n/)) {
            const tupleMatch = line.trim().match(/^-\s*-\s*(\d+)$/);
            if (tupleMatch) {
              const idNum = Number(tupleMatch[1]);
              if (Number.isInteger(idNum) && idNum > 0) idsToResolve.push(idNum);
              continue;
            }
            const idx = line.indexOf(':');
            if (idx <= 0) continue;
            const keyNorm = line.slice(0, idx).trim().toLowerCase();
            const num = Number(line.slice(idx + 1).trim());
            if (!Number.isInteger(num) || num <= 0) continue;
            if (TYPE_ID_KEYS.has(keyNorm)) typeIdsToResolve.push(num);
            else if (SYSTEM_ID_KEYS.has(keyNorm)) systemIdsToResolve.push(num);
            else if (ENTITY_ID_KEYS.has(keyNorm)) idsToResolve.push(num);
          }
        }
      }
    }

    this.emitProgress(55, 'Resolving pilot, corporation & alliance names...');
    await this.resolveNames(idsToResolve);
    const [typeNameMap, systemNameMap] = await Promise.all([
      this.resolveTypeNames(typeIdsToResolve),
      this.resolveSystemNames(systemIdsToResolve)
    ]);
    this.emitProgress(85, 'Formatting mailbox & communications...');

    const headers: MailHeaderDto[] = rawHeaders
      .map(({ charId, charName, item }) => {
        const fromInfo = this.nameCache.get(item.from);
        const recipients: MailRecipientDto[] = (item.recipients ?? []).map((r) => ({
          recipientId: r.recipient_id,
          recipientType: r.recipient_type,
          name:
            this.nameCache.get(r.recipient_id)?.name ??
            (r.recipient_type === 'mailing_list'
              ? `Mailing List #${r.recipient_id}`
              : `Unknown #${r.recipient_id}`)
        }));
        return {
          mailId: item.mail_id,
          characterId: charId,
          characterName: charName,
          fromId: item.from,
          fromName:
            fromInfo?.name ??
            (item.from < 4_000_000 ? 'EVE Agent' : 'Unknown Pilot'),
          fromType: (fromInfo?.category as MailHeaderDto['fromType']) ?? 'unknown',
          subject: item.subject || '(No Subject)',
          timestamp: item.timestamp,
          isRead: Boolean(item.is_read),
          labels: item.labels ?? [],
          recipients
        };
      })
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

    const notifications: CommunicationDto[] = rawNotifications
      .map(({ charId, charName, item }) => {
        const senderInfo = item.sender_id ? this.nameCache.get(item.sender_id) : undefined;
        const senderName =
          senderInfo?.name ??
          (item.sender_type === 'other' || !item.sender_id
            ? 'EVE System'
            : item.sender_type === 'faction'
              ? 'EVE Faction'
              : item.sender_type === 'corporation'
                ? 'EVE Corporation'
                : item.sender_type === 'alliance'
                  ? 'EVE Alliance'
                  : 'EVE Pilot');
        return {
          notificationId: item.notification_id,
          characterId: charId,
          characterName: charName,
          senderId: item.sender_id,
          senderName,
          senderType: item.sender_type,
          type: item.type,
          title: formatNotificationType(item.type),
          body: formatNotificationText(item.text, (keyNorm, id) => {
            if (TYPE_ID_KEYS.has(keyNorm)) return typeNameMap.get(id) ?? null;
            if (SYSTEM_ID_KEYS.has(keyNorm)) return systemNameMap.get(id) ?? null;
            if (STRUCTURE_ID_KEYS.has(keyNorm)) {
              const loc = this.db.get<{ name: string }>(
                'SELECT name FROM location_names_cache WHERE location_id = ?',
                [id]
              );
              return loc?.name ?? this.nameCache.get(id)?.name ?? null;
            }
            return this.nameCache.get(id)?.name ?? null;
          })
            .replace(/^(Message Text|Progress Text):\s*\d+\s*$/gim, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim(),
          timestamp: item.timestamp,
          isRead: Boolean(item.is_read)
        };
      })
      .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));

    const unreadNotificationsCount = notifications.filter((n) => !n.isRead).length;
    this.emitProgress(100, 'Complete');

    return {
      headers,
      unreadCount,
      labels: Array.from(labelMap.values()),
      mailingLists,
      notifications,
      unreadNotificationsCount
    };
  }

  async readMail(characterId: number, mailId: number): Promise<MailDetailDto> {
    const detail = await this.esiClient.request<{
      from: number;
      subject: string;
      timestamp: string;
      read?: boolean;
      labels?: number[];
      body?: string;
      recipients?: Array<{
        recipient_id: number;
        recipient_type: 'character' | 'corporation' | 'alliance' | 'mailing_list';
      }>;
    }>(`/characters/${characterId}/mail/${mailId}/`, { characterId });

    const char = this.characterRepo.listCharacters().find((c) => c.characterId === characterId);
    const ids = [
      detail.from,
      ...(detail.recipients ?? [])
        .filter((r) => r.recipient_type !== 'mailing_list')
        .map((r) => r.recipient_id)
    ];
    await this.resolveNames(ids);

    if (!detail.read) {
      await this.setReadStatus(characterId, mailId, true).catch(() => {});
    }

    const fromInfo = this.nameCache.get(detail.from);
    return {
      mailId,
      characterId,
      characterName: char?.characterName ?? `Pilot #${characterId}`,
      fromId: detail.from,
      fromName: fromInfo?.name ?? `Pilot #${detail.from}`,
      fromType: (fromInfo?.category as MailDetailDto['fromType']) ?? 'unknown',
      subject: detail.subject || '(No Subject)',
      timestamp: detail.timestamp,
      isRead: true,
      labels: detail.labels ?? [],
      recipients: (detail.recipients ?? []).map((r) => ({
        recipientId: r.recipient_id,
        recipientType: r.recipient_type,
        name: this.nameCache.get(r.recipient_id)?.name ?? `#${r.recipient_id}`
      })),
      body: detail.body ?? ''
    };
  }

  async setReadStatus(characterId: number, mailId: number, read: boolean): Promise<void> {
    await this.esiClient.request(`/characters/${characterId}/mail/${mailId}/`, {
      method: 'PUT',
      characterId,
      body: { read }
    });
    this.invalidateCache();
  }

  async markAllRead(characterId: number | null): Promise<number> {
    const chars =
      characterId !== null
        ? this.characterRepo.listCharacters().filter((c) => c.characterId === characterId)
        : this.characterRepo.listCharacters();

    const unreadPairs: Array<{ characterId: number; mailId: number }> = [];
    await Promise.all(
      chars.map(async (c) => {
        if (!c.scopes.includes('esi-mail.read_mail.v1')) return;
        const hdrs = await this.esiClient
          .request<EsiMailHeader[]>(`/characters/${c.characterId}/mail/`, {
            characterId: c.characterId
          })
          .catch(() => [] as EsiMailHeader[]);
        for (const h of Array.isArray(hdrs) ? hdrs : []) {
          if (!h.is_read) {
            unreadPairs.push({ characterId: c.characterId, mailId: h.mail_id });
          }
        }
      })
    );

    let marked = 0;
    for (let i = 0; i < unreadPairs.length; i += 5) {
      const batch = unreadPairs.slice(i, i + 5);
      await Promise.all(
        batch.map(async (item) => {
          try {
            await this.setReadStatus(item.characterId, item.mailId, true);
            marked += 1;
          } catch {
            // continue on individual failures
          }
        })
      );
    }
    return marked;
  }

  async deleteMail(characterId: number, mailId: number): Promise<void> {
    await this.esiClient.request(`/characters/${characterId}/mail/${mailId}/`, {
      method: 'DELETE',
      characterId
    });
    this.invalidateCache();
  }

  async deleteMails(
    items: Array<{ characterId: number; mailId: number }>
  ): Promise<{ deleted: number; failed: number }> {
    let deleted = 0;
    let failed = 0;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      this.emitProgress(
        Math.round(((i + 1) / Math.max(1, items.length)) * 100),
        `Deleting mail ${i + 1} of ${items.length}...`
      );

      let done = false;
      for (let attempt = 0; attempt < 3 && !done; attempt += 1) {
        try {
          await this.deleteMail(item.characterId, item.mailId);
          deleted += 1;
          done = true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          const cooldownMatch = /(\d+)s/.exec(msg);
          const isRateLimit =
            msg.includes('429') ||
            msg.toLowerCase().includes('cooldown') ||
            msg.toLowerCase().includes('rate') ||
            msg.toLowerCase().includes('error limit');
          if (isRateLimit && attempt < 2) {
            const waitSec = cooldownMatch
              ? Math.min(120, Math.max(5, Number(cooldownMatch[1]) + 1))
              : 15;
            this.emitProgress(
              Math.round(((i + 1) / Math.max(1, items.length)) * 100),
              `ESI rate limit reached - waiting ${waitSec}s before resuming (${i + 1}/${items.length})...`
            );
            await sleep(waitSec * 1000);
          } else {
            failed += 1;
            done = true;
          }
        }
      }

      if (i + 1 < items.length) {
        // Sequential pacing (~1 req/sec) to stay safely under EVE ESI mail DELETE rate limits
        await sleep(1100);
      }
    }
    this.invalidateCache();
    return { deleted, failed };
  }

  async sendMail(
    characterId: number,
    input: {
      recipientQuery: string;
      recipientType: 'character' | 'corporation' | 'alliance' | 'mailing_list';
      subject: string;
      body: string;
    }
  ): Promise<number> {
    const q = input.recipientQuery.trim();
    if (!q) throw new Error('Recipient is required.');

    let recipientId = Number(q);
    if (!Number.isFinite(recipientId) || recipientId <= 0) {
      if (input.recipientType === 'mailing_list') {
        const lists = await this.esiClient
          .request<Array<{ mailing_list_id: number; name: string }>>(
            `/characters/${characterId}/mail/lists/`,
            { characterId }
          )
          .catch(() => []);
        const found = lists.find((l) => l.name.toLowerCase() === q.toLowerCase());
        if (!found) throw new Error(`Mailing list "${q}" not found.`);
        recipientId = found.mailing_list_id;
      } else {
        const resolved = await this.esiClient.request<{
          characters?: Array<{ id: number; name: string }>;
          corporations?: Array<{ id: number; name: string }>;
          alliances?: Array<{ id: number; name: string }>;
        }>('/universe/ids/', {
          method: 'POST',
          body: [q]
        });
        const match =
          input.recipientType === 'character'
            ? resolved.characters?.[0]
            : input.recipientType === 'corporation'
              ? resolved.corporations?.[0]
              : resolved.alliances?.[0];
        if (!match) {
          throw new Error(`Could not find ${input.recipientType} "${q}".`);
        }
        recipientId = match.id;
      }
    }

    const mailId = await this.esiClient.request<number>(`/characters/${characterId}/mail/`, {
      method: 'POST',
      characterId,
      body: {
        approved_cost: 0,
        subject: input.subject.trim() || '(No Subject)',
        body: input.body,
        recipients: [{ recipient_id: recipientId, recipient_type: input.recipientType }]
      }
    });
    return mailId;
  }
}

