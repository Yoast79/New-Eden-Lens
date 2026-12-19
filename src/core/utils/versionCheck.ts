import { APP_VERSION } from '@/core/components/HelpModal';
import { sanitizeDownloadUrl } from '@shared/utils/urlValidation';

export interface RemoteVersionInfo {
  version: string;
  downloadUrl?: string;
}

function parseSemver(v: string): number[] {
  return v
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
}

export function isNewerVersion(remote: string, local = APP_VERSION): boolean {
  const r = parseSemver(remote);
  const l = parseSemver(local);
  for (let i = 0; i < 3; i++) {
    if ((r[i] ?? 0) > (l[i] ?? 0)) return true;
    if ((r[i] ?? 0) < (l[i] ?? 0)) return false;
  }
  return false;
}

export async function checkLatestVersion(): Promise<{
  hasUpdate: boolean;
  latestVersion: string | null;
  downloadUrl: string;
}> {
  try {
    const res = await fetch(`https://www.new-eden-lens.com/version.json?t=${Date.now()}`, {
      cache: 'no-store'
    });
    if (!res.ok) return { hasUpdate: false, latestVersion: null, downloadUrl: 'https://www.new-eden-lens.com/#download' };
    const data = (await res.json()) as RemoteVersionInfo;
    if (!data?.version) {
      return { hasUpdate: false, latestVersion: null, downloadUrl: 'https://www.new-eden-lens.com/#download' };
    }
    return {
      hasUpdate: isNewerVersion(data.version),
      latestVersion: data.version,
      downloadUrl: sanitizeDownloadUrl(data.downloadUrl, 'https://www.new-eden-lens.com/#download')
    };
  } catch {
    return { hasUpdate: false, latestVersion: null, downloadUrl: 'https://www.new-eden-lens.com/#download' };
  }
}
