import type { StandingEntryDto, StandingsOverviewDto } from '@shared/types/modules-data';
import type { LocalDatabase } from '../db/connection';
import type { CharacterRepository } from '../db/repositories/characterRepo';
import type { EsiClient } from './esi-client';
import type { IntelService } from './intel-service';

interface EsiContactRow {
  contact_id: number;
  contact_type: 'character' | 'corporation' | 'alliance' | 'faction';
  standing: number;
  is_watched?: boolean;
  label_ids?: number[];
}

interface EsiContactLabel {
  label_id: number;
  label_name: string;
}

export class StandingsService {
  private overviewCache: { data: StandingsOverviewDto; fetchedAt: number } | null = null;
  private inFlightOverview: Promise<StandingsOverviewDto> | null = null;
  private nameCache = new Map<number, string>();
  private factionsLoaded = false;

  constructor(
    private readonly db: LocalDatabase,
    private readonly characterRepo: CharacterRepository,
    private readonly esiClient: EsiClient,
    private readonly intelService: IntelService
  ) {}

  invalidateCache(): void {
    this.overviewCache = null;
    this.intelService.invalidateStandingsCache();
  }

  private async ensureNames(ids: number[]): Promise<void> {
    if (!this.factionsLoaded) {
      this.factionsLoaded = true;
      const factions = await this.esiClient
        .request<Array<{ faction_id: number; name: string }>>('/universe/factions/')
        .catch(() => null);
      for (const f of Array.isArray(factions) ? factions : []) {
        if (f.faction_id && f.name) this.nameCache.set(f.faction_id, f.name);
      }
    }

    // Seed from SQLite mail_name_cache if available
    const cachedRows = this.db.all<{ entity_id: number; name: string }>(
      'SELECT entity_id, name FROM mail_name_cache WHERE failed = 0'
    );
    for (const r of cachedRows) {
      if (r.name && !this.nameCache.has(r.entity_id)) {
        this.nameCache.set(r.entity_id, r.name);
      }
    }

    const missing = Array.from(new Set(ids)).filter((id) => id > 0 && !this.nameCache.has(id));
    for (let i = 0; i < missing.length; i += 150) {
      const chunk = missing.slice(i, i + 150);
      const rows = await this.esiClient
        .request<Array<{ id: number; name: string; category: string }>>('/universe/names/', {
          method: 'POST',
          body: chunk
        })
        .catch(() => null);
      for (const r of Array.isArray(rows) ? rows : []) {
        this.nameCache.set(r.id, r.name);
        this.db.run(
          `INSERT INTO mail_name_cache (entity_id, name, category, failed, updated_at)
           VALUES (?, ?, ?, 0, ?)
           ON CONFLICT(entity_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
          [r.id, r.name, r.category, Date.now()]
        );
      }
    }
  }

  async getOverview(forceRefresh = false): Promise<StandingsOverviewDto> {
    if (!forceRefresh && this.overviewCache && Date.now() - this.overviewCache.fetchedAt < 600_000) {
      return this.overviewCache.data;
    }
    if (this.inFlightOverview) return this.inFlightOverview;

    this.inFlightOverview = this.fetchOverviewInternal().then((res) => {
      this.overviewCache = { data: res, fetchedAt: Date.now() };
      return res;
    });
    try {
      return await this.inFlightOverview;
    } finally {
      this.inFlightOverview = null;
    }
  }

  private async fetchOverviewInternal(): Promise<StandingsOverviewDto> {
    const chars = this.characterRepo.listCharacters();
    const orgIdsToResolve: number[] = [];
    const contactIdsToResolve: number[] = [];

    const charList: StandingsOverviewDto['characters'] = [];
    const seenCorpIds = new Set<number>();
    const seenAllianceIds = new Set<number>();
    const corpCandidates = new Map<number, number[]>(); // corpId -> characterIds with read_contacts scope
    const allianceCandidates = new Map<number, number[]>(); // allianceId -> characterIds with read_contacts scope

    for (const c of chars) {
      let corpId = c.corporationId;
      let allianceId = c.allianceId;
      if (!corpId) {
        const pub = await this.esiClient
          .request<{ corporation_id?: number; alliance_id?: number }>(`/characters/${c.characterId}/`)
          .catch(() => null);
        if (pub?.corporation_id) {
          corpId = pub.corporation_id;
          allianceId = pub.alliance_id ?? null;
        }
      }
      charList.push({
        characterId: c.characterId,
        characterName: c.characterName,
        corporationId: corpId,
        allianceId
      });
      if (corpId) {
        seenCorpIds.add(corpId);
        orgIdsToResolve.push(corpId);
        if (corpId >= 2_000_000 && c.scopes.includes('esi-corporations.read_contacts.v1')) {
          const list = corpCandidates.get(corpId) ?? [];
          list.push(c.characterId);
          corpCandidates.set(corpId, list);
        }
      }
      if (allianceId) {
        seenAllianceIds.add(allianceId);
        orgIdsToResolve.push(allianceId);
        if (c.scopes.includes('esi-alliances.read_contacts.v1')) {
          const list = allianceCandidates.get(allianceId) ?? [];
          list.push(c.characterId);
          allianceCandidates.set(allianceId, list);
        }
      }
      this.nameCache.set(c.characterId, c.characterName);
    }

    const rawContacts: Array<{
      ownerKind: 'character' | 'corporation' | 'alliance';
      ownerId: number;
      ownerNameHint: string;
      contact: EsiContactRow;
      labelsMap: Map<number, string>;
    }> = [];

    // Character contacts
    for (const c of chars) {
      if (!c.scopes.includes('esi-characters.read_contacts.v1')) continue;
      const [contacts, labels] = await Promise.all([
        this.esiClient
          .request<EsiContactRow[]>(`/characters/${c.characterId}/contacts/`, {
            characterId: c.characterId
          })
          .catch(() => [] as EsiContactRow[]),
        this.esiClient
          .request<EsiContactLabel[]>(`/characters/${c.characterId}/contacts/labels/`, {
            characterId: c.characterId
          })
          .catch(() => [] as EsiContactLabel[])
      ]);
      const lMap = new Map((Array.isArray(labels) ? labels : []).map((l) => [l.label_id, l.label_name]));
      for (const ct of Array.isArray(contacts) ? contacts : []) {
        contactIdsToResolve.push(ct.contact_id);
        rawContacts.push({
          ownerKind: 'character',
          ownerId: c.characterId,
          ownerNameHint: c.characterName,
          contact: ct,
          labelsMap: lMap
        });
      }
    }

    // Resolve org names first
    await this.ensureNames(orgIdsToResolve);

    // Corporation contacts (deduplicated per corp, trying up to 2 scoped candidates)
    for (const [corpId, candidateIds] of corpCandidates.entries()) {
      let contacts: EsiContactRow[] = [];
      let labels: EsiContactLabel[] = [];
      for (const charId of candidateIds.slice(0, 2)) {
        const res = await this.esiClient
          .request<EsiContactRow[]>(`/corporations/${corpId}/contacts/`, {
            characterId: charId
          })
          .catch(() => null);
        if (Array.isArray(res)) {
          contacts = res;
          const lblRes = await this.esiClient
            .request<EsiContactLabel[]>(`/corporations/${corpId}/contacts/labels/`, {
              characterId: charId
            })
            .catch(() => [] as EsiContactLabel[]);
          labels = Array.isArray(lblRes) ? lblRes : [];
          break;
        }
      }
      const lMap = new Map(labels.map((l) => [l.label_id, l.label_name]));
      const corpName = this.nameCache.get(corpId) ?? `Corp #${corpId}`;
      for (const ct of contacts) {
        contactIdsToResolve.push(ct.contact_id);
        rawContacts.push({
          ownerKind: 'corporation',
          ownerId: corpId,
          ownerNameHint: corpName,
          contact: ct,
          labelsMap: lMap
        });
      }
    }

    // Alliance contacts (deduplicated per alliance, trying up to 2 scoped candidates)
    for (const [allianceId, candidateIds] of allianceCandidates.entries()) {
      let contacts: EsiContactRow[] = [];
      let labels: EsiContactLabel[] = [];
      for (const charId of candidateIds.slice(0, 2)) {
        const res = await this.esiClient
          .request<EsiContactRow[]>(`/alliances/${allianceId}/contacts/`, {
            characterId: charId
          })
          .catch(() => null);
        if (Array.isArray(res)) {
          contacts = res;
          const lblRes = await this.esiClient
            .request<EsiContactLabel[]>(`/alliances/${allianceId}/contacts/labels/`, {
              characterId: charId
            })
            .catch(() => [] as EsiContactLabel[]);
          labels = Array.isArray(lblRes) ? lblRes : [];
          break;
        }
      }
      const lMap = new Map(labels.map((l) => [l.label_id, l.label_name]));
      const allyName = this.nameCache.get(allianceId) ?? `Alliance #${allianceId}`;
      for (const ct of contacts) {
        contactIdsToResolve.push(ct.contact_id);
        rawContacts.push({
          ownerKind: 'alliance',
          ownerId: allianceId,
          ownerNameHint: allyName,
          contact: ct,
          labelsMap: lMap
        });
      }
    }

    await this.ensureNames(contactIdsToResolve);

    const noteRows = this.db.all<{ target_id: number; notes: string }>(
      'SELECT target_id, notes FROM standing_notes'
    );
    const notesMap = new Map(noteRows.map((r) => [r.target_id, r.notes]));

    const esiEntries: StandingEntryDto[] = rawContacts.map((item) => {
      const labels = (item.contact.label_ids ?? [])
        .map((id) => item.labelsMap.get(id))
        .filter((x): x is string => Boolean(x));
      const localNote = notesMap.get(item.contact.contact_id) ?? '';
      return {
        id: `esi:${item.ownerKind}:${item.ownerId}:${item.contact.contact_id}`,
        source: 'esi',
        ownerKind: item.ownerKind,
        ownerId: item.ownerId,
        ownerName: item.ownerNameHint,
        targetId: item.contact.contact_id,
        targetName: this.nameCache.get(item.contact.contact_id) ?? `Entity #${item.contact.contact_id}`,
        targetType: item.contact.contact_type ?? 'unknown',
        standing: item.contact.standing,
        labels,
        notes: localNote,
        isWatched: item.contact.is_watched
      };
    });

    const manualRows = this.intelService.listManualStandings();
    const manualEntries: StandingEntryDto[] = manualRows.map((m) => ({
      id: `manual:${m.id}`,
      source: 'manual',
      manualId: m.id,
      ownerKind: 'manual',
      ownerId: null,
      ownerName: m.sourceLabel || 'In-App',
      targetId: null,
      targetName: m.targetName,
      targetType: 'unknown',
      standing: m.standing,
      labels: [],
      notes: m.notes
    }));

    return {
      entries: [...manualEntries, ...esiEntries],
      characters: charList,
      corporations: Array.from(seenCorpIds).map((id) => ({
        corporationId: id,
        corporationName: this.nameCache.get(id) ?? `Corp #${id}`
      })),
      alliances: Array.from(seenAllianceIds).map((id) => ({
        allianceId: id,
        allianceName: this.nameCache.get(id) ?? `Alliance #${id}`
      }))
    };
  }

  async writeStanding(input: {
    writeToGame: boolean;
    characterId: number | null;
    targetName: string;
    targetId?: number | null;
    standing: number;
    sourceLabel?: string;
    notes?: string;
  }): Promise<StandingsOverviewDto> {
    const cleanName = input.targetName.trim();
    if (!cleanName) throw new Error('Target name is required.');

    if (input.writeToGame) {
      if (!input.characterId) {
        throw new Error('Select a character to write standings to EVE Online.');
      }
      let resolvedId = input.targetId ?? null;
      if (!resolvedId) {
        const res = await this.esiClient.request<{
          characters?: Array<{ id: number; name: string }>;
          corporations?: Array<{ id: number; name: string }>;
          alliances?: Array<{ id: number; name: string }>;
        }>('/universe/ids/', {
          method: 'POST',
          body: [cleanName]
        });
        const match =
          res.characters?.[0] ?? res.corporations?.[0] ?? res.alliances?.[0] ?? null;
        if (!match) {
          throw new Error(`Could not resolve "${cleanName}" in EVE Online.`);
        }
        resolvedId = match.id;
      }

      // Check if contact already exists on character (PUT updates, POST creates)
      const existing = await this.esiClient
        .request<EsiContactRow[]>(`/characters/${input.characterId}/contacts/`, {
          characterId: input.characterId
        })
        .catch(() => [] as EsiContactRow[]);
      const exists = Array.isArray(existing) && existing.some((c) => c.contact_id === resolvedId);

      await this.esiClient.request(
        `/characters/${input.characterId}/contacts/`,
        {
          method: exists ? 'PUT' : 'POST',
          characterId: input.characterId,
          query: { standing: input.standing },
          body: [resolvedId]
        }
      );

      if (input.notes !== undefined) {
        this.saveNote(resolvedId, input.notes);
      }
      this.invalidateCache();
      return this.getOverview(true);
    }

    this.intelService.upsertManualStanding({
      targetName: cleanName,
      standing: input.standing,
      sourceLabel: input.sourceLabel?.trim() || 'In-App',
      notes: input.notes ?? ''
    });
    this.intelService.invalidateStandingsCache();
    if (this.overviewCache) {
      const manual = this.intelService.listManualStandings();
      const nonManual = this.overviewCache.data.entries.filter((e) => e.source !== 'manual');
      const manualEntries: StandingEntryDto[] = manual.map((m) => ({
        id: `manual:${m.id}`,
        source: 'manual',
        manualId: m.id,
        ownerKind: 'manual',
        ownerId: null,
        ownerName: m.sourceLabel || 'In-App',
        targetId: null,
        targetName: m.targetName,
        targetType: 'unknown',
        standing: m.standing,
        labels: [],
        notes: m.notes ?? '',
        updatedAt: m.updatedAt
      }));
      this.overviewCache = {
        fetchedAt: this.overviewCache.fetchedAt,
        data: {
          ...this.overviewCache.data,
          entries: [...manualEntries, ...nonManual]
        }
      };
      return this.overviewCache.data;
    }
    return this.getOverview(false);
  }

  async deleteGameContact(characterId: number, targetId: number): Promise<StandingsOverviewDto> {
    await this.esiClient.request(`/characters/${characterId}/contacts/`, {
      method: 'DELETE',
      characterId,
      query: { contact_ids: String(targetId) }
    });
    this.invalidateCache();
    return this.getOverview(true);
  }

  saveNote(targetId: number, notes: string): void {
    const trimmed = notes.trim();
    this.db.run(
      `INSERT INTO standing_notes (target_id, notes, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(target_id) DO UPDATE SET notes = excluded.notes, updated_at = excluded.updated_at`,
      [targetId, trimmed, Date.now()]
    );
    if (this.overviewCache) {
      this.overviewCache = {
        fetchedAt: this.overviewCache.fetchedAt,
        data: {
          ...this.overviewCache.data,
          entries: this.overviewCache.data.entries.map((entry) =>
            entry.targetId === targetId ? { ...entry, notes: trimmed } : entry
          )
        }
      };
    }
    this.intelService.invalidateStandingsCache();
  }

  removeManualStandingFromCache(manualId: number): void {
    if (this.overviewCache) {
      this.overviewCache = {
        fetchedAt: this.overviewCache.fetchedAt,
        data: {
          ...this.overviewCache.data,
          entries: this.overviewCache.data.entries.filter((entry) => entry.manualId !== manualId)
        }
      };
    }
    this.intelService.invalidateStandingsCache();
  }
}
