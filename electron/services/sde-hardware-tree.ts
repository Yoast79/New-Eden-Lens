import fs from 'fs';

export interface SdeClassification {
  eveCategory: string;
  subCategory: string;
  sizeTier: string | null;
  metaTier: string;
}

interface SdeMarketIndex {
  marketGroups: Map<number, { name: string; parentId: number }>;
  types: Map<number, { marketGroupId: number; metaGroupId: number }>;
}

let cachedIndex: SdeMarketIndex | null = null;

const MAX_SDE_BUFFER_BYTES = 64 * 1024 * 1024;
const MAX_MARKET_GROUPS = 100_000;
const MAX_SDE_TYPES = 1_000_000;
const MAX_STRING_BYTES = 4096;

export function parseFlatBufferIndexBuffer(buf: Buffer): SdeMarketIndex {
  if (buf.length < 8 || buf.length > MAX_SDE_BUFFER_BYTES) {
    throw new Error(`Invalid SDE buffer size: ${buf.length}`);
  }

  const checkRange = (offset: number, size: number) => {
    if (!Number.isInteger(offset) || offset < 0 || offset + size > buf.length) {
      throw new Error(`FlatBuffer out-of-bounds read at offset ${offset} (+${size})`);
    }
  };

  const readTable = (pos: number) => {
    checkRange(pos, 4);
    const vtable = pos - buf.readInt32LE(pos);
    checkRange(vtable, 4);
    const vtableLen = buf.readUInt16LE(vtable);
    if (vtableLen < 4 || vtable + vtableLen > buf.length) {
      throw new Error(`Invalid FlatBuffer vtable length: ${vtableLen}`);
    }
    const fieldOff = (idx: number): number => {
      const slot = 4 + idx * 2;
      if (slot + 2 > vtableLen) return 0;
      const rel = buf.readUInt16LE(vtable + slot);
      if (rel === 0) return 0;
      const abs = pos + rel;
      checkRange(abs, 4);
      return abs;
    };
    return {
      int32(idx: number, def = 0): number {
        const p = fieldOff(idx);
        return p ? buf.readInt32LE(p) : def;
      },
      str(idx: number): string {
        const p = fieldOff(idx);
        if (!p) return '';
        const sp = p + buf.readInt32LE(p);
        checkRange(sp, 4);
        const len = buf.readInt32LE(sp);
        if (len < 0 || len > MAX_STRING_BYTES) {
          throw new Error(`Invalid FlatBuffer string length: ${len}`);
        }
        checkRange(sp + 4, len);
        return buf.toString('utf8', sp + 4, sp + 4 + len);
      },
      vecLen(idx: number, maxLen: number): { vp: number; len: number } | null {
        const p = fieldOff(idx);
        if (!p) return null;
        const vp = p + buf.readInt32LE(p);
        checkRange(vp, 4);
        const len = buf.readInt32LE(vp);
        if (len < 0 || len > maxLen) {
          throw new Error(`Invalid FlatBuffer vector length: ${len} (max ${maxLen})`);
        }
        checkRange(vp + 4, len * 4);
        return { vp, len };
      },
      tableAt(vec: { vp: number; len: number }, i: number) {
        if (i < 0 || i >= vec.len) {
          throw new Error(`FlatBuffer vector index out of range: ${i}`);
        }
        const elem = vec.vp + 4 + i * 4;
        checkRange(elem, 4);
        return readTable(elem + buf.readInt32LE(elem));
      }
    };
  };

  const root = readTable(buf.readInt32LE(0));
  const marketGroups = new Map<number, { name: string; parentId: number }>();
  const mgVec = root.vecLen(8, MAX_MARKET_GROUPS);
  if (mgVec) {
    for (let i = 0; i < mgVec.len; i++) {
      const t = root.tableAt(mgVec, i);
      marketGroups.set(t.int32(0), { name: t.str(1), parentId: t.int32(2, 0) });
    }
  }

  const types = new Map<number, { marketGroupId: number; metaGroupId: number }>();
  const tVec = root.vecLen(1, MAX_SDE_TYPES);
  if (tVec) {
    for (let i = 0; i < tVec.len; i++) {
      const t = root.tableAt(tVec, i);
      types.set(t.int32(0), {
        marketGroupId: t.int32(6, 0),
        metaGroupId: t.int32(7, 0)
      });
    }
  }

  return { marketGroups, types };
}

function readFlatBufferIndex(sdeDatPath: string): SdeMarketIndex {
  const stat = fs.statSync(sdeDatPath);
  if (!stat.isFile() || stat.size > MAX_SDE_BUFFER_BYTES) {
    throw new Error(`Invalid SDE file size: ${stat.size}`);
  }
  return parseFlatBufferIndexBuffer(fs.readFileSync(sdeDatPath));
}

