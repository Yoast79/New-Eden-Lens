#!/usr/bin/env node
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_FILE = path.join(ROOT, 'electron', 'data', 'gate_distances.json');
const CACHE_FILE = path.join(ROOT, 'electron', 'data', '.gate_db_cache.json');

const ESI_BASE = 'https://esi.evetech.net/latest';
const USER_AGENT = 'New-Eden-Lens Gate Database Builder';
const AU_IN_METERS = 149_597_870_700;
const CONCURRENCY = 12;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function fetchJsonWithRetry(url, attempt = 1) {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json'
      }
    });

    if (res.status === 420 || res.status === 429 || res.status >= 500) {
      if (attempt >= 6) throw new Error(`HTTP ${res.status} for ${url}`);
      const retryAfter = Number(res.headers.get('retry-after') || 0);
      const backoff = retryAfter > 0 ? retryAfter * 1000 : Math.min(30_000, 500 * 2 ** (attempt - 1));
      await sleep(backoff);
      return fetchJsonWithRetry(url, attempt + 1);
    }

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} for ${url}`);
    }
    return await res.json();
  } catch (err) {
    if (attempt >= 6) throw err;
    await sleep(Math.min(20_000, 500 * 2 ** (attempt - 1)));
    return fetchJsonWithRetry(url, attempt + 1);
  }
}

async function runPool(items, workerFn, concurrency = CONCURRENCY) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const current = idx++;
      await workerFn(items[current], current);
    }
  });
  await Promise.all(workers);
}

function loadCache() {
  if (fs.existsSync(CACHE_FILE)) {
    try {
      return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    } catch {
      // ignore corrupt cache
    }
  }
  return { systems: {}, stargates: {} };
}

function saveCache(cache) {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache));
}

async function main() {
  console.log('Fetching solar system IDs from ESI...');
  const systemIds = await fetchJsonWithRetry(`${ESI_BASE}/universe/systems/`);
  console.log(`Found ${systemIds.length} solar systems.`);

  const cache = loadCache();
  const missingSystems = systemIds.filter((id) => !cache.systems[String(id)]);
  let sysDone = systemIds.length - missingSystems.length;

  if (missingSystems.length > 0) {
    await runPool(missingSystems, async (sysId) => {
      const data = await fetchJsonWithRetry(`${ESI_BASE}/universe/systems/${sysId}/`);
      cache.systems[String(sysId)] = {
        system_id: data.system_id,
        name: data.name,
        security: data.security_status,
        stargates: Array.isArray(data.stargates) ? data.stargates : []
      };
      sysDone++;
      if (sysDone % 250 === 0 || sysDone === systemIds.length) {
        console.log(`[Systems: ${sysDone}/${systemIds.length}]`);
        saveCache(cache);
      }
    });
    saveCache(cache);
  } else {
    console.log(`[Systems: ${sysDone}/${systemIds.length}] (cached)`);
  }

  const allGateIds = new Set();
  for (const sys of Object.values(cache.systems)) {
    for (const gid of sys.stargates || []) {
      allGateIds.add(gid);
    }
  }
  const gateIdList = Array.from(allGateIds);
  const missingGates = gateIdList.filter((id) => !cache.stargates[String(id)]);
  let gateDone = gateIdList.length - missingGates.length;

  if (missingGates.length > 0) {
    await runPool(missingGates, async (gateId) => {
      const data = await fetchJsonWithRetry(`${ESI_BASE}/universe/stargates/${gateId}/`);
      cache.stargates[String(gateId)] = {
        stargate_id: data.stargate_id,
        name: data.name,
        system_id: data.system_id,
        dest_system_id: data.destination?.system_id ?? null,
        dest_gate_id: data.destination?.stargate_id ?? null,
        position: data.position ?? { x: 0, y: 0, z: 0 }
      };
      gateDone++;
      if (gateDone % 500 === 0 || gateDone === gateIdList.length) {
        console.log(`[Stargates: ${gateDone}/${gateIdList.length}]`);
        saveCache(cache);
      }
    });
    saveCache(cache);
  } else {
    console.log(`[Stargates: ${gateDone}/${gateIdList.length}] (cached)`);
  }

  console.log('Computing pairwise stargate distances...');
  const outputSystems = {};
  for (const [sysIdStr, sys] of Object.entries(cache.systems)) {
    const gatesObj = {};
    const gateList = [];
    for (const gid of sys.stargates || []) {
      const g = cache.stargates[String(gid)];
      if (!g) continue;
      gatesObj[String(gid)] = {
        name: g.name,
        dest_system_id: g.dest_system_id,
        dest_gate_id: g.dest_gate_id,
        position: g.position
      };
      gateList.push(g);
    }

    const distancesObj = {};
    if (gateList.length >= 2) {
      for (let i = 0; i < gateList.length; i++) {
        for (let j = 0; j < gateList.length; j++) {
          if (i === j) continue;
          const a = gateList[i];
          const b = gateList[j];
          const dx = (b.position.x ?? 0) - (a.position.x ?? 0);
          const dy = (b.position.y ?? 0) - (a.position.y ?? 0);
          const dz = (b.position.z ?? 0) - (a.position.z ?? 0);
          const distMeters = Math.sqrt(dx * dx + dy * dy + dz * dz);
          const distAu = distMeters / AU_IN_METERS;
          distancesObj[`${a.stargate_id}->${b.stargate_id}`] = {
            from_system_id: a.dest_system_id,
            to_system_id: b.dest_system_id,
            distance_au: Number(distAu.toFixed(6)),
            distance_m: Math.round(distMeters)
          };
        }
      }
    }

    outputSystems[sysIdStr] = {
      name: sys.name,
      security: sys.security,
      gates: gatesObj,
      distances: distancesObj
    };
  }

  const finalJson = {
    generated_at: new Date().toISOString(),
    au_in_meters: AU_IN_METERS,
    systems: outputSystems
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, JSON.stringify(finalJson));
  console.log(`Wrote ${OUT_FILE} (${Object.keys(outputSystems).length} systems).`);
}

main().catch((err) => {
  console.error('Failed to build gate database:', err);
  process.exit(1);
});
