export const REQ_SKILL_DOGMA_PAIRS: ReadonlyArray<readonly [number, number]> = [
  [182, 277],
  [183, 278],
  [184, 279],
  [1285, 1286],
  [1289, 1287],
  [1290, 1288]
];

export const REQ_SKILL_DOGMA_ATTR_IDS: readonly number[] = REQ_SKILL_DOGMA_PAIRS.flatMap(
  ([skillAttrId, levelAttrId]) => [skillAttrId, levelAttrId]
);

const ROMAN_LEVELS = ['', 'I', 'II', 'III', 'IV', 'V'] as const;

export function formatSkillLevelRoman(level: number): string {
  return ROMAN_LEVELS[level] ?? String(level);
}

export const EXTRACTION_PLAN_TEMPLATES_KEY = 'eveLens:spExtractionPlanTemplates:v1';

export interface ExtractionPlanConfig {
  keepSpM: number;
  extractAll: boolean;
  selectedSkillIds: number[];
}

export interface ExtractionPlanTemplate {
  id: string;
  name: string;
  skillIds: number[];
  isDefault?: boolean;
}

export function setDefaultExtractionPlan(
  templates: ReadonlyArray<ExtractionPlanTemplate>,
  planId: string | null
): ExtractionPlanTemplate[] {
  return templates.map((t) => ({
    ...t,
    isDefault: planId !== null && t.id === planId
  }));
}

export function getDefaultExtractionPlan(
  templates: ReadonlyArray<ExtractionPlanTemplate>
): ExtractionPlanTemplate | null {
  return templates.find((t) => t.isDefault === true) ?? null;
}

export function applyExtractionPlanTemplate<T extends ExtractionPlanConfig>(
  plan: T,
  template: ExtractionPlanTemplate
): T {
  return {
    ...plan,
    extractAll: false,
    selectedSkillIds: Array.from(new Set(template.skillIds))
  };
}

export function formatExtractionPlanForEve(
  skills: ReadonlyArray<{ skillId: number; skillName: string; trainedLevel?: number }>,
  prereqMap: ReadonlyMap<number, ReadonlyArray<{ skillId: number; requiredLevel: number }>>,
  onlyMissing = false
): string {
  const ordered = sortSkillsByDependency(skills, prereqMap);
  const lines: string[] = [];
  for (const s of ordered) {
    const startLvl = onlyMissing ? Math.max(1, (s.trainedLevel ?? 0) + 1) : 1;
    for (let lvl = startLvl; lvl <= 5; lvl++) {
      lines.push(`${s.skillName} ${formatSkillLevelRoman(lvl)}`);
    }
  }
  return lines.join('\n');
}

export const FARM_ECONOMICS_KEY = 'eveLens:spFarmEconomics:v1';

export type OmegaFundingMode =
  | 'plex_1m'
  | 'plex_3m'
  | 'plex_6m'
  | 'plex_12m'
  | 'plex_24m'
  | 'plex_custom'
  | 'mptc'
  | 'cash_zero';

export type ExtractorSourceMode =
  | 'jita_sell'
  | 'jita_buy'
  | 'nes_195'
  | 'nes_sale_112'
  | 'custom';

export type MptcSourceMode =
  | 'jita_sell'
  | 'jita_buy'
  | 'nes_350'
  | 'nes_250'
  | 'custom_plex'
  | 'custom_isk'
  | 'bundle_zero';

export type FarmSlotKind = 'omega' | 'mptc';

export type InjectorSellMode = 'jita_sell' | 'jita_buy' | 'custom';

export interface SkillFarmEconomicsConfig {
  omegaMode: OmegaFundingMode;
  customPlexPerMonth: number;
  mptcSource?: MptcSourceMode;
  customMptcPlex?: number;
  customMptcIsk?: number;
  extractorSource: ExtractorSourceMode;
  customExtractorIsk: number;
  injectorMode: InjectorSellMode;
  customInjectorIsk: number;
  salesTaxPct: number;
  brokerFeePct: number;
  includeWeeklyNesSp: boolean;
}