export function getSdeMarketIndex(sdeDatPath: string | null): SdeMarketIndex | null {
  if (cachedIndex) return cachedIndex;
  if (!sdeDatPath || !fs.existsSync(sdeDatPath)) return null;
  try {
    cachedIndex = readFlatBufferIndex(sdeDatPath);
    return cachedIndex;
  } catch (err) {
    console.error('[SdeHardwareTree] Failed to parse sde.dat market groups:', err);
    return null;
  }
}

export function resolveMetaTier(
  sdeMetaGroupId: number | null | undefined,
  dbMetaGroupId: number | null,
  techLevel: number | null,
  metaLevel: number | null
): string {
  const mg = sdeMetaGroupId && sdeMetaGroupId > 0 ? sdeMetaGroupId : dbMetaGroupId;
  if (mg === 15) return 'Abyssal';
  if (mg === 14 || techLevel === 3) return 'Tech III';
  if (mg === 5) return 'Officer';
  if (mg === 6) return 'Deadspace';
  if (mg === 4 || mg === 52 || mg === 63) return 'Faction';
  if (mg === 3) return 'Storyline';
  if (mg === 2 || mg === 53 || techLevel === 2) return 'Tech II';
  if (mg === 19) return metaLevel !== null && metaLevel >= 6 ? 'Faction' : 'Tech I';
  return 'Tech I';
}

function getMarketPath(index: SdeMarketIndex | null, marketGroupId: number | null | undefined): string[] {
  if (!index || !marketGroupId) return [];
  const path: string[] = [];
  let cur = marketGroupId;
  let guard = 0;
  while (cur && index.marketGroups.has(cur) && guard++ < 16) {
    const node = index.marketGroups.get(cur)!;
    path.unshift(node.name);
    cur = node.parentId;
  }
  return path;
}

function detectSizeFallback(typeName: string, groupName: string): string | null {
  if (/\b10000MN\b/i.test(typeName)) return '10000MN';
  if (/\b50000MN\b/i.test(typeName)) return '50000MN';
  if (/\b500MN\b/i.test(typeName)) return '500MN';
  if (/\b100MN\b/i.test(typeName)) return '100MN';
  if (/\b50MN\b/i.test(typeName)) return '50MN';
  if (/\b10MN\b/i.test(typeName)) return '10MN';
  if (/\b5MN\b/i.test(typeName)) return '5MN';
  if (/\b1MN\b/i.test(typeName)) return '1MN';
  if (/\b25000mm\b/i.test(typeName)) return '25000mm';
  if (/\b1600mm\b/i.test(typeName)) return '1600mm';
  if (/\b800mm\b/i.test(typeName)) return '800mm';
  if (/\b400mm\b/i.test(typeName)) return '400mm';
  if (/\b200mm\b/i.test(typeName)) return '200mm';
  if (/\b100mm\b/i.test(typeName)) return '100mm';
  if (/\bX-Large\b|\bExtra Large\b/i.test(typeName)) return 'X-Large';
  if (/\bCapital\b/i.test(typeName)) return 'Capital';
  if (/\bHeavy\b/i.test(typeName) && /(Capacitor Booster|Energy Neutralizer|Energy Nosferatu)/i.test(groupName)) {
    return 'Heavy';
  }
  if (/\bLarge\b/i.test(typeName)) return 'Large';
  if (/\bMedium\b/i.test(typeName)) return 'Medium';
  if (/\bSmall\b/i.test(typeName)) return 'Small';
  if (/\bMicro\b/i.test(typeName)) return 'Micro';
  return null;
}

const SIZE_SEGMENT_MAP: Record<string, string> = {
  Micro: 'Micro',
  Small: 'Small',
  Medium: 'Medium',
  Heavy: 'Heavy',
  Large: 'Large',
  'Extra Large': 'X-Large',
  'X-Large': 'X-Large',
  Capital: 'Capital'
};

function normalizeSizeSegment(seg: string, forTurretOrCapOnly: boolean): string | null {
  if (/^(100mm|200mm|400mm|800mm|1600mm|25000mm) Armor Plate$/i.test(seg)) {
    return seg.split(' ')[0]!;
  }
  if (/^(Small|Medium|Large|Capital) .*(Rig|Rigs)$/i.test(seg)) {
    return seg.split(' ')[0]!;
  }
  const mapped = SIZE_SEGMENT_MAP[seg];
  if (!mapped) return null;
  if (mapped === 'X-Large' && forTurretOrCapOnly) return 'Capital';
  return mapped;
}

