import fs from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://sde.evetech.net/tranquility/latest/';
const OUT_FILE = path.resolve('data/npc_directory.json');

async function fetchJsonl(filename) {
  const res = await fetch(`${BASE}${filename}`);
  if (!res.ok) throw new Error(`Failed to fetch ${filename}: ${res.status}`);
  const text = await res.text();
  return text
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

async function main() {
  console.log('Downloading CCP SDE tables...');
  const [factionsRaw, corpsRaw, charsRaw, stationsRaw, systemsRaw, divisionsRaw, agentTypesRaw] = await Promise.all([
    fetchJsonl('factions.jsonl'),
    fetchJsonl('npcCorporations.jsonl'),
    fetchJsonl('npcCharacters.jsonl'),
    fetchJsonl('npcStations.jsonl'),
    fetchJsonl('mapSolarSystems.jsonl'),
    fetchJsonl('npcCorporationDivisions.jsonl'),
    fetchJsonl('agentTypes.jsonl')
  ]);

  const UNREACHABLE_REGIONS = new Set([10000017, 10000019, 10000004]);
  const unreachableSystems = new Set();
  for (const sys of systemsRaw) {
    const sid = sys.solarSystemID ?? sys._key;
    if (sid && UNREACHABLE_REGIONS.has(sys.regionID)) unreachableSystems.add(sid);
  }

  const divisionMap = new Map();
  for (const d of divisionsRaw) {
    const id = d.divisionID ?? d._key;
    const name = d.name?.en ?? d.name ?? `Division ${id}`;
    if (id !== undefined) divisionMap.set(id, name);
  }

  const agentTypeMap = new Map();
  for (const t of agentTypesRaw) {
    const id = t.agentTypeID ?? t._key;
    const name = t.name ?? `Type ${id}`;
    if (id !== undefined) agentTypeMap.set(id, name);
  }

  const stationToSystem = new Map();
  for (const s of stationsRaw) {
    const sid = s.stationID ?? s._key;
    if (sid && s.solarSystemID) stationToSystem.set(sid, s.solarSystemID);
  }

  const factionsMap = new Map();
  for (const f of factionsRaw) {
    const fid = f.factionID ?? f._key;
    const name = f.name?.en ?? f.name;
    if (!fid || !name) continue;
    factionsMap.set(fid, {
      faction_id: fid,
      name,
      corporations: []
    });
  }

  const corpsMap = new Map();
  for (const c of corpsRaw) {
    const cid = c.corporationID ?? c._key;
    const fid = c.factionID;
    const name = c.name?.en ?? c.name;
    if (!cid || !name) continue;
    const corpObj = {
      corporation_id: cid,
      name,
      hq_station_id: c.stationID ?? null,
      agents: []
    };
    corpsMap.set(cid, corpObj);
    if (fid && factionsMap.has(fid)) {
      factionsMap.get(fid).corporations.push(corpObj);
    }
  }

  let agentCount = 0;
  for (const ch of charsRaw) {
    if (!ch.agent) continue;
    const agentId = ch.characterID ?? ch._key;
    const corpId = ch.corporationID;
    const corp = corpsMap.get(corpId);
    if (!corp) continue;

    const stationId = ch.locationID ?? null;
    const systemId = stationId ? (stationToSystem.get(stationId) ?? null) : null;
    if (systemId && unreachableSystems.has(systemId)) continue;

    corp.agents.push({
      agent_id: agentId,
      name: ch.name?.en ?? ch.name ?? `Agent ${agentId}`,
      level: ch.agent.level ?? 1,
      division: divisionMap.get(ch.agent.divisionID) ?? `Division ${ch.agent.divisionID}`,
      type: agentTypeMap.get(ch.agent.agentTypeID) ?? `Type ${ch.agent.agentTypeID}`,
      is_locator: Boolean(ch.agent.isLocator),
      station_id: stationId,
      system_id: systemId
    });
    agentCount++;
  }

  const output = {
    factions: Array.from(factionsMap.values()).filter((f) => f.corporations.length > 0)
  };

  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await fs.writeFile(OUT_FILE, JSON.stringify(output, null, 2));
  console.log(`Saved ${OUT_FILE}: ${output.factions.length} factions, ${corpsMap.size} corps, ${agentCount} agents.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
