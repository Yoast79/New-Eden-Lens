import type { CalendarCreatorKind, CalendarEventDto, CalendarSummaryDto } from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import type { EsiClient } from './esi-client';

interface EsiCalendarHeader {
  event_id: number;
  event_date: string;
  title: string;
  importance?: number;
  event_response?: string;
}

interface EsiCalendarDetail {
  event_id: number;
  owner_id: number;
  owner_name: string;
  owner_type: 'eve_server' | 'corporation' | 'faction' | 'character' | 'alliance';
  title: string;
  date: string;
  duration: number;
  importance?: number;
  response?: string;
  text?: string;
}

function mapOwnerKind(
  ownerType: EsiCalendarDetail['owner_type'],
  ownerId: number,
  characterId: number
): CalendarCreatorKind {
  if (ownerType === 'corporation') return 'corp';
  if (ownerType === 'alliance') return 'alliance';
  if (ownerType === 'eve_server') return 'eve_server';
  if (ownerType === 'faction') return 'faction';
  return ownerId === characterId ? 'self' : 'character';
}

const DETAIL_CACHE_TTL_MS = 15 * 60 * 1000;

export class CalendarService {
  private detailCache = new Map<string, { detail: EsiCalendarDetail; fetchedAt: number }>();
  private listCache = new Map<number, { items: EsiCalendarHeader[]; fetchedAt: number }>();

  constructor(
    private readonly db: LocalDatabase,
    private readonly characterRepo: CharacterRepository,
    private readonly esiClient: EsiClient
  ) {}

  async getCalendar(characterId: number | null, forceRefresh = false): Promise<CalendarSummaryDto> {
    const allChars = this.characterRepo.listCharacters();
    const chars =
      characterId !== null
        ? allChars.filter((c) => c.characterId === characterId)
        : allChars;
    const charNameById = new Map(allChars.map((c) => [c.characterId, c.characterName]));

    const missingCalendarScopeChars: string[] = [];
    const esiEventMap = new Map<number, { ev: CalendarEventDto; pilots: string[] }>();
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

    for (let idx = 0; idx < chars.length; idx += 1) {
      const c = chars[idx];
      if (!c.scopes.includes('esi-calendar.read_calendar_events.v1')) {
        missingCalendarScopeChars.push(c.characterName);
        continue;
      }

      const cachedList = this.listCache.get(c.characterId);
      let headers: EsiCalendarHeader[];
      if (!forceRefresh && cachedList && Date.now() - cachedList.fetchedAt < 120_000) {
        headers = cachedList.items;
      } else {
        const res = await this.esiClient
          .request<EsiCalendarHeader[]>(`/characters/${c.characterId}/calendar/`, {
            characterId: c.characterId
          })
          .catch(() => null);
        headers = Array.isArray(res) ? res : cachedList?.items ?? [];
        if (Array.isArray(res)) {
          this.listCache.set(c.characterId, { items: res, fetchedAt: Date.now() });
        }
      }

      // Sort by closest/most recent and resolve details for up to 25 events
      const sorted = [...headers].sort(
        (a, b) => Date.parse(b.event_date) - Date.parse(a.event_date)
      );
      const toResolve = sorted.slice(0, 25);

      for (const h of toResolve) {
        const dKey = `${c.characterId}:${h.event_id}`;
        const cachedDetail = this.detailCache.get(dKey);
        const detailFresh =
          !forceRefresh &&
          cachedDetail &&
          Date.now() - cachedDetail.fetchedAt < DETAIL_CACHE_TTL_MS;
        let detail = detailFresh ? cachedDetail.detail : undefined;
        if (!detail) {
          const dRes = await this.esiClient
            .request<EsiCalendarDetail>(`/characters/${c.characterId}/calendar/${h.event_id}/`, {
              characterId: c.characterId
            })
            .catch(() => null);
          if (dRes) {
            detail = dRes;
            this.detailCache.set(dKey, { detail: dRes, fetchedAt: Date.now() });
          } else if (cachedDetail) {
            detail = cachedDetail.detail;
          }
        }

        const creatorKind: CalendarCreatorKind = detail
          ? mapOwnerKind(detail.owner_type, detail.owner_id, c.characterId)
          : 'character';
        const creatorName = detail?.owner_name || 'EVE Calendar';

        const existing = esiEventMap.get(h.event_id);
        if (existing) {
          if (!existing.pilots.includes(c.characterName)) {
            existing.pilots.push(c.characterName);
            existing.ev.characterName =
              existing.pilots.length === 1
                ? existing.pilots[0]
                : `${existing.pilots[0]} +${existing.pilots.length - 1}`;
          }
        } else {
          esiEventMap.set(h.event_id, {
            pilots: [c.characterName],
            ev: {
              id: `esi:${h.event_id}`,
              source: 'esi',
              esiEventId: h.event_id,
              characterId: c.characterId,
              characterName: c.characterName,
              title: detail?.title || h.title || '(Untitled Event)',
              eventDate: detail?.date || h.event_date,
              durationMinutes: detail?.duration ?? 60,
              creatorKind,
              creatorName,
              response: detail?.response ?? h.event_response,
              importance: detail?.importance ?? h.importance,
              notes: detail?.text ?? ''
            }
          });
        }
      }

      if (idx + 1 < chars.length) {
        await sleep(150);
      }
    }

    const appRows =
      characterId !== null
        ? this.db.all<{
            id: number;
            character_id: number | null;
            title: string;
            event_date: string;
            duration_minutes: number;
            creator_kind: string;
            creator_name: string;
            notes: string;
          }>(
            'SELECT * FROM calendar_events WHERE character_id IS NULL OR character_id = ? ORDER BY event_date ASC',
            [characterId]
          )
        : this.db.all<{
            id: number;
            character_id: number | null;
            title: string;
            event_date: string;
            duration_minutes: number;
            creator_kind: string;
            creator_name: string;
            notes: string;
          }>('SELECT * FROM calendar_events ORDER BY event_date ASC');

    const appEvents: CalendarEventDto[] = appRows.map((r) => ({
      id: `app:${r.id}`,
      source: 'app',
      appEventId: r.id,
      characterId: r.character_id,
      characterName: r.character_id ? (charNameById.get(r.character_id) ?? `Pilot #${r.character_id}`) : 'All Pilots',
      title: r.title,
      eventDate: r.event_date,
      durationMinutes: r.duration_minutes,
      creatorKind: (r.creator_kind as CalendarCreatorKind) || 'self',
      creatorName: r.creator_name || 'Self',
      notes: r.notes
    }));

    const esiEvents = Array.from(esiEventMap.values()).map((x) => x.ev);

    const events = [...appEvents, ...esiEvents].sort(
      (a, b) => Date.parse(a.eventDate) - Date.parse(b.eventDate)
    );

    return {
      events,
      missingCalendarScopeChars
    };
  }

