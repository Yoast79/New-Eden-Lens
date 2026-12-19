import type { InvTypeRow, SdeStatusSnapshot, SolarSystemRow } from '@shared/types/esi';
import type { LocalDatabase } from '../connection';
import npcStationsJson from '../../data/npc-stations.json';

interface NpcStationSeed {
  id: number;
  name: string;
  solarSystemId: number;
  ownerName?: string;
}

export class SdeRepository {
  constructor(private readonly db: LocalDatabase) {}

  getStatus(): SdeStatusSnapshot {
    const metaRows = this.db.all<{ key: string; value: string }>('SELECT key, value FROM sde_meta');
    const meta = new Map(metaRows.map((m) => [m.key, m.value]));

    const typesCount = this.db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sde_inv_types')?.cnt ?? 0;
    const systemsCount = this.db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sde_solar_systems')?.cnt ?? 0;
    const stargatesCount = this.db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sde_stargates')?.cnt ?? 0;
    const dogmaCount = this.db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM sde_dogma_attributes')?.cnt ?? 0;

    return {
      installed: typesCount > 0 && systemsCount > 0,
      importedAt: meta.has('imported_at') ? Number(meta.get('imported_at')) : null,
      source: meta.get('source') ?? null,
      counts: {
        types: typesCount,
        systems: systemsCount,
        stargates: stargatesCount,
        dogmaAttributes: dogmaCount
      }
    };
  }

  getJumpsFromSystem(originSystemId: number, targetSystemIds: number[]): Record<number, number> {
    const out: Record<number, number> = {};
    if (!originSystemId || targetSystemIds.length === 0) return out;
    const targets = new Set(targetSystemIds.filter((id) => id > 0));
    out[originSystemId] = 0;
    if (targets.size === 1 && targets.has(originSystemId)) return out;
    try {
      const gates = this.db.all<{ from_solar_system_id: number; to_solar_system_id: number }>(
        'SELECT from_solar_system_id, to_solar_system_id FROM sde_stargates'
      );
      const adj = new Map<number, number[]>();
      for (const g of gates) {
        let list = adj.get(g.from_solar_system_id);
        if (!list) {
          list = [];
          adj.set(g.from_solar_system_id, list);
        }
        list.push(g.to_solar_system_id);
      }
      const visited = new Set<number>([originSystemId]);
      const queue: Array<[number, number]> = [[originSystemId, 0]];
      let head = 0;
      let foundCount = targets.has(originSystemId) ? 1 : 0;
      while (head < queue.length && foundCount < targets.size) {
        const [cur, dist] = queue[head++];
        const neighbors = adj.get(cur);
        if (!neighbors) continue;
        for (const nxt of neighbors) {
          if (visited.has(nxt)) continue;
          visited.add(nxt);
          const nd = dist + 1;
          if (targets.has(nxt)) {
            out[nxt] = nd;
            foundCount++;
          }
          queue.push([nxt, nd]);
        }
      }
    } catch {
      // ignore if sde_stargates not imported
    }
    return out;
  }

  getStationsByCorps(corpIds: number[]) {
    const ids = Array.from(new Set((corpIds ?? []).filter((id) => Number.isFinite(id) && id > 0)));
    if (ids.length === 0) return [];
    const ph = ids.map(() => '?').join(',');
    try {
      const rows = this.db.all<{
        stationId: number;
        stationName: string;
        solarSystemId: number;
        solarSystemName: string;
        security: number;
        corporationId: number;
      }>(
        `SELECT st.station_id AS stationId, st.station_name AS stationName,
                st.solar_system_id AS solarSystemId,
                COALESCE(sys.solar_system_name, 'System ' || st.solar_system_id) AS solarSystemName,
                COALESCE(sys.security, 0) AS security,
                st.corporation_id AS corporationId
         FROM sde_sta_stations st
         LEFT JOIN sde_solar_systems sys ON sys.solar_system_id = st.solar_system_id
         WHERE st.corporation_id IN (${ph})
         ORDER BY sys.security DESC, st.station_name ASC
         LIMIT 250`,
        ids
      );
      if (rows.length > 0) return rows;
    } catch {
      // fall through to bundled NPC stations fallback
    }

    // Fallback for existing databases before SDE re-import: map corpIds -> ownerName via cached NPC corp directory
    try {
      const cachedCorps = this.db.get<{ value: string }>(
        "SELECT value FROM app_settings WHERE key = 'npcLpCorpsCache'"
      );
      if (!cachedCorps?.value) return [];
      const parsedCorps = JSON.parse(cachedCorps.value) as Array<{ id: number; name: string }>;
      const corpNameById = new Map<number, string>();
      for (const c of parsedCorps) {
        if (c && typeof c.id === 'number' && typeof c.name === 'string') {
          corpNameById.set(c.id, c.name);
        }
      }
      const corpIdByLowerName = new Map<string, number>();
      for (const id of ids) {
        const name = corpNameById.get(id);
        if (name) corpIdByLowerName.set(name.toLowerCase(), id);
      }
      if (corpIdByLowerName.size === 0) return [];

      const sysMeta = new Map<number, { name: string; security: number }>();
      for (const s of this.db.all<{ solar_system_id: number; solar_system_name: string; security: number }>(
        'SELECT solar_system_id, solar_system_name, security FROM sde_solar_systems'
      )) {
        sysMeta.set(s.solar_system_id, { name: s.solar_system_name, security: s.security });
      }

      const matched: Array<{
        stationId: number;
        stationName: string;
        solarSystemId: number;
        solarSystemName: string;
        security: number;
        corporationId: number;
      }> = [];
      for (const st of npcStationsJson as NpcStationSeed[]) {
        const ownerLower = st.ownerName?.toLowerCase();
        if (!ownerLower) continue;
        const corpId = corpIdByLowerName.get(ownerLower);
        if (corpId === undefined) continue;
        const sys = sysMeta.get(st.solarSystemId);
        matched.push({
          stationId: st.id,
          stationName: st.name,
          solarSystemId: st.solarSystemId,
          solarSystemName: sys?.name ?? `System ${st.solarSystemId}`,
          security: sys?.security ?? 0,
          corporationId: corpId
        });
      }
      matched.sort((a, b) => b.security - a.security || a.stationName.localeCompare(b.stationName));
      return matched.slice(0, 250);
    } catch {
      return [];
    }
  }

