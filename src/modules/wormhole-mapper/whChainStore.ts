export interface WhStaticInfo {
  code: string;
  target: string;
  maxMassKt: number;
  jumpMassKt: number;
  lifeHours: number;
}

export interface WhNode {
  id: string;
  solarSystemId: number;
  solarSystemName: string;
  security: number;
  whClass: string;
  statics: WhStaticInfo[];
  effect: string | null;
  parentId: string | null;
  children: string[];
  shipKills24h: number;
  podKills24h: number;
  npcKills24h: number;
}

export interface WhChainState {
  rootId: string | null;
  currentSystemId: number | null;
  nodes: Record<string, WhNode>;
}

const STORAGE_KEY = 'eveLens:whChainV2';
export const WH_CHAIN_EVENT = 'nel:wh-chain-updated';

export function isWormholeName(name: string): boolean {
  return /^J\d{6}$/i.test(name.trim());
}

export function getWhClassLabel(security: number, name: string): string {
  if (!isWormholeName(name)) {
    if (security >= 0.45) return 'HS';
    if (security > 0.0) return 'LS';
    return 'NS';
  }
  if (name === 'J122026' || name === 'J144243') return 'C13';
  // Default class based on security/name; can be enriched via ESI/constellation
  return 'WH';
}

export function loadWhChain(): WhChainState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WhChainState;
      if (parsed && typeof parsed === 'object' && parsed.nodes) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return { rootId: null, currentSystemId: null, nodes: {} };
}

export function saveWhChain(state: WhChainState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new Event(WH_CHAIN_EVENT));
  } catch {
    // ignore
  }
}

export function clearWhChain(): WhChainState {
  const empty: WhChainState = { rootId: null, currentSystemId: null, nodes: {} };
  saveWhChain(empty);
  return empty;
}
