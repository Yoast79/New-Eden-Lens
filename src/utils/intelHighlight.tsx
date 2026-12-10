import React from 'react';

const COMMON_SHIP_NAMES = new Set([
  'avatar', 'erebus', 'leviathan', 'ragnarok', 'nyx', 'aeon', 'wyvern', 'hel', 'vendetta', 'revenant',
  'apostle', 'minokawa', 'ninazu', 'lif', 'thanatos', 'nidhoggur', 'chimera', 'archon',
  'naglfar', 'revelation', 'phoenix', 'moros', 'zirnitra', 'vehement',
  'rorqual', 'orca', 'porpoise', 'ark', 'anshar', 'nomad', 'rhea',
  'redeemer', 'sin', 'panther', 'widow', 'marshal',
  'paladin', 'kronos', 'vargur', 'golem',
  'loki', 'tengu', 'legion', 'proteus',
  'sabre', 'flycatcher', 'eris', 'heretic', 'devoter', 'phobos', 'onyx', 'broadsword',
  'arazu', 'lachesis', 'rapier', 'huginn', 'falcon', 'rook', 'curse', 'pilgrim',
  'hound', 'purifier', 'nemesis', 'manticore',
  'stiletto', 'malediction', 'crow', 'ares', 'claw', 'crusader', 'raptor', 'taranis',
  'astero', 'stratios', 'nestor', 'hecate', 'jackdaw', 'svipul', 'confessor',
  'kikimora', 'vedmak', 'drekavac', 'leshak', 'ikhtur', 'rodiva', 'zarmazd',
  'barghest', 'orthrus', 'garmur', 'machariel', 'cynabal', 'dramiel', 'nightmare', 'phantasm',
  'bhaalgorn', 'ashimmu', 'cruor', 'rattlesnake', 'gila', 'worm', 'vindicator',
  'muninn', 'eagle', 'cerberus', 'ishtar', 'sacrilege', 'zealot', 'vagabond', 'deimos',
  'ferox', 'drake', 'hurricane', 'brutix', 'harbinger', 'myrmidon', 'gnosis', 'praxis',
  'typhoon', 'tempest', 'maelstrom', 'raven', 'rokh', 'scorpion', 'dominix', 'megathron', 'hyperion', 'apocalypse', 'abaddon', 'armageddon',
  'caracal', 'moa', 'osprey', 'scythe', 'stabber', 'rupture', 'thorax', 'vexor', 'omen', 'maller',
  'cormorant', 'coercer', 'thrasher', 'catalyst', 'algos', 'dragoon', 'corax', 'talwar',
  'venture', 'prospect', 'endurance', 'covetor', 'retriever', 'procurer', 'hulk', 'mackinaw', 'skiff',
  'epithal', 'nereus', 'tayra', 'badger', 'bestower', 'sigil', 'wreathe', 'mammoth', 'mastodon', 'impel', 'occator', 'bustard', 'prorator', 'viator', 'crane', 'prowler',
  'tristan', 'atron', 'incursus', 'navitas', 'maulus', 'imicus',
  'merlin', 'kestrel', 'condor', 'bantam', 'griffin', 'heron',
  'rifter', 'slasher', 'breacher', 'burst', 'vigil', 'probe',
  'punisher', 'tormentor', 'executioner', 'inquisitor', 'crucifier', 'magnate',
  'sunesis', 'gnosis', 'praxis', 'apotheosis', 'metamorphosis',
  // Common hull shorthand & fleet/navy abbreviations
  'abso', 'apoc', 'armag', 'geddon', 'strat', 'basi', 'bhaal', 'cata', 'cerb', 'comet', 'corm',
  'domi', 'exec', 'exeq', 'guard', 'hyper', 'inc', 'jag', 'jags', 'kiki', 'lach', 'lesh',
  'mach', 'mael', 'mega', 'mun', 'rev', 'nag', 'phoe', 'nado', 'thanny', 'chimmy', 'arch',
  'pally', 'varg', 'phant', 'rattler', 'retri', 'sac', 'scimi', 'scorp', 'slicer', 'temp', 'typh',
  'vindi', 'zarm',
  'fni', 'oni', 'vni', 'sfi', 'cfi', 'eni', 'hfi', 'hni', 'rfi', 'rni', 'tfi', 'dni', 'ani', 'mni', 'sni', 'cni',
  't3c', 't3d', 'hac', 'hic', 'fax', 'dst', 'jf'
]);

const LONG_SHIP_NAMES = Array.from(COMMON_SHIP_NAMES).filter((n) => n.length >= 4);

function isShipName(lower: string): boolean {
  const base = lower.replace(/'s$/i, '');
  if (COMMON_SHIP_NAMES.has(base)) return true;
  if (base.endsWith('s') && COMMON_SHIP_NAMES.has(base.slice(0, -1))) return true;
  if (base.endsWith('es') && COMMON_SHIP_NAMES.has(base.slice(0, -2))) return true;
  return LONG_SHIP_NAMES.some((ship) => base.includes(ship));
}

export function renderHighlightedIntelMessage(
  message: string,
  systemName: string | null | undefined,
  jumpsAway: number | null | undefined,
  matchedWatches: string[],
  detectedSystems?: Array<{ solarSystemName: string; jumpsAway: number | null }>
): React.ReactNode {
  const convoMatch = /^(.+?)\s+is inviting\s+(.+?)\s+to a conversation\.$/i.exec(message.trim());
  if (convoMatch) {
    return (
      <>
        <span className="rounded bg-fuchsia-500/20 px-1 font-semibold text-fuchsia-300">
          {convoMatch[1]}
        </span>{' '}
        is inviting{' '}
        <span className="rounded bg-emerald-500/20 px-1 font-semibold text-emerald-300">
          {convoMatch[2]}
        </span>{' '}
        to a conversation.
      </>
    );
  }

  const watchSet = new Set(matchedWatches.map((w) => w.toLowerCase()));
  const sysMap = new Map<string, number | null>();
  if (systemName) sysMap.set(systemName.toLowerCase(), jumpsAway ?? null);
  if (detectedSystems) {
    for (const s of detectedSystems) {
      sysMap.set(s.solarSystemName.toLowerCase(), s.jumpsAway ?? null);
    }
  }

  const tokens = message.split(/(\s+)/);
  return tokens.map((tok, idx) => {
    if (/^\s+$/.test(tok)) return tok;
    const clean = tok.replace(/^[^a-zA-Z0-9-]+|[^a-zA-Z0-9-]+$/g, '');
    const lower = clean.toLowerCase();
    if (!lower) return tok;

    if (sysMap.has(lower)) {
      const sysJumps = sysMap.get(lower);
      return (
        <span key={idx} className="rounded bg-yellow-500/20 px-1 font-semibold text-yellow-300">
          {tok}
          {sysJumps !== null && sysJumps !== undefined
            ? ` (${sysJumps} ${sysJumps === 1 ? 'jump' : 'jumps'})`
            : ''}
        </span>
      );
    }

    if (watchSet.has(lower) || matchedWatches.some((w) => lower.includes(w.toLowerCase()))) {
      return (
        <span key={idx} className="rounded bg-eve-danger/20 px-1 font-semibold text-eve-danger">
          {tok}
        </span>
      );
    }

    if (isShipName(lower)) {
      return (
        <span key={idx} className="rounded bg-sky-500/20 px-1 font-semibold text-sky-300">
          {tok}
        </span>
      );
    }

    return tok;
  });
}
