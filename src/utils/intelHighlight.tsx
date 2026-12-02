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
  'epithal', 'nereus', 'tayra', 'badger', 'bestower', 'sigil', 'wreathe', 'mammoth', 'mastodon', 'impel', 'occator', 'bustard', 'prorator', 'viator', 'crane', 'prowler'
]);

function isShipName(lower: string): boolean {
  if (COMMON_SHIP_NAMES.has(lower)) return true;
  if (lower.endsWith('s') && COMMON_SHIP_NAMES.has(lower.slice(0, -1))) return true;
  if (lower.endsWith('es') && COMMON_SHIP_NAMES.has(lower.slice(0, -2))) return true;
  return false;
}

export function renderHighlightedIntelMessage(
  message: string,
  systemName: string | null | undefined,
  jumpsAway: number | null | undefined,
  matchedWatches: string[]
): React.ReactNode {
  const watchSet = new Set(matchedWatches.map((w) => w.toLowerCase()));
  const sysLower = systemName?.toLowerCase() ?? null;

  const tokens = message.split(/(\s+)/);
  return tokens.map((tok, idx) => {
    if (/^\s+$/.test(tok)) return tok;
    const clean = tok.replace(/^[^a-zA-Z0-9-]+|[^a-zA-Z0-9-]+$/g, '');
    const lower = clean.toLowerCase();
    if (!lower) return tok;

    if (sysLower && lower === sysLower) {
      return (
        <span key={idx} className="rounded bg-yellow-500/20 px-1 font-semibold text-yellow-300">
          {tok}
          {jumpsAway !== null && jumpsAway !== undefined
            ? ` (${jumpsAway} ${jumpsAway === 1 ? 'jump' : 'jumps'})`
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
