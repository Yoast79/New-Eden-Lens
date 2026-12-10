export interface KillboardDismissState {
  clearedBefore: number;
  ids: number[];
}

const STORAGE_KEY = 'eveLens:killboardDismissed';
export const KILLBOARD_DISMISS_EVENT = 'nel:killboard-dismissed';

export function loadKillboardDismissed(): KillboardDismissState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { clearedBefore: 0, ids: [] };
    const parsed = JSON.parse(raw) as Partial<KillboardDismissState>;
    return {
      clearedBefore: typeof parsed.clearedBefore === 'number' ? parsed.clearedBefore : 0,
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((x): x is number => typeof x === 'number') : []
    };
  } catch {
    return { clearedBefore: 0, ids: [] };
  }
}

export function clearAllKillboardKills(): void {
  const next: KillboardDismissState = { clearedBefore: Date.now(), ids: [] };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(KILLBOARD_DISMISS_EVENT));
}

export function dismissSingleKillboardKill(killmailId: number): void {
  const curr = loadKillboardDismissed();
  if (curr.ids.includes(killmailId)) return;
  const next: KillboardDismissState = {
    clearedBefore: curr.clearedBefore,
    ids: [...curr.ids.slice(-200), killmailId]
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  window.dispatchEvent(new Event(KILLBOARD_DISMISS_EVENT));
}

export function filterVisibleKills<T extends { killmailId: number; killmailTime: number }>(
  list: T[],
  state: KillboardDismissState
): T[] {
  const idSet = new Set(state.ids);
  return list.filter((k) => k.killmailTime > state.clearedBefore && !idSet.has(k.killmailId));
}