export interface SkillFarmMarketQuotes {
  plexSell: number;
  extractorSell: number;
  extractorBuy: number;
  injectorSell: number;
  injectorBuy: number;
  mptcSell: number;
  mptcBuy?: number;
}

export interface SkillFarmEconomicsResult {
  omegaPlexPerMonth: number;
  monthlySlotCostIsk: number;
  extractorCostIsk: number;
  injectorGrossIsk: number;
  injectorNetIsk: number;
  netMarginPerInjectorIsk: number;
  monthlySp: number;
  monthlyInjectors: number;
  grossMonthlyProfitIsk: number;
  netMonthlyProfitIsk: number;
  maxPlexBreakEven: number | null;
}

export interface PilotAttributesSimple {
  per: number;
  wil: number;
  int: number;
  mem: number;
  cha: number;
}

export const DEFAULT_FARM_ECONOMICS: SkillFarmEconomicsConfig = {
  omegaMode: 'plex_12m',
  customPlexPerMonth: 275,
  mptcSource: 'jita_sell',
  customMptcPlex: 350,
  customMptcIsk: 2_000_000_000,
  extractorSource: 'jita_sell',
  customExtractorIsk: 450_000_000,
  injectorMode: 'jita_sell',
  customInjectorIsk: 900_000_000,
  salesTaxPct: 3.6,
  brokerFeePct: 1.5,
  includeWeeklyNesSp: false
};

const OMEGA_PLEX_BY_MODE: Record<OmegaFundingMode, number> = {
  plex_1m: 500,
  plex_3m: 400,
  plex_6m: 350,
  plex_12m: 300,
  plex_24m: 275,
  plex_custom: 0,
  mptc: 0,
  cash_zero: 0
};

function readAttrValue(attrs: PilotAttributesSimple, name: string): number | null {
  const k = name.trim().toLowerCase();
  if (k.startsWith('per')) return attrs.per;
  if (k.startsWith('wil')) return attrs.wil;
  if (k.startsWith('int')) return attrs.int;
  if (k.startsWith('mem')) return attrs.mem;
  if (k.startsWith('cha')) return attrs.cha;
  return null;
}

/**
 * Computes EVE SP/hr from pilot attributes: 60 * (primary + secondary / 2).
 */
export function computePilotSpPerHour(
  attributes: PilotAttributesSimple | null,
  primaryAttrName?: string | null,
  secondaryAttrName?: string | null
): number {
  if (!attributes) return 2700;
  const p = primaryAttrName ? readAttrValue(attributes, primaryAttrName) : null;
  const s = secondaryAttrName ? readAttrValue(attributes, secondaryAttrName) : null;
  if (p !== null && s !== null) {
    return Math.round(60 * (p + s / 2));
  }
  const sorted = [attributes.per, attributes.wil, attributes.int, attributes.mem, attributes.cha].sort(
    (a, b) => b - a
  );
  return Math.round(60 * (sorted[0] + sorted[1] / 2));
}

/**
 * Computes monthly SP farm slot cost, per-injector net margin, and expected 30-day profit.
 */
