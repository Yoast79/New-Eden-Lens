const ROOT_KEY = 'eveLens:eveLogsRoot';
const GAMELOGS_KEY = 'eveLens:gamelogsFolder';
const MINING_DIR_KEY = 'eveLens:miningLogDir';
const EVENT_NAME = 'nel:eve-logs-root';

export function normalizeEveLogsRoot(chosenPath: string): string {
  const trimmed = chosenPath.trim().replace(/[\\/]+$/, '');
  const stripped = trimmed.replace(/[\\/](Gamelogs|Chatlogs|Fleetlogs|Marketlogs)$/i, '');
  return stripped || trimmed;
}

export function getEveLogsRoot(): string {
  return localStorage.getItem(ROOT_KEY) || 'Documents\\EVE\\logs';
}

export function getGamelogsDir(): string {
  const root = getEveLogsRoot().replace(/[\\/]+$/, '');
  return `${root}\\Gamelogs`;
}

export function getChatlogsDir(): string {
  const root = getEveLogsRoot().replace(/[\\/]+$/, '');
  return `${root}\\Chatlogs`;
}

export function setGlobalEveLogsFolder(chosenPath: string): string {
  const root = normalizeEveLogsRoot(chosenPath);
  const gamelogs = `${root}\\Gamelogs`;
  localStorage.setItem(ROOT_KEY, root);
  localStorage.setItem(GAMELOGS_KEY, gamelogs);
  localStorage.setItem(MINING_DIR_KEY, gamelogs);
  localStorage.setItem(`${ROOT_KEY}Nonce`, String(Date.now()));
  window.dispatchEvent(new Event(EVENT_NAME));
  return root;
}

export function subscribeEveLogsRoot(onChange: (root: string) => void): () => void {
  const handler = () => onChange(getEveLogsRoot());
  const onStorage = (e: StorageEvent) => {
    if (e.key === ROOT_KEY || e.key === `${ROOT_KEY}Nonce`) {
      handler();
    }
  };
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener('storage', onStorage);
  };
}
