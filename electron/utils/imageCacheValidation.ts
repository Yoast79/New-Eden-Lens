import path from 'path';
import { EVE_IMAGE_SERVER } from '@shared/constants/eve';

const ALLOWED_IMAGE_CATEGORIES = new Set([
  'characters',
  'corporations',
  'alliances',
  'types',
  'factions'
]);
const ALLOWED_IMAGE_PATH_RE = /^\/\d+\/(portrait|logo|icon|render|bp|bpc|relic)$/i;
const ALLOWED_IMAGE_SIZES = new Set(['32', '64', '128', '256', '512', '1024']);

export interface SafeEveImageTarget {
  relPath: string;
  size: string;
  localFile: string;
  remoteUrl: string;
}

export function resolveSafeEveImageRequest(
  rawUrl: string,
  cacheRoot: string
): SafeEveImageTarget | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'eve-img:') return null;

    const category = parsed.hostname.toLowerCase();
    if (!ALLOWED_IMAGE_CATEGORIES.has(category)) return null;

    const normalizedPathname = parsed.pathname.replace(/\/+/g, '/');
    if (!ALLOWED_IMAGE_PATH_RE.test(normalizedPathname)) return null;

    const rawSize = parsed.searchParams.get('size') ?? '64';
    if (!ALLOWED_IMAGE_SIZES.has(rawSize)) return null;

    const relPath = `/${category}${normalizedPathname.toLowerCase()}`;
    const safeFileKey = `${relPath.replace(/[^a-zA-Z0-9_-]/g, '_')}_s${rawSize}.img`;
    const resolvedRoot = path.resolve(cacheRoot);
    const localFile = path.resolve(resolvedRoot, safeFileKey);

    if (!localFile.startsWith(resolvedRoot + path.sep)) {
      return null;
    }

    return {
      relPath,
      size: rawSize,
      localFile,
      remoteUrl: `${EVE_IMAGE_SERVER}${relPath}?size=${rawSize}`
    };
  } catch {
    return null;
  }
}