export function computeFarmEconomics(
  config: SkillFarmEconomicsConfig,
  quotes: SkillFarmMarketQuotes,
  effectivePlexPrice: number,
  spPerHour = 2700,
  slotKind: FarmSlotKind = 'omega'
): SkillFarmEconomicsResult {
  const brokerRate = Math.max(0, config.brokerFeePct) / 100;
  const salesTaxRate = Math.max(0, config.salesTaxPct) / 100;

  let omegaPlexPerMonth = 0;
  let monthlySlotCostIsk = 0;

  if (slotKind === 'mptc') {
    const mptcSource: MptcSourceMode = config.mptcSource ?? 'jita_sell';
    if (mptcSource === 'nes_350') {
      omegaPlexPerMonth = 350;
      monthlySlotCostIsk = omegaPlexPerMonth * effectivePlexPrice;
    } else if (mptcSource === 'nes_250') {
      omegaPlexPerMonth = 250;
      monthlySlotCostIsk = omegaPlexPerMonth * effectivePlexPrice;
    } else if (mptcSource === 'custom_plex') {
      omegaPlexPerMonth = Math.max(0, config.customMptcPlex ?? 350);
      monthlySlotCostIsk = omegaPlexPerMonth * effectivePlexPrice;
    } else if (mptcSource === 'jita_buy') {
      monthlySlotCostIsk = (quotes.mptcBuy ?? quotes.mptcSell) * (1 + brokerRate);
    } else if (mptcSource === 'jita_sell') {
      monthlySlotCostIsk = quotes.mptcSell;
    } else if (mptcSource === 'custom_isk') {
      monthlySlotCostIsk = Math.max(0, config.customMptcIsk ?? 0);
    } else {
      monthlySlotCostIsk = 0;
    }
  } else {
    omegaPlexPerMonth =
      config.omegaMode === 'plex_custom'
        ? Math.max(0, config.customPlexPerMonth)
        : OMEGA_PLEX_BY_MODE[config.omegaMode];

    monthlySlotCostIsk =
      config.omegaMode === 'cash_zero'
        ? 0
        : config.omegaMode === 'mptc'
          ? quotes.mptcSell
          : omegaPlexPerMonth * effectivePlexPrice;
  }

  let extractorCostIsk = quotes.extractorSell;
  if (config.extractorSource === 'jita_buy') {
    extractorCostIsk = quotes.extractorBuy * (1 + brokerRate);
  } else if (config.extractorSource === 'nes_195') {
    extractorCostIsk = 195 * effectivePlexPrice;
  } else if (config.extractorSource === 'nes_sale_112') {
    extractorCostIsk = 112 * effectivePlexPrice;
  } else if (config.extractorSource === 'custom') {
    extractorCostIsk = Math.max(0, config.customExtractorIsk);
  }

  let injectorGrossIsk = quotes.injectorSell;
  if (config.injectorMode === 'jita_buy') {
    injectorGrossIsk = quotes.injectorBuy;
  } else if (config.injectorMode === 'custom') {
    injectorGrossIsk = Math.max(0, config.customInjectorIsk);
  }

  const injectorFeeRate = salesTaxRate + (config.injectorMode === 'jita_sell' ? brokerRate : 0);
  const injectorNetIsk = injectorGrossIsk * Math.max(0, 1 - injectorFeeRate);
  const netMarginPerInjectorIsk = injectorNetIsk - extractorCostIsk;

  const weeklyNesSpPer30d = config.includeWeeklyNesSp && slotKind === 'omega' ? (15_000 * 30) / 7 : 0;
  const monthlySp = Math.max(0, spPerHour) * 24 * 30 + weeklyNesSpPer30d;
  const monthlyInjectors = monthlySp / 500_000;
  const grossMonthlyProfitIsk = monthlyInjectors * netMarginPerInjectorIsk;
  const netMonthlyProfitIsk = grossMonthlyProfitIsk - monthlySlotCostIsk;
  const maxPlexBreakEven = omegaPlexPerMonth > 0 ? grossMonthlyProfitIsk / omegaPlexPerMonth : null;

  return {
    omegaPlexPerMonth,
    monthlySlotCostIsk,
    extractorCostIsk,
    injectorGrossIsk,
    injectorNetIsk,
    netMarginPerInjectorIsk,
    monthlySp,
    monthlyInjectors,
    grossMonthlyProfitIsk,
    netMonthlyProfitIsk,
    maxPlexBreakEven
  };
}

export function skillPointsForLevel(rank: number, level: number): number {
  if (level <= 0) return 0;
  return Math.ceil(250 * Math.max(1, rank) * Math.pow(32, (level - 1) / 2));
}

