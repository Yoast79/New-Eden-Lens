const CONTROL_CHAR_RE = /[\u0000-\u001F\u007F]/;

export const DEFAULT_DOWNLOAD_FALLBACK_URL = 'https://new-eden-lens.com';

export const ALLOWED_DOWNLOAD_HOSTS = new Set<string>([
  'new-eden-lens.com',
  'www.new-eden-lens.com'
]);

const ALLOWED_GITHUB_REPO_PATH_RE = /^\/(yoast79|cbrothers)\/new-eden-lens(\/|$)/i;

/**
 * Validates that a URL is a safe external web link (`https:` or `http:`)
 * with no control characters or embedded credentials.
 * Returns the normalized URL string, or `null` if rejected.
 */
export function sanitizeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isSafeExternalUrl(raw: unknown): boolean {
  return sanitizeExternalUrl(raw) !== null;
}

/**
 * Validates that a remote installer/release download URL uses HTTPS
 * and belongs to an allowlisted release host (or official GitHub repo path).
 */
export function sanitizeDownloadUrl(
  raw: unknown,
  fallback = DEFAULT_DOWNLOAD_FALLBACK_URL
): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed || CONTROL_CHAR_RE.test(trimmed)) return fallback;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return fallback;
    if (!parsed.hostname || parsed.username || parsed.password) return fallback;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_DOWNLOAD_HOSTS.has(host)) {
      return parsed.toString();
    }
    if (host === 'github.com' && ALLOWED_GITHUB_REPO_PATH_RE.test(parsed.pathname)) {
      return parsed.toString();
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/**
 * Validates that a main-frame navigation target in an app window stays on the
 * expected app entry URL (dev server origin or packaged renderer HTML file).
 */
export function isAllowedAppNavigationUrl(
  targetUrl: string,
  options: { devRendererUrl?: string; rendererFileUrl?: string }
): boolean {
  if (!targetUrl || CONTROL_CHAR_RE.test(targetUrl)) return false;

  try {
    const parsed = new URL(targetUrl);

    if (options.devRendererUrl) {
      const devOrigin = new URL(options.devRendererUrl).origin;
      return parsed.origin === devOrigin;
    }

    if (options.rendererFileUrl) {
      const expected = new URL(options.rendererFileUrl);
      return (
        parsed.protocol === 'file:' &&
        parsed.hostname.toLowerCase() === expected.hostname.toLowerCase() &&
        parsed.pathname.toLowerCase() === expected.pathname.toLowerCase()
      );
    }

    return false;
  } catch {
    return false;
  }
}

/**
 * Validates navigation/redirect targets inside the EVE SSO login window.
 * Allows HTTPS SSO/IdP pages and the exact local PKCE callback endpoint only.
 */
export function isAllowedAuthNavigationUrl(targetUrl: string, callbackUri: string): boolean {
  if (!targetUrl || CONTROL_CHAR_RE.test(targetUrl)) return false;

  try {
    const parsed = new URL(targetUrl);
    if (parsed.username || parsed.password) return false;

    const callback = new URL(callbackUri);
    if (
      parsed.protocol === callback.protocol &&
      parsed.origin === callback.origin &&
      parsed.pathname === callback.pathname
    ) {
      return true;
    }

    return parsed.protocol === 'https:' && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}