  addAppEvent(input: {
    characterId: number | null;
    title: string;
    eventDate: string;
    durationMinutes: number;
    creatorKind: 'self' | 'corp' | 'alliance';
    creatorName: string;
    notes: string;
  }): CalendarEventDto {
    const cleanTitle = input.title.trim();
    if (!cleanTitle) throw new Error('Event title is required.');

    this.db.run(
      `INSERT INTO calendar_events (
         character_id, title, event_date, duration_minutes, creator_kind, creator_name, notes, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.characterId,
        cleanTitle,
        input.eventDate,
        Math.max(5, Number(input.durationMinutes) || 60),
        input.creatorKind,
        input.creatorName.trim() ||
          (input.creatorKind === 'corp'
            ? 'Corporation'
            : input.creatorKind === 'alliance'
              ? 'Alliance'
              : 'Self'),
        input.notes.trim(),
        Date.now()
      ]
    );

    const row = this.db.get<{ id: number }>('SELECT last_insert_rowid() as id');
    const id = row?.id ?? Date.now();
    const char = input.characterId
      ? this.characterRepo.listCharacters().find((c) => c.characterId === input.characterId)
      : null;

    return {
      id: `app:${id}`,
      source: 'app',
      appEventId: id,
      characterId: input.characterId,
      characterName: char ? char.characterName : 'All Pilots',
      title: cleanTitle,
      eventDate: input.eventDate,
      durationMinutes: Math.max(5, Number(input.durationMinutes) || 60),
      creatorKind: input.creatorKind,
      creatorName:
        input.creatorName.trim() ||
        (input.creatorKind === 'corp'
          ? 'Corporation'
          : input.creatorKind === 'alliance'
            ? 'Alliance'
            : 'Self'),
      notes: input.notes.trim()
    };
  }

  deleteAppEvent(appEventId: number): void {
    this.db.run('DELETE FROM calendar_events WHERE id = ?', [appEventId]);
  }
}