export interface SkillLevelProgress {
  level: number;
  fillPct: number;
  spMax: number;
  partialPctInNextLevel: number;
}

/**
 * Computes 0-5 skill level completion percentage across a 5-segment (0..5) bar.
 */
export function computeSkillLevelProgress(
  trainedLevel: number,
  skillpointsInSkill: number,
  rank: number
): SkillLevelProgress {
  const level = Math.max(0, Math.min(5, Math.floor(trainedLevel)));
  const spMax = skillPointsForLevel(rank, 5);
  if (level >= 5) {
    return {
      level: 5,
      fillPct: 100,
      spMax,
      partialPctInNextLevel: 0
    };
  }
  const spCurr = skillPointsForLevel(rank, level);
  const spNext = skillPointsForLevel(rank, level + 1);
  const partial = Math.max(0, Math.min(1, (skillpointsInSkill - spCurr) / Math.max(1, spNext - spCurr)));
  const fillPct = ((level + partial) / 5) * 100;
  return {
    level,
    fillPct,
    spMax,
    partialPctInNextLevel: Math.round(partial * 100)
  };
}

export interface PrereqEdge {
  skillId: number;
  requiredLevel: number;
}

export function buildPrereqMapFromCatalog(
  skills: ReadonlyArray<{ skillId: number; prerequisites?: ReadonlyArray<PrereqEdge> }>
): Map<number, PrereqEdge[]> {
  const map = new Map<number, PrereqEdge[]>();
  for (const sk of skills) {
    if (sk.prerequisites && sk.prerequisites.length > 0) {
      map.set(
        sk.skillId,
        sk.prerequisites.map((p) => ({ skillId: p.skillId, requiredLevel: p.requiredLevel }))
      );
    } else {
      map.set(sk.skillId, []);
    }
  }
  return map;
}

/**
 * Computes cycle-safe prerequisite depth for each skill in the graph (0 = no prerequisites).
 */
export function computeSkillDependencyDepths(
  prereqMap: ReadonlyMap<number, ReadonlyArray<PrereqEdge>>
): Map<number, number> {
  const depths = new Map<number, number>();
  const visiting = new Set<number>();

  const getDepth = (skillId: number): number => {
    const cached = depths.get(skillId);
    if (cached !== undefined) return cached;
    if (visiting.has(skillId)) return 0;

    visiting.add(skillId);
    const prereqs = prereqMap.get(skillId) ?? [];
    let maxParentDepth = -1;
    for (const p of prereqs) {
      if (p.skillId === skillId) continue;
      const d = getDepth(p.skillId);
      if (d > maxParentDepth) maxParentDepth = d;
    }
    visiting.delete(skillId);

    const depth = maxParentDepth + 1;
    depths.set(skillId, depth);
    return depth;
  };

  for (const skillId of prereqMap.keys()) {
    getDepth(skillId);
  }
  return depths;
}

/**
 * Topologically sorts a subset of skills by their full SDE prerequisite DAG (direct + transitive),
 * grouping independent dependency chains deterministically by root ancestor name, then depth, then skill name.
 */