  searchTypes(query: string, limit = 40): InvTypeRow[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const tokens = trimmed.split(/\s+/).filter(Boolean).slice(0, 5);
    const tokenSql = tokens.map(() => 't.type_name LIKE ?').join(' AND ');
    const tokenParams = tokens.map((tok) => `%${tok}%`);
    const rows = this.db.all<{
      type_id: number;
      group_id: number;
      type_name: string;
      description: string | null;
      mass: number | null;
      volume: number | null;
      packaged_volume: number | null;
      capacity: number | null;
      market_group_id: number | null;
      published: number;
      group_name: string | null;
      category_id: number | null;
      category_name: string | null;
    }>(
      `SELECT t.*, g.group_name, g.category_id, c.category_name
       FROM sde_inv_types t
       LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
       LEFT JOIN sde_inv_categories c ON c.category_id = g.category_id
       WHERE ${tokenSql} AND t.published = 1
       ORDER BY CASE WHEN LOWER(t.type_name) = LOWER(?) THEN 0
                     WHEN LOWER(t.type_name) LIKE LOWER(?) THEN 1
                     ELSE 2 END,
                LENGTH(t.type_name) ASC
       LIMIT ?`,
      [...tokenParams, trimmed, `${trimmed}%`, limit]
    );
    return rows.map(mapInvTypeRow);
  }

  lookupTypesByNames(names: string[]): Record<string, InvTypeRow> {
    const result: Record<string, InvTypeRow> = {};
    const unique = Array.from(new Set(names.map((n) => n.trim()).filter(Boolean)));
    if (unique.length === 0) return result;

    const batchSize = 200;
    for (let i = 0; i < unique.length; i += batchSize) {
      const slice = unique.slice(i, i + batchSize);
      const placeholders = slice.map(() => '?').join(',');
      const rows = this.db.all<{
        type_id: number;
        group_id: number;
        type_name: string;
        description: string | null;
        mass: number | null;
        volume: number | null;
        packaged_volume: number | null;
        capacity: number | null;
        market_group_id: number | null;
        published: number;
        group_name: string | null;
        category_id: number | null;
        category_name: string | null;
      }>(
        `SELECT t.*, g.group_name, g.category_id, c.category_name
         FROM sde_inv_types t
         LEFT JOIN sde_inv_groups g ON g.group_id = t.group_id
         LEFT JOIN sde_inv_categories c ON c.category_id = g.category_id
         WHERE LOWER(t.type_name) IN (${placeholders})`,
        slice.map((s) => s.toLowerCase())
      );
      for (const row of rows) {
        result[row.type_name.toLowerCase()] = mapInvTypeRow(row);
      }
    }
    return result;
  }

  searchSystems(query: string, limit = 30): SolarSystemRow[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const rows = this.db.all<{
      solar_system_id: number;
      region_id: number;
      constellation_id: number;
      solar_system_name: string;
      security: number;
      x: number;
      y: number;
      z: number;
      sun_type_id: number | null;
      wormhole_class: number | null;
      wormhole_effect: string | null;
      region_name: string | null;
    }>(
      `SELECT s.*, r.region_name
       FROM sde_solar_systems s
       LEFT JOIN sde_regions r ON r.region_id = s.region_id
       WHERE s.solar_system_name LIKE ?
       ORDER BY CASE WHEN LOWER(s.solar_system_name) = LOWER(?) THEN 0
                     WHEN LOWER(s.solar_system_name) LIKE LOWER(?) THEN 1
                     ELSE 2 END,
                s.solar_system_name ASC
       LIMIT ?`,
      [`%${trimmed}%`, trimmed, `${trimmed}%`, limit]
    );
    return rows.map((r) => ({
      solarSystemId: r.solar_system_id,
      regionId: r.region_id,
      constellationId: r.constellation_id,
      solarSystemName: r.solar_system_name,
      security: r.security,
      x: r.x,
      y: r.y,
      z: r.z,
      sunTypeId: r.sun_type_id,
      wormholeClass: r.wormhole_class,
      wormholeEffect: r.wormhole_effect,
      regionName: r.region_name ?? undefined
    }));
  }
}

function mapInvTypeRow(r: {
  type_id: number;
  group_id: number;
  type_name: string;
  description: string | null;
  mass: number | null;
  volume: number | null;
  packaged_volume: number | null;
  capacity: number | null;
  market_group_id: number | null;
  published: number;
  group_name: string | null;
  category_id: number | null;
  category_name: string | null;
}): InvTypeRow {
  return {
    typeId: r.type_id,
    groupId: r.group_id,
    typeName: r.type_name,
    description: r.description,
    mass: r.mass,
    volume: r.volume,
    packagedVolume: r.packaged_volume,
    capacity: r.capacity,
    marketGroupId: r.market_group_id,
    published: r.published,
    groupName: r.group_name ?? undefined,
    categoryId: r.category_id ?? undefined,
    categoryName: r.category_name ?? undefined
  };
}