function mapGroupFallback(
  typeName: string,
  groupName: string,
  slotKind: 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge',
  categoryId: number,
  metaTier: string
): SdeClassification {
  if (categoryId === 66 || groupName.startsWith('Structure ')) {
    if (slotKind === 'rig') {
      return { eveCategory: 'Rigs', subCategory: 'Structure Rigs', sizeTier: null, metaTier };
    }
    if (slotKind === 'drone') {
      return { eveCategory: 'Drones', subCategory: 'Structure Fighters', sizeTier: null, metaTier };
    }
    if (slotKind === 'charge') {
      return { eveCategory: 'Charges & Scripts', subCategory: 'Structure Charges', sizeTier: null, metaTier };
    }
    return { eveCategory: 'Structure Equipment', subCategory: groupName, sizeTier: null, metaTier };
  }

  if (slotKind === 'subsystem') {
    const sub = groupName.endsWith('s') ? groupName : `${groupName}s`;
    return { eveCategory: 'Subsystems', subCategory: sub, sizeTier: null, metaTier: 'Tech III' };
  }

  if (slotKind === 'rig') {
    const g = groupName.toLowerCase();
    let sub = groupName;
    if (g.includes('armor')) sub = 'Armor Rigs';
    else if (g.includes('navigation') || g.includes('anchor')) sub = 'Astronautic Rigs';
    else if (g.includes('drone')) sub = 'Drone Rigs';
    else if (g.includes('electronic')) sub = 'Electronics Superiority Rigs';
    else if (g.includes('energy weapon')) sub = 'Energy Weapon Rigs';
    else if (g.includes('core')) sub = 'Engineering Rigs';
    else if (g.includes('hybrid')) sub = 'Hybrid Weapon Rigs';
    else if (g.includes('launcher')) sub = 'Missile Launcher Rigs';
    else if (g.includes('projectile')) sub = 'Projectile Weapon Rigs';
    else if (g.includes('resource')) sub = 'Resource Processing Rigs';
    else if (g.includes('scanning')) sub = 'Scanning Rigs';
    else if (g.includes('shield')) sub = 'Shield Rigs';
    else if (g.includes('synchronizer')) sub = 'Synchronizer Rigs';
    else if (g.includes('targeting')) sub = 'Targeting Rigs';
    return { eveCategory: 'Rigs', subCategory: sub, sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }

  if (slotKind === 'drone') {
    if (categoryId === 87) {
      const sizeTier = groupName.includes('Heavy')
        ? 'Heavy'
        : groupName.includes('Support')
          ? 'Support'
          : 'Light';
      return { eveCategory: 'Drones', subCategory: 'Fighters', sizeTier, metaTier };
    }
    if (groupName === 'Combat Drone') {
      const n = typeName.toLowerCase();
      const sizeTier = /garde|curator|warden|bouncer/i.test(n)
        ? 'Sentry'
        : /ogre|praetor|berserker|wasp|gecko/i.test(n)
          ? 'Heavy'
          : /hammerhead|infiltrator|vespa|valkyrie/i.test(n)
            ? 'Medium'
            : 'Light';
      return { eveCategory: 'Drones', subCategory: 'Combat Drones', sizeTier, metaTier };
    }
    const sub = groupName.endsWith('s') ? groupName : `${groupName}s`;
    return { eveCategory: 'Drones', subCategory: sub, sizeTier: null, metaTier };
  }

  if (slotKind === 'charge') {
    const chargePluralMap: Record<string, string> = {
      'Light Missile': 'Light Missiles',
      'Defender Missiles': 'Defender Missiles'
    };
    return {
      eveCategory: 'Charges & Scripts',
      subCategory: chargePluralMap[groupName] ?? groupName,
      sizeTier: detectSizeFallback(typeName, groupName),
      metaTier
    };
  }

  // Fallback for ship modules without marketGroupId (Abyssal, Civilian, deprecated Gang Coordinators, etc.)
  const g = groupName.toLowerCase();
  const n = typeName.toLowerCase();

  if (groupName === 'Propulsion Module') {
    const isMwd = n.includes('microwarpdrive') || /\b(5|50|500|50000)mn\b/.test(n);
    return {
      eveCategory: 'Propulsion',
      subCategory: isMwd ? 'Microwarpdrives' : 'Afterburners',
      sizeTier: detectSizeFallback(typeName, groupName),
      metaTier
    };
  }
  if (groupName === 'Ancillary Shield Booster') {
    return { eveCategory: 'Shield', subCategory: 'Ancillary Shield Boosters', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Shield Booster') {
    return { eveCategory: 'Shield', subCategory: 'Shield Boosters', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Ancillary Armor Repairer') {
    return { eveCategory: 'Hull & Armor', subCategory: 'Ancillary Armor Repairers', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Armor Repair Unit') {
    return { eveCategory: 'Hull & Armor', subCategory: 'Armor Repairers', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Remote Armor Repairer' || groupName === 'Ancillary Remote Armor Repairer') {
    return {
      eveCategory: 'Hull & Armor',
      subCategory: groupName === 'Ancillary Remote Armor Repairer' ? 'Ancillary Remote Armor Repairers' : 'Remote Armor Repairers',
      sizeTier: detectSizeFallback(typeName, groupName),
      metaTier
    };
  }
  if (groupName === 'Remote Shield Booster' || groupName === 'Ancillary Remote Shield Booster') {
    return {
      eveCategory: 'Shield',
      subCategory: groupName === 'Ancillary Remote Shield Booster' ? 'Ancillary Remote Shield Boosters' : 'Remote Shield Boosters',
      sizeTier: detectSizeFallback(typeName, groupName),
      metaTier
    };
  }
  if (groupName === 'Damage Control') {
    return { eveCategory: 'Hull & Armor', subCategory: 'Damage Controls', sizeTier: null, metaTier };
  }
  if (groupName === 'Armor Plate') {
    return { eveCategory: 'Hull & Armor', subCategory: 'Armor Plates', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Shield Extender') {
    return { eveCategory: 'Shield', subCategory: 'Shield Extenders', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Capacitor Battery') {
    return { eveCategory: 'Engineering Equipment', subCategory: 'Capacitor Batteries', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Energy Neutralizer') {
    return { eveCategory: 'Engineering Equipment', subCategory: 'Energy Neutralizers', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Energy Nosferatu') {
    return { eveCategory: 'Engineering Equipment', subCategory: 'Energy Nosferatu', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  }
  if (groupName === 'Warp Scrambler') {
    return {
      eveCategory: 'Electronic Warfare',
      subCategory: n.includes('disruptor') ? 'Warp Disruptors' : 'Warp Scramblers',
      sizeTier: null,
      metaTier
    };
  }
  if (groupName === 'Stasis Web') {
    return { eveCategory: 'Electronic Warfare', subCategory: 'Stasis Webifiers', sizeTier: null, metaTier };
  }
  if (groupName === 'Gyrostabilizer') return { eveCategory: 'Turrets & Launchers', subCategory: 'Gyrostabilizers', sizeTier: null, metaTier };
  if (groupName === 'Heat Sink') return { eveCategory: 'Turrets & Launchers', subCategory: 'Heat Sinks', sizeTier: null, metaTier };
  if (groupName === 'Magnetic Field Stabilizer') return { eveCategory: 'Turrets & Launchers', subCategory: 'Magnetic Field Stabilizers', sizeTier: null, metaTier };
  if (groupName === 'Ballistic Control System') return { eveCategory: 'Turrets & Launchers', subCategory: 'Ballistic Control Systems', sizeTier: null, metaTier };
  if (groupName === 'Entropic Radiation Sink') return { eveCategory: 'Turrets & Launchers', subCategory: 'Entropic Radiation Sinks', sizeTier: null, metaTier };
  if (groupName === 'Vorton Projector Upgrade') return { eveCategory: 'Turrets & Launchers', subCategory: 'Vorton Tuning Systems', sizeTier: null, metaTier };
  if (groupName === 'Drone Damage Modules') return { eveCategory: 'Drone Upgrades', subCategory: 'Drone Damage Amplifiers', sizeTier: null, metaTier };
  if (groupName === 'Drone Navigation Computer') return { eveCategory: 'Drone Upgrades', subCategory: 'Drone Navigation Computers', sizeTier: null, metaTier };
  if (groupName === 'Drone Tracking Modules') return { eveCategory: 'Drone Upgrades', subCategory: 'Omnidirectional Tracking Links', sizeTier: null, metaTier };
  if (groupName === 'Drone Tracking Enhancer') return { eveCategory: 'Drone Upgrades', subCategory: 'Omnidirectional Tracking Enhancers', sizeTier: null, metaTier };
  if (groupName === 'Drone Control Range Module') return { eveCategory: 'Drone Upgrades', subCategory: 'Drone Link Augmentors', sizeTier: null, metaTier };
  if (groupName === 'Fighter Support Unit') return { eveCategory: 'Drone Upgrades', subCategory: 'Fighter Support Units', sizeTier: null, metaTier };
  if (groupName === 'Scan Probe Launcher') return { eveCategory: 'Scanning & Exploration', subCategory: 'Probe Launchers', sizeTier: null, metaTier };
  if (groupName === 'Mining Survey Chipset') return { eveCategory: 'Scanning & Exploration', subCategory: 'Survey Scanners', sizeTier: null, metaTier };
  if (groupName === 'Gang Coordinator') return { eveCategory: 'Fleet Assistance', subCategory: 'Command Processors', sizeTier: null, metaTier };
  if (groupName === 'Siege Module') return { eveCategory: 'Turrets & Launchers', subCategory: 'Siege Modules', sizeTier: null, metaTier };
  if (groupName === 'Strip Miner') {
    return {
      eveCategory: 'Harvesting Equipment',
      subCategory: n.includes('ice harvester') ? 'Ice Harvesters' : 'Strip Miners',
      sizeTier: null,
      metaTier
    };
  }
  if (groupName === 'Mining Laser' || groupName === 'Frequency Mining Laser' || groupName === 'Citizen Mining Laser') {
    return {
      eveCategory: 'Harvesting Equipment',
      subCategory: n.includes('ice mining') ? 'Ice Mining Lasers' : 'Mining Lasers',
      sizeTier: null,
      metaTier
    };
  }
  if (groupName === 'Mining Upgrade') {
    return { eveCategory: 'Harvesting Equipment', subCategory: 'Mining Upgrades', sizeTier: null, metaTier };
  }
  if (g.includes('mining') || g.includes('strip') || g.includes('gas') || g.includes('salvager') || g.includes('tractor') || g.includes('compressor')) {
    return { eveCategory: 'Harvesting Equipment', subCategory: groupName, sizeTier: null, metaTier };
  }
  const fallbackMissileMap: Record<string, string> = {
    'Missile Launcher Rocket': 'Rocket Launchers',
    'Missile Launcher Light': 'Light Missile Launchers',
    'Missile Launcher Rapid Light': 'Rapid Light Missile Launchers',
    'Missile Launcher Heavy Assault': 'Heavy Assault Missile Launchers',
    'Missile Launcher Heavy': 'Heavy Missile Launchers',
    'Missile Launcher Rapid Heavy': 'Rapid Heavy Missile Launchers',
    'Missile Launcher Torpedo': 'Torpedo Launchers',
    'Missile Launcher Cruise': 'Cruise Missile Launchers',
    'Missile Launcher Rapid Torpedo': 'Rapid Torpedo Launchers',
    'Missile Launcher XL Torpedo': 'XL Torpedo Launchers',
    'Missile Launcher XL Cruise': 'XL Cruise Launchers',
    'Missile Launcher Defender': 'Defender Launchers',
    'Missile Launcher Bomb': 'Bomb Launchers'
  };
  if (fallbackMissileMap[groupName]) {
    return { eveCategory: 'Turrets & Launchers', subCategory: fallbackMissileMap[groupName]!, sizeTier: null, metaTier };
  }
  if (g.includes('launcher')) return { eveCategory: 'Turrets & Launchers', subCategory: groupName, sizeTier: null, metaTier };
  if (g.includes('festival')) return { eveCategory: 'Special Equipment', subCategory: 'Festival Launchers', sizeTier: null, metaTier };
  if (g.includes('smart bomb')) return { eveCategory: 'Special Equipment', subCategory: 'Smartbombs', sizeTier: detectSizeFallback(typeName, groupName), metaTier };
  if (g.includes('cloak')) return { eveCategory: 'Special Equipment', subCategory: 'Cloaking Devices', sizeTier: null, metaTier };
  if (g.includes('shield')) return { eveCategory: 'Shield', subCategory: groupName, sizeTier: null, metaTier };
  if (g.includes('armor') || g.includes('hull')) return { eveCategory: 'Hull & Armor', subCategory: groupName, sizeTier: null, metaTier };

  return { eveCategory: 'Special Equipment', subCategory: groupName, sizeTier: null, metaTier };
}

export function classifySdeHardwareItem(
  index: SdeMarketIndex | null,
  params: {
    typeId: number;
    typeName: string;
    groupName: string;
    categoryId: number;
    dbMarketGroupId: number | null;
    dbMetaGroupId: number | null;
    techLevel: number | null;
    metaLevel: number | null;
    slotKind: 'high' | 'mid' | 'low' | 'rig' | 'subsystem' | 'drone' | 'charge';
  }
): SdeClassification {
  const sdeInfo = index?.types.get(params.typeId);
  const metaTier = resolveMetaTier(
    sdeInfo?.metaGroupId,
    params.dbMetaGroupId,
    params.techLevel,
    params.metaLevel
  );

  if (params.categoryId === 66 || params.groupName.startsWith('Structure ')) {
    return mapGroupFallback(params.typeName, params.groupName, params.slotKind, params.categoryId, metaTier);
  }

  const effMgId = params.dbMarketGroupId ?? sdeInfo?.marketGroupId ?? 0;
  const path = getMarketPath(index, effMgId);

  if (path.length === 0) {
    return mapGroupFallback(params.typeName, params.groupName, params.slotKind, params.categoryId, metaTier);
  }

  const root = path[0]!;

  // Subsystems
  if (params.slotKind === 'subsystem' || (root === 'Ship and Module Modifications' && path[1] === 'Subsystems')) {
    const sub = params.groupName.endsWith('s') ? params.groupName : `${params.groupName}s`;
    return { eveCategory: 'Subsystems', subCategory: sub, sizeTier: null, metaTier: 'Tech III' };
  }

  // Rigs
  if (params.slotKind === 'rig' || (root === 'Ship and Module Modifications' && path[1] === 'Rigs')) {
    const subCategory = path[2] ?? params.groupName;
    const sizeTier = path[3] ? normalizeSizeSegment(path[3], false) : detectSizeFallback(params.typeName, params.groupName);
    return { eveCategory: 'Rigs', subCategory, sizeTier, metaTier };
  }

  // Drones & Fighters
  if (root === 'Drones' || params.slotKind === 'drone') {
    const sub = path[1] ?? params.groupName;
    if (sub === 'Combat Drones' && path[2]) {
      const sizeTier = path[2].startsWith('Light')
        ? 'Light'
        : path[2].startsWith('Medium')
          ? 'Medium'
          : path[2].startsWith('Heavy')
            ? 'Heavy'
            : path[2].startsWith('Sentry')
              ? 'Sentry'
              : null;
      return { eveCategory: 'Drones', subCategory: 'Combat Drones', sizeTier, metaTier };
    }
    if (sub === 'Hybrid Drones' && path[2]) {
      const sizeTier = path[2].startsWith('Light')
        ? 'Light'
        : path[2].startsWith('Medium')
          ? 'Medium'
          : path[2].startsWith('Heavy')
            ? 'Heavy'
            : null;
      return { eveCategory: 'Drones', subCategory: 'Hybrid Drones', sizeTier, metaTier };
    }
    if (sub === 'Fighters') {
      const fighterLeaf = path[3] ?? path[2] ?? '';
      const isStructure = fighterLeaf.includes('Standup') || path[2] === 'Structure-based Fighters';
      const sizeTier = fighterLeaf.includes('Heavy')
        ? 'Heavy'
        : fighterLeaf.includes('Support')
          ? 'Support'
          : fighterLeaf.includes('Light')
            ? 'Light'
            : null;
      return {
        eveCategory: 'Drones',
        subCategory: isStructure ? 'Structure Fighters' : 'Fighters',
        sizeTier,
        metaTier
      };
    }
    return { eveCategory: 'Drones', subCategory: sub, sizeTier: null, metaTier };
  }

  // Charges & Scripts
  if (root === 'Ammunition & Charges' || params.slotKind === 'charge') {
    if (root === 'Special Edition Assets') {
      return { eveCategory: 'Charges & Scripts', subCategory: 'Festival Charges', sizeTier: null, metaTier };
    }
    const l1 = path[1] ?? params.groupName;
    if (l1 === 'Structure Guided Bombs') {
      return { eveCategory: 'Charges & Scripts', subCategory: 'Structure Charges', sizeTier: null, metaTier };
    }
    if (l1 === 'Missiles') {
      const missileMap: Record<string, string> = {
        Defender: 'Defender Missiles',
        'Auto-Targeting': 'Auto-Targeting Missiles'
      };
      const rawSub = path[2] ?? params.groupName;
      const subCategory = missileMap[rawSub] ?? rawSub;
      return { eveCategory: 'Charges & Scripts', subCategory, sizeTier: null, metaTier };
    }
    if (['Frequency Crystals', 'Hybrid Charges', 'Projectile Ammo', 'Exotic Plasma Charges', 'Condenser Packs'].includes(l1)) {
      const leafSize = path[path.length - 1] ?? '';
      const sizeTier = normalizeSizeSegment(leafSize, false);
      return { eveCategory: 'Charges & Scripts', subCategory: l1, sizeTier, metaTier };
    }
    if (l1 === 'Probes') {
      return { eveCategory: 'Charges & Scripts', subCategory: path[2] ?? 'Probes', sizeTier: null, metaTier };
    }
    if (l1 === 'Command Burst Charges') {
      return { eveCategory: 'Charges & Scripts', subCategory: 'Command Burst Charges', sizeTier: null, metaTier };
    }
    if (l1 === 'Mining Crystals') {
      return { eveCategory: 'Charges & Scripts', subCategory: 'Mining Crystals', sizeTier: null, metaTier };
    }
    return { eveCategory: 'Charges & Scripts', subCategory: l1, sizeTier: null, metaTier };
  }

  // Special Edition modules (Festival Launchers)
  if (root === 'Special Edition Assets') {
    return { eveCategory: 'Special Equipment', subCategory: 'Festival Launchers', sizeTier: null, metaTier };
  }

  // Ship Equipment
  if (root === 'Ship Equipment') {
    const l1 = path[1] ?? '';
    const l2 = path[2] ?? '';
    const l3 = path[3] ?? '';

    if (l1 === 'Hull & Armor') {
      if (l2 === 'Armor Repairers' && params.groupName === 'Ancillary Armor Repairer') {
        return {
          eveCategory: 'Hull & Armor',
          subCategory: 'Ancillary Armor Repairers',
          sizeTier: normalizeSizeSegment(l3, false),
          metaTier
        };
      }
      if (l2 === 'Remote Armor Repairers' && params.groupName === 'Ancillary Remote Armor Repairer') {
        return {
          eveCategory: 'Hull & Armor',
          subCategory: 'Ancillary Remote Armor Repairers',
          sizeTier: normalizeSizeSegment(l3, false),
          metaTier
        };
      }
      if (l2 === 'Hull Upgrades') {
        if (l3 === 'Nanofiber Internal Structures') {
          return { eveCategory: 'Propulsion', subCategory: 'Nanofiber Internal Structures', sizeTier: null, metaTier };
        }
        return {
          eveCategory: 'Hull & Armor',
          subCategory: l3 || params.groupName,
          sizeTier: null,
          metaTier
        };
      }
      if (l2 === 'Armor Resistance Coatings') {
        return { eveCategory: 'Hull & Armor', subCategory: 'Resistance Platings', sizeTier: null, metaTier };
      }
      if (l2 === 'Energized Armor Resistance Membranes' || l2 === 'Layered Energized Armor Membranes') {
        return { eveCategory: 'Hull & Armor', subCategory: 'Energized Armor Membranes', sizeTier: null, metaTier };
      }
      const sizeTier = l3 ? normalizeSizeSegment(l3, false) : null;
      return { eveCategory: 'Hull & Armor', subCategory: l2, sizeTier, metaTier };
    }

    if (l1 === 'Shield') {
      if (l2 === 'Shield Boosters') {
        if (l3 === 'Boost Amplifiers') {
          return { eveCategory: 'Shield', subCategory: 'Shield Boost Amplifiers', sizeTier: null, metaTier };
        }
        if (params.groupName === 'Ancillary Shield Booster') {
          return {
            eveCategory: 'Shield',
            subCategory: 'Ancillary Shield Boosters',
            sizeTier: normalizeSizeSegment(l3, false),
            metaTier
          };
        }
        return {
          eveCategory: 'Shield',
          subCategory: 'Shield Boosters',
          sizeTier: normalizeSizeSegment(l3, false),
          metaTier
        };
      }
      if (l2 === 'Remote Shield Boosters' && params.groupName === 'Ancillary Remote Shield Booster') {
        return {
          eveCategory: 'Shield',
          subCategory: 'Ancillary Remote Shield Boosters',
          sizeTier: normalizeSizeSegment(l3, false),
          metaTier
        };
      }
      const sizeTier = l3 ? normalizeSizeSegment(l3, false) : null;
      return { eveCategory: 'Shield', subCategory: l2, sizeTier, metaTier };
    }

    if (l1 === 'Propulsion') {
      if (l2 === 'Afterburners' || l2 === 'Microwarpdrives') {
        return {
          eveCategory: 'Propulsion',
          subCategory: l2,
          sizeTier: detectSizeFallback(params.typeName, params.groupName),
          metaTier
        };
      }
      if (l2 === 'Propulsion Upgrades') {
        if (l3 === 'Interdiction Nullifiers' || l3 === 'Warp Core Stabilizers') {
          return { eveCategory: 'Electronic Warfare', subCategory: l3, sizeTier: null, metaTier };
        }
        const subMap: Record<string, string> = {
          'Inertial Stabilizers': 'Inertia Stabilizers',
          Overdrives: 'Overdrive Injector Systems',
          'Jump Economizers': 'Jump Drive Economizers',
          'Warp Accelerators': 'Warp Accelerators'
        };
        return { eveCategory: 'Propulsion', subCategory: subMap[l3] ?? l3, sizeTier: null, metaTier };
      }
      const sizeTier = l2 === 'Micro Jump Drives' ? detectSizeFallback(params.typeName, params.groupName) : null;
      return { eveCategory: 'Propulsion', subCategory: l2, sizeTier, metaTier };
    }

    if (l1 === 'Engineering Equipment') {
      const subName = l2 === 'Auxiliary Power Controls' ? 'Auxiliary Power Cores' : l2;
      const sizeTier = l3 ? normalizeSizeSegment(l3, false) : null;
      return { eveCategory: 'Engineering Equipment', subCategory: subName, sizeTier, metaTier };
    }

    if (l1 === 'Turrets & Launchers') {
      if (l2 === 'Energy Turrets' || l2 === 'Hybrid Turrets' || l2 === 'Projectile Turrets' || l2 === 'Precursor Turrets') {
        const subCategory = l3 || l2;
        const sizeLeaf = path[4] ?? '';
        const sizeTier = sizeLeaf ? normalizeSizeSegment(sizeLeaf, true) : null;
        return { eveCategory: 'Turrets & Launchers', subCategory, sizeTier, metaTier };
      }
      if (l2 === 'Vorton Projectors') {
        return {
          eveCategory: 'Turrets & Launchers',
          subCategory: 'Vorton Projectors',
          sizeTier: l3 ? normalizeSizeSegment(l3, false) : null,
          metaTier
        };
      }
      if (l2 === 'Breacher Pod Launchers') {
        return {
          eveCategory: 'Turrets & Launchers',
          subCategory: 'Breacher Pod Launchers',
          sizeTier: detectSizeFallback(params.typeName, params.groupName),
          metaTier
        };
      }
      if (l2 === 'Missile Launchers') {
        const launcherMap: Record<string, string> = {
          'Rocket Launchers': 'Rocket Launchers',
          'Light Missile Launchers': 'Light Missile Launchers',
          'Rapid Light Missile Launchers': 'Rapid Light Missile Launchers',
          'Heavy Assault Launchers': 'Heavy Assault Missile Launchers',
          'Heavy Launchers': 'Heavy Missile Launchers',
          'Rapid Heavy Missile Launchers': 'Rapid Heavy Missile Launchers',
          'Torpedo Launchers': 'Torpedo Launchers',
          'Cruise Launchers': 'Cruise Missile Launchers',
          'Rapid Torpedo Launchers': 'Rapid Torpedo Launchers',
          'Defender Launchers': 'Defender Launchers'
        };
        if (l3 === 'XL Launchers') {
          const isCruise = params.groupName.includes('Cruise');
          return {
            eveCategory: 'Turrets & Launchers',
            subCategory: isCruise ? 'XL Cruise Launchers' : 'XL Torpedo Launchers',
            sizeTier: null,
            metaTier
          };
        }
        return {
          eveCategory: 'Turrets & Launchers',
          subCategory: launcherMap[l3] ?? l3,
          sizeTier: null,
          metaTier
        };
      }
      if (l2 === 'Weapon Upgrades') {
        return { eveCategory: 'Turrets & Launchers', subCategory: l3 || 'Weapon Upgrades', sizeTier: null, metaTier };
      }
      return { eveCategory: 'Turrets & Launchers', subCategory: l2, sizeTier: null, metaTier };
    }

    if (l1 === 'Electronic Warfare') {
      if (l2 === 'Electronic Counter Measures') {
        return {
          eveCategory: 'Electronic Warfare',
          subCategory: l3 === 'Signal Distortion Amplifier' ? 'Signal Distortion Amplifiers' : 'ECM',
          sizeTier: null,
          metaTier
        };
      }
      if (l2 === 'ECM Bursts') {
        return { eveCategory: 'Electronic Warfare', subCategory: 'Burst Jammers', sizeTier: null, metaTier };
      }
      if (l2 === 'Signature Suppressor') {
        return { eveCategory: 'Electronic Warfare', subCategory: 'Signature Suppressors', sizeTier: null, metaTier };
      }
      if (l2 === 'Weapon Disruptors') {
        const sub = params.typeName.toLowerCase().includes('guidance')
          ? 'Guidance Disruptors'
          : 'Tracking Disruptors';
        return { eveCategory: 'Electronic Warfare', subCategory: sub, sizeTier: null, metaTier };
      }
      return { eveCategory: 'Electronic Warfare', subCategory: l2, sizeTier: null, metaTier };
    }

    if (l1 === 'Electronics and Sensor Upgrades') {
      if (l2 === 'CPU Upgrades') {
        return { eveCategory: 'Engineering Equipment', subCategory: 'Co-Processors', sizeTier: null, metaTier };
      }
      if (l2 === 'Tractor Beams') {
        return { eveCategory: 'Harvesting Equipment', subCategory: 'Tractor Beams', sizeTier: null, metaTier };
      }
      if (l2 === 'Sensor Boosters' || l2 === 'Remote Sensor Boosters' || l2 === 'Signal Amplifiers') {
        return { eveCategory: 'Electronic Warfare', subCategory: l2, sizeTier: null, metaTier };
      }
      return { eveCategory: 'Special Equipment', subCategory: l2, sizeTier: null, metaTier };
    }

    if (l1 === 'Scanning Equipment') {
      const scanMap: Record<string, string> = {
        Analyzers: 'Data & Relic Analyzers',
        'Mining Survey Chipsets': 'Survey Scanners',
        'Scan Probe Launchers': 'Probe Launchers'
      };
      return { eveCategory: 'Scanning & Exploration', subCategory: scanMap[l2] ?? l2, sizeTier: null, metaTier };
    }

    if (l1 === 'Fleet Assistance Modules') {
      return { eveCategory: 'Fleet Assistance', subCategory: l2, sizeTier: null, metaTier };
    }

    if (l1 === 'Harvest Equipment' || l1 === 'Compressors') {
      return { eveCategory: 'Harvesting Equipment', subCategory: l2 || 'Compressors', sizeTier: null, metaTier };
    }

    if (l1 === 'Drone Upgrades') {
      const droneUpMap: Record<string, string> = {
        'Drone Damage Modules': 'Drone Damage Amplifiers',
        'Drone Control Range Module': 'Drone Link Augmentors',
        'Drone Navigation Computer': 'Drone Navigation Computers',
        'Drone Tracking Modules': 'Omnidirectional Tracking Links',
        'Drone Tracking Enhancer': 'Omnidirectional Tracking Enhancers',
        'Fighter Support Unit': 'Fighter Support Units'
      };
      return {
        eveCategory: 'Drone Upgrades',
        subCategory: droneUpMap[params.groupName] ?? params.groupName,
        sizeTier: null,
        metaTier
      };
    }

    if (l1 === 'Smartbombs') {
      return {
        eveCategory: 'Special Equipment',
        subCategory: 'Smartbombs',
        sizeTier: normalizeSizeSegment(l2, false),
        metaTier
      };
    }
  }

  return mapGroupFallback(params.typeName, params.groupName, params.slotKind, params.categoryId, metaTier);
}