export function sortSkillsByDependency<T extends { skillId: number; skillName: string }>(
  skills: readonly T[],
  prereqMap: ReadonlyMap<number, ReadonlyArray<PrereqEdge>>
): Array<T & { dependencyDepth: number }> {
  if (skills.length === 0) return [];

  const subsetIds = new Set(skills.map((s) => s.skillId));
  const byId = new Map(skills.map((s) => [s.skillId, s]));
  const depths = computeSkillDependencyDepths(prereqMap);

  // Find all transitive ancestors of each skill that are also present in the subset
  const inSubsetPrereqs = new Map<number, number[]>();
  for (const skillId of subsetIds) {
    const found = new Set<number>();
    const visited = new Set<number>([skillId]);
    const stack: number[] = (prereqMap.get(skillId) ?? []).map((p) => p.skillId);

    while (stack.length > 0) {
      const ancId = stack.pop()!;
      if (visited.has(ancId)) continue;
      visited.add(ancId);
      if (subsetIds.has(ancId)) {
        found.add(ancId);
      }
      for (const p of prereqMap.get(ancId) ?? []) {
        if (!visited.has(p.skillId)) {
          stack.push(p.skillId);
        }
      }
    }

    const sortedParents = Array.from(found).sort((a, b) => {
      const da = depths.get(a) ?? 0;
      const db = depths.get(b) ?? 0;
      if (da !== db) return da - db;
      return (byId.get(a)?.skillName ?? '').localeCompare(byId.get(b)?.skillName ?? '');
    });
    inSubsetPrereqs.set(skillId, sortedParents);
  }

  // Group independent chains by earliest root ancestor name in the subset
  const rootKeyMemo = new Map<number, string>();
  const rootVisiting = new Set<number>();
  const getRootKey = (skillId: number): string => {
    const cached = rootKeyMemo.get(skillId);
    if (cached !== undefined) return cached;
    if (rootVisiting.has(skillId)) return byId.get(skillId)?.skillName ?? '';

    rootVisiting.add(skillId);
    const parents = inSubsetPrereqs.get(skillId) ?? [];
    let key = byId.get(skillId)?.skillName ?? '';
    if (parents.length > 0) {
      let best = getRootKey(parents[0]);
      for (let i = 1; i < parents.length; i++) {
        const cand = getRootKey(parents[i]);
        if (cand.localeCompare(best) < 0) best = cand;
      }
      key = best;
    }
    rootVisiting.delete(skillId);
    rootKeyMemo.set(skillId, key);
    return key;
  };

  const candidates = [...skills].sort((a, b) => {
    const ra = getRootKey(a.skillId);
    const rb = getRootKey(b.skillId);
    const rc = ra.localeCompare(rb);
    if (rc !== 0) return rc;
    const da = depths.get(a.skillId) ?? 0;
    const db = depths.get(b.skillId) ?? 0;
    if (da !== db) return da - db;
    return a.skillName.localeCompare(b.skillName);
  });

  const visited = new Set<number>();
  const visiting = new Set<number>();
  const ordered: Array<T & { dependencyDepth: number }> = [];

  const visit = (skillId: number) => {
    if (visited.has(skillId) || visiting.has(skillId)) return;
    const item = byId.get(skillId);
    if (!item) return;

    visiting.add(skillId);
    for (const parentId of inSubsetPrereqs.get(skillId) ?? []) {
      visit(parentId);
    }
    visiting.delete(skillId);
    visited.add(skillId);
    ordered.push({
      ...item,
      dependencyDepth: depths.get(skillId) ?? 0
    });
  };

  for (const c of candidates) {
    visit(c.skillId);
  }

  return ordered;
}

export const EVE_ATTRIBUTE_NAMES: Readonly<
  Record<number, 'Charisma' | 'Intelligence' | 'Memory' | 'Perception' | 'Willpower'>
> = {
  164: 'Charisma',
  165: 'Intelligence',
  166: 'Memory',
  167: 'Perception',
  168: 'Willpower'
};

const ATTRIBUTE_TIE_ORDER: ReadonlyArray<
  'Perception' | 'Willpower' | 'Intelligence' | 'Memory' | 'Charisma'
> = ['Perception', 'Willpower', 'Intelligence', 'Memory', 'Charisma'];

export function formatEveAttributeName(attrId: number | null | undefined): string | null {
  if (attrId == null) return null;
  return EVE_ATTRIBUTE_NAMES[Math.round(attrId)] ?? null;
}

export interface SkillPlanRemapResult {
  primary: string;
  secondary: string;
  label: string;
  isMixed: boolean;
}

export interface SkillAttributeEntry {
  rank?: number;
  primaryAttributeId?: number | null;
  secondaryAttributeId?: number | null;
}

/**
 * Computes optimal primary/secondary remap attributes directly from each skill's own SDE Dogma attributes.
 */
export function computeSkillPlanRemap(
  skills: ReadonlyArray<SkillAttributeEntry>
): SkillPlanRemapResult | null {
  if (skills.length === 0) return null;
  const scores = new Map<string, number>();
  const primaryCounts = new Map<string, number>();
  const distinctPairs = new Set<string>();

  for (const s of skills) {
    const pName = formatEveAttributeName(s.primaryAttributeId);
    const sName = formatEveAttributeName(s.secondaryAttributeId);
    if (!pName || !sName) continue;
    const w = Math.max(1, s.rank ?? 1);
    scores.set(pName, (scores.get(pName) ?? 0) + w);
    scores.set(sName, (scores.get(sName) ?? 0) + w * 0.5);
    primaryCounts.set(pName, (primaryCounts.get(pName) ?? 0) + w);
    distinctPairs.add(`${pName}/${sName}`);
  }

  if (distinctPairs.size === 0) return null;

  const ranked = ATTRIBUTE_TIE_ORDER.slice().sort((a, b) => {
    const diff = (scores.get(b) ?? 0) - (scores.get(a) ?? 0);
    if (Math.abs(diff) > 1e-6) return diff;
    const pDiff = (primaryCounts.get(b) ?? 0) - (primaryCounts.get(a) ?? 0);
    if (Math.abs(pDiff) > 1e-6) return pDiff;
    return ATTRIBUTE_TIE_ORDER.indexOf(a) - ATTRIBUTE_TIE_ORDER.indexOf(b);
  });

  const primary = ranked[0];
  const secondary = ranked[1];
  return {
    primary,
    secondary,
    label: `${primary} / ${secondary}`,
    isMixed: distinctPairs.size > 1
  };
}

/**
 * Computes rank-weighted harmonic mean SP/hr using each skill's real SDE Dogma attributes.
 */
export function computePlanWeightedSpPerHour(
  attributes: PilotAttributesSimple | null,
  skills: ReadonlyArray<SkillAttributeEntry>
): number {
  if (!attributes) return 2700;
  let totalWeight = 0;
  let weightedTimeSum = 0;

  for (const s of skills) {
    const pName = formatEveAttributeName(s.primaryAttributeId);
    const sName = formatEveAttributeName(s.secondaryAttributeId);
    if (!pName || !sName) continue;
    const pVal = readAttrValue(attributes, pName);
    const sVal = readAttrValue(attributes, sName);
    if (pVal === null || sVal === null) continue;
    const rate = 60 * (pVal + sVal / 2);
    if (rate <= 0) continue;
    const w = Math.max(1, s.rank ?? 1);
    totalWeight += w;
    weightedTimeSum += w / rate;
  }

  if (totalWeight <= 0 || weightedTimeSum <= 0) {
    return computePilotSpPerHour(attributes);
  }
  return Math.round(totalWeight / weightedTimeSum);
}

export function evaluatePilotRemapStatus(
  attributes: PilotAttributesSimple | null,
  remap: SkillPlanRemapResult | null
): { needsRemap: boolean; actualSpHr: number; potentialSpHr: number; tooltip: string } | null {
  if (!attributes || !remap) return null;
  const actualSpHr = computePilotSpPerHour(attributes, remap.primary, remap.secondary);
  const potentialSpHr = computePilotSpPerHour(attributes);
  const needsRemap = potentialSpHr - actualSpHr >= 60;
  const tooltip = needsRemap
    ? `Current attributes yield ${actualSpHr} SP/h on ${remap.label}. Remapping to ${remap.label} could reach ~${potentialSpHr} SP/h.`
    : `Attributes are aligned with ${remap.label} (${actualSpHr} SP/h).`;
  return { needsRemap, actualSpHr, potentialSpHr, tooltip };
}
