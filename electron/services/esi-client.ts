import { ESI_BASE_URL } from '@shared/constants/eve';
import type { EsiEndpointHealth, EsiStatusSnapshot } from '@shared/types/esi';
import type { EsiRequestOptions } from '@shared/types/ipc';
import type { AppRepository } from '../db/repositories/appRepo';
import type { PkceAuthService } from './auth-pkce';

const MAX_CONCURRENT_ESI = 2;
const MIN_DISPATCH_GAP_MS = 180;
const EXPIRES_SAFETY_BUFFER_MS = 1_000;
const MAX_GET_CACHE_ENTRIES = 1_500;
const MAX_NEGATIVE_CACHE_ENTRIES = 500;
const FORBIDDEN_NEGATIVE_CACHE_MS = 10 * 60_000;
const TRANSIENT_5XX_NEGATIVE_CACHE_MS = 20_000;
const DEFAULT_TRANSIENT_5XX_RETRY_DELAY_MS = 1_500;
const REVALIDATION_STALE_WINDOW_MS = 24 * 60 * 60 * 1000;

function isTransientEsiStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

interface CachedGetEntry {
  data: unknown;
  expiresAt: number;
  etag: string | null;
  storedAt: number;
}

export function normalizeEsiCacheKey(url: URL, characterId?: number): string {
  const normalizedPathname =
    url.pathname.length > 1 && url.pathname.endsWith('/')
      ? url.pathname.slice(0, -1)
      : url.pathname;
  const sortedParams = Array.from(url.searchParams.entries()).sort((a, b) =>
    a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])
  );
  const search = sortedParams.length > 0 ? `?${new URLSearchParams(sortedParams).toString()}` : '';
  return `${url.origin}${normalizedPathname}${search}::${characterId ?? 'anon'}`;
}

export function computeEsiCacheExpiresAt(
  headers: Headers,
  isRealtime: boolean,
  now = Date.now()
): number {
  const cacheControl = headers.get('Cache-Control') ?? '';
  if (/\bno-store\b/i.test(cacheControl)) {
    return now;
  }

  const expiresHeader = headers.get('Expires');
  const parsedExp = expiresHeader ? Date.parse(expiresHeader) : NaN;
  const dateHeader = headers.get('Date');
  const parsedDate = dateHeader ? Date.parse(dateHeader) : NaN;
  const serverNow = Number.isFinite(parsedDate) ? parsedDate : now;

  if (Number.isFinite(parsedExp)) {
    const remainingMs = parsedExp - serverNow;
    if (remainingMs > 0) {
      return now + remainingMs + EXPIRES_SAFETY_BUFFER_MS;
    }
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    if (maxAgeMatch) {
      const maxAgeSec = Number(maxAgeMatch[1]);
      if (maxAgeSec > 0) {
        return now + maxAgeSec * 1000 + EXPIRES_SAFETY_BUFFER_MS;
      }
    }
    return now;
  }

  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  if (maxAgeMatch) {
    const maxAgeSec = Number(maxAgeMatch[1]);
    if (maxAgeSec > 0) {
      return now + maxAgeSec * 1000 + EXPIRES_SAFETY_BUFFER_MS;
    }
    return now;
  }

  return now + (isRealtime ? 5_000 : 60_000);
}

function isRealtimePath(normalizedPath: string): boolean {
  return (
    normalizedPath.includes('/location') ||
    normalizedPath.includes('/ship') ||
    normalizedPath.includes('/online') ||
    normalizedPath.includes('/fleet') ||
    normalizedPath.includes('/system_kills') ||
    normalizedPath.includes('/system_jumps') ||
    normalizedPath.includes('/incursions') ||
    normalizedPath.includes('/fw/')
  );
}

export class EsiClient {
  private errorLimitRemain: number | null = null;
  private errorLimitReset: number | null = null;
  private rateLimitedUntil: number | null = null;
  private errorLimitPausedUntil: number | null = null;
  private activeRequests = 0;
  private lastError: string | null = null;
  private lastDispatchAt = 0;
  private lastSyncedAt: number | null = null;
  private waitQueue: Array<() => void> = [];
  private endpointHealth = new Map<string, EsiEndpointHealth>();
  private getCache = new Map<string, CachedGetEntry>();
  private negativeCache = new Map<string, { error: string; expiresAt: number }>();
  private inFlightGets = new Map<string, Promise<unknown>>();

  private pruneCaches(now: number): void {
    for (const [k, v] of this.negativeCache.entries()) {
      if (v.expiresAt <= now) {
        this.negativeCache.delete(k);
      }
    }
    while (this.negativeCache.size > MAX_NEGATIVE_CACHE_ENTRIES) {
      const oldestKey = this.negativeCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.negativeCache.delete(oldestKey);
    }

    for (const [k, v] of this.getCache.entries()) {
      if (v.expiresAt <= now && now - v.storedAt > REVALIDATION_STALE_WINDOW_MS) {
        this.getCache.delete(k);
      }
    }
    if (this.getCache.size > MAX_GET_CACHE_ENTRIES) {
      for (const [k, v] of this.getCache.entries()) {
        if (this.getCache.size <= MAX_GET_CACHE_ENTRIES) break;
        if (v.expiresAt <= now) {
          this.getCache.delete(k);
        }
      }
      while (this.getCache.size > MAX_GET_CACHE_ENTRIES) {
        const oldestKey = this.getCache.keys().next().value;
        if (oldestKey === undefined) break;
        this.getCache.delete(oldestKey);
      }
    }
  }

  private recordEndpoint(
    normalizedPath: string,
    statusCode: number | null,
    latencyMs: number,
    errorMsg?: string | null
  ): void {
    const endpoint = normalizedPath.replace(/\/\d+(?=\/|$)/g, '/{id}');
    const health: 'ok' | 'degraded' | 'error' =
      statusCode !== null && statusCode >= 200 && statusCode < 400
        ? 'ok'
        : statusCode === 429
          ? 'degraded'
          : 'error';
    this.endpointHealth.set(endpoint, {
      endpoint,
      status: health,
      lastStatus: statusCode,
      lastLatencyMs: Math.round(latencyMs),
      lastCheckedAt: Date.now(),
      lastError: errorMsg ?? null
    });
  }

  constructor(
    private readonly appRepo: AppRepository,
    private readonly authService: PkceAuthService,
    private readonly transientRetryDelayMs = DEFAULT_TRANSIENT_5XX_RETRY_DELAY_MS
  ) {}

  private async acquireSlot(): Promise<void> {
    while (this.activeRequests >= MAX_CONCURRENT_ESI) {
      await new Promise<void>((resolve) => {
        this.waitQueue.push(resolve);
      });
    }
    this.activeRequests += 1;

    // Enforce global cooldown if ESI previously returned 429 or low error limit
    const now = Date.now();
    if (this.rateLimitedUntil && now < this.rateLimitedUntil) {
      const waitMs = this.rateLimitedUntil - now;
      if (waitMs > 60_000) {
        this.releaseSlot();
        throw new Error(`ESI cooldown active (${Math.ceil(waitMs / 1000)}s remaining)`);
      }
      await sleep(waitMs);
    }

    if (this.errorLimitRemain !== null && this.errorLimitRemain <= 15 && this.errorLimitReset) {
      const resetWait = Math.min(this.errorLimitReset * 1000, 30_000);
      this.errorLimitPausedUntil = Date.now() + resetWait;
      try {
        await sleep(resetWait);
      } finally {
        this.errorLimitPausedUntil = null;
        this.errorLimitRemain = null;
      }
    }

    const sinceLast = Date.now() - this.lastDispatchAt;
    if (sinceLast < MIN_DISPATCH_GAP_MS) {
      await sleep(MIN_DISPATCH_GAP_MS - sinceLast);
    }
    this.lastDispatchAt = Date.now();
  }

  private releaseSlot(): void {
    this.activeRequests = Math.max(0, this.activeRequests - 1);
    const next = this.waitQueue.shift();
    if (next) next();
  }

  getStatus(): EsiStatusSnapshot {
    const settings = this.appRepo.getSettings();
    const now = Date.now();
    const activeCooldown = this.rateLimitedUntil && now < this.rateLimitedUntil;
    const activeErrorPause = this.errorLimitPausedUntil && now < this.errorLimitPausedUntil;
    return {
      compatibilityDate: settings.esiCompatibilityDate,
      errorLimitRemain: this.errorLimitRemain,
      errorLimitReset: this.errorLimitReset,
      rateLimitedUntil: activeCooldown ? this.rateLimitedUntil : null,
      errorLimitPausedUntil: activeErrorPause ? this.errorLimitPausedUntil : null,
      activeRequests: this.activeRequests,
      queuedRequests: this.waitQueue.length,
      lastError: activeCooldown ? this.lastError : null,
      lastSyncedAt: this.lastSyncedAt,
      endpoints: Array.from(this.endpointHealth.values()).sort(
        (a, b) => b.lastCheckedAt - a.lastCheckedAt
      )
    };
  }

  async request<T>(path: string, options: EsiRequestOptions = {}, retryCount = 0): Promise<T> {
    const settings = this.appRepo.getSettings();
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = new URL(`${ESI_BASE_URL}${normalizedPath}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined) url.searchParams.set(k, String(v));
      }
    }

    if (/^\/(universe\/stations|alliances|corporations|characters)\/\d{12,}/.test(normalizedPath)) {
      throw new Error(`Skipped invalid 64-bit structure ID on ${normalizedPath}`);
    }
    let requestBody = options.body;
    if (normalizedPath.startsWith('/universe/names') && Array.isArray(requestBody)) {
      const validIds = requestBody.filter((id) => typeof id === 'number' && id > 0 && id <= 2_147_483_647);
      if (validIds.length === 0) return [] as unknown as never;
      requestBody = validIds;
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(normalizedPath.startsWith('/latest/') ? {} : { 'X-Compatibility-Date': settings.esiCompatibilityDate }),
      'User-Agent': 'NewEdenLens/0.1.0 (Local Desktop Omni-Tool)'
    };

    if (options.characterId) {
      const token = await this.authService.getValidAccessToken(options.characterId);
      headers.Authorization = `Bearer ${token}`;
    }

    if (options.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const cacheKey =
      !options.method || options.method === 'GET'
        ? normalizeEsiCacheKey(url, options.characterId)
        : null;
    let staleEntry: CachedGetEntry | undefined;
    if (cacheKey && retryCount > 0) {
      staleEntry = this.getCache.get(cacheKey);
    }
    if (cacheKey && retryCount === 0) {
      const now = Date.now();
      const neg = this.negativeCache.get(cacheKey);
      if (neg) {
        if (neg.expiresAt > now) {
          throw new Error(neg.error);
        }
        this.negativeCache.delete(cacheKey);
      }
      const cached = this.getCache.get(cacheKey);
      if (cached) {
        if (cached.expiresAt > now) {
          return cached.data as T;
        }
        staleEntry = cached;
      }
      const existing = this.inFlightGets.get(cacheKey);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    const runFetch = async (): Promise<T> => {
      const reqHeaders: Record<string, string> = { ...headers };
      if (staleEntry?.etag) {
        reqHeaders['If-None-Match'] = staleEntry.etag;
      }

      await this.acquireSlot();
      let shouldRetry429 = false;
      let shouldRetry401 = false;
      let shouldRetry5xx = false;
      let retryWaitMs = 0;
      const startedAt = Date.now();
      try {
        const res = await fetch(url.toString(), {
          method: options.method ?? 'GET',
          headers: reqHeaders,
          body: requestBody !== undefined ? JSON.stringify(requestBody) : undefined
        });
        const latencyMs = Date.now() - startedAt;

        const remainHeader = res.headers.get('X-ESI-Error-Limit-Remain');
        const resetHeader = res.headers.get('X-ESI-Error-Limit-Reset');
        if (remainHeader !== null) this.errorLimitRemain = Number(remainHeader);
        if (resetHeader !== null) this.errorLimitReset = Number(resetHeader);

        if (res.status === 304 && cacheKey && staleEntry) {
          const now = Date.now();
          this.lastError = null;
          this.rateLimitedUntil = null;
          this.lastSyncedAt = now;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
          const nextExpiresAt = computeEsiCacheExpiresAt(
            res.headers,
            isRealtimePath(normalizedPath),
            now
          );
          const nextEtag = res.headers.get('ETag') ?? staleEntry.etag;
          this.getCache.set(cacheKey, {
            data: staleEntry.data,
            expiresAt: nextExpiresAt,
            etag: nextEtag,
            storedAt: now
          });
          this.pruneCaches(now);
          return staleEntry.data as T;
        } else if (res.status === 429) {
          const retryAfterSec = Math.max(5, Number(res.headers.get('Retry-After') ?? '15') || 15);
          this.rateLimitedUntil = Date.now() + retryAfterSec * 1000;
          this.lastError = `429 Too Many Requests (cooldown ${retryAfterSec}s)`;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, this.lastError);
          if (retryCount < 1 && retryAfterSec <= 30 && (!options.method || options.method === 'GET')) {
            shouldRetry429 = true;
            retryWaitMs = retryAfterSec * 1000;
          } else {
            throw new Error(this.lastError);
          }
        } else if (res.status === 401 && options.characterId && retryCount < 1) {
          shouldRetry401 = true;
        } else if (!res.ok) {
          const errBody = await res.text();
          this.lastError = `ESI ${res.status} on ${normalizedPath}: ${errBody.slice(0, 200)}`;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, this.lastError);
          if (isTransientEsiStatus(res.status)) {
            if ((!options.method || options.method === 'GET') && retryCount < 1) {
              shouldRetry5xx = true;
            } else if (cacheKey && staleEntry) {
              return staleEntry.data as T;
            } else {
              if (cacheKey) {
                const now = Date.now();
                this.negativeCache.set(cacheKey, {
                  error: this.lastError,
                  expiresAt: now + TRANSIENT_5XX_NEGATIVE_CACHE_MS
                });
                this.pruneCaches(now);
              }
              throw new Error(this.lastError);
            }
          } else {
            if (cacheKey && res.status === 404 && normalizedPath.includes('/fleet')) {
              const now = Date.now();
              this.negativeCache.set(cacheKey, {
                error: this.lastError,
                expiresAt: now + 60_000
              });
              this.pruneCaches(now);
            } else if (cacheKey && res.status === 403 && options.characterId) {
              const now = Date.now();
              this.negativeCache.set(cacheKey, {
                error: this.lastError,
                expiresAt: now + FORBIDDEN_NEGATIVE_CACHE_MS
              });
              this.pruneCaches(now);
            }
            throw new Error(this.lastError);
          }
        } else {
          this.lastError = null;
          this.rateLimitedUntil = null;
          this.lastSyncedAt = Date.now();
          this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
          if (res.status === 204) return undefined as T;
          const json = (await res.json()) as T;
          if (cacheKey) {
            const now = Date.now();
            const expiresAt = computeEsiCacheExpiresAt(
              res.headers,
              isRealtimePath(normalizedPath),
              now
            );
            const etag = res.headers.get('ETag');
            const cacheControl = res.headers.get('Cache-Control') ?? '';
            if (!/\bno-store\b/i.test(cacheControl)) {
              this.getCache.set(cacheKey, { data: json, expiresAt, etag, storedAt: now });
              this.pruneCaches(now);
            }
          }
          return json;
        }
      } catch (err) {
        if (err instanceof Error && !this.endpointHealth.has(normalizedPath.replace(/\/\d+(?=\/|$)/g, '/{id}'))) {
          this.recordEndpoint(normalizedPath, null, Date.now() - startedAt, err.message);
        }
        if (cacheKey && staleEntry) {
          return staleEntry.data as T;
        }
        throw err;
      } finally {
        this.releaseSlot();
      }

      if (shouldRetry429) {
        await sleep(retryWaitMs);
        return this.request<T>(path, options, retryCount + 1);
      }
      if (shouldRetry5xx) {
        await sleep(this.transientRetryDelayMs);
        return this.request<T>(path, options, retryCount + 1);
      }
      if (shouldRetry401 && options.characterId) {
        await this.authService.refreshAccessToken(options.characterId);
        return this.request<T>(path, options, retryCount + 1);
      }
      throw new Error(this.lastError ?? 'ESI request failed');
    };

    if (!cacheKey) return runFetch();
    const promise = runFetch().finally(() => {
      this.inFlightGets.delete(cacheKey);
    });
    this.inFlightGets.set(cacheKey, promise);
    return promise;
  }

  async requestAllPages<T>(path: string, options: EsiRequestOptions = {}, retryCount = 0): Promise<T[]> {
    const firstQuery = { ...(options.query ?? {}), page: 1 };
    const settings = this.appRepo.getSettings();
    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const baseUrl = new URL(`${ESI_BASE_URL}${normalizedPath}`);
    if (options.query) {
      for (const [k, v] of Object.entries(options.query)) {
        if (v !== undefined && k !== 'page') baseUrl.searchParams.set(k, String(v));
      }
    }
    const allPagesKey = `allPages::${normalizeEsiCacheKey(baseUrl, options.characterId)}`;

    const url = new URL(`${ESI_BASE_URL}${normalizedPath}`);
    for (const [k, v] of Object.entries(firstQuery)) {
      if (v !== undefined) url.searchParams.set(k, String(v));
    }

    if (/^\/(universe\/stations|alliances|corporations|characters)\/\d{12,}/.test(normalizedPath)) {
      throw new Error(`Skipped invalid 64-bit structure ID on ${normalizedPath}`);
    }
    let requestBody = options.body;
    if (normalizedPath.startsWith('/universe/names') && Array.isArray(requestBody)) {
      const validIds = requestBody.filter((id) => typeof id === 'number' && id > 0 && id <= 2_147_483_647);
      if (validIds.length === 0) return [] as unknown as never;
      requestBody = validIds;
    }

    let staleEntry: CachedGetEntry | undefined;
    if (retryCount > 0) {
      staleEntry = this.getCache.get(allPagesKey);
    }
    if (retryCount === 0) {
      const now = Date.now();
      const neg = this.negativeCache.get(allPagesKey);
      if (neg) {
        if (neg.expiresAt > now) {
          throw new Error(neg.error);
        }
        this.negativeCache.delete(allPagesKey);
      }
      const cached = this.getCache.get(allPagesKey);
      if (cached) {
        if (cached.expiresAt > now) {
          return cached.data as T[];
        }
        staleEntry = cached;
      }
      const existing = this.inFlightGets.get(allPagesKey);
      if (existing) {
        return existing as Promise<T[]>;
      }
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(normalizedPath.startsWith('/latest/') ? {} : { 'X-Compatibility-Date': settings.esiCompatibilityDate }),
      'User-Agent': 'NewEdenLens/0.1.0 (Local Desktop Omni-Tool)'
    };
    if (options.characterId) {
      const token = await this.authService.getValidAccessToken(options.characterId);
      headers.Authorization = `Bearer ${token}`;
    }

    const runAllPages = async (attemptRetry: number): Promise<T[]> => {
      const reqHeaders: Record<string, string> = { ...headers };
      if (attemptRetry === 0 && staleEntry?.etag) {
        reqHeaders['If-None-Match'] = staleEntry.etag;
      }

      await this.acquireSlot();
      let firstPageItems: T[] = [];
      let totalPages = 1;
      let page1ExpiresAt = Date.now() + 60_000;
      let page1Etag: string | null = null;
      let page1CacheControl = '';
      let shouldRetry429 = false;
      let shouldRetry401 = false;
      let shouldRetry5xx = false;
      let retryWaitMs = 0;
      const startedAt = Date.now();
      try {
        const res = await fetch(url.toString(), { method: 'GET', headers: reqHeaders });
        const latencyMs = Date.now() - startedAt;
        const remainHeader = res.headers.get('X-ESI-Error-Limit-Remain');
        const resetHeader = res.headers.get('X-ESI-Error-Limit-Reset');
        if (remainHeader !== null) this.errorLimitRemain = Number(remainHeader);
        if (resetHeader !== null) this.errorLimitReset = Number(resetHeader);

        if (res.status === 304 && attemptRetry === 0 && staleEntry) {
          const now = Date.now();
          this.lastError = null;
          this.rateLimitedUntil = null;
          this.lastSyncedAt = now;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
          const nextExpiresAt = computeEsiCacheExpiresAt(
            res.headers,
            isRealtimePath(normalizedPath),
            now
          );
          const nextEtag = res.headers.get('ETag') ?? staleEntry.etag;
          this.getCache.set(allPagesKey, {
            data: staleEntry.data,
            expiresAt: nextExpiresAt,
            etag: nextEtag,
            storedAt: now
          });
          this.pruneCaches(now);
          return staleEntry.data as T[];
        } else if (res.status === 429) {
          const retryAfterSec = Math.max(5, Number(res.headers.get('Retry-After') ?? '15') || 15);
          this.rateLimitedUntil = Date.now() + retryAfterSec * 1000;
          this.lastError = `429 Too Many Requests (cooldown ${retryAfterSec}s)`;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, this.lastError);
          if (attemptRetry < 1 && retryAfterSec <= 30) {
            shouldRetry429 = true;
            retryWaitMs = retryAfterSec * 1000;
          } else {
            throw new Error(this.lastError);
          }
        } else if (res.status === 401 && options.characterId && attemptRetry < 1) {
          shouldRetry401 = true;
        } else if (!res.ok) {
          const errBody = await res.text();
          this.lastError = `ESI ${res.status} on ${normalizedPath}: ${errBody.slice(0, 200)}`;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, this.lastError);
          if (isTransientEsiStatus(res.status)) {
            if (attemptRetry < 1) {
              shouldRetry5xx = true;
            } else if (staleEntry) {
              return staleEntry.data as T[];
            } else {
              const now = Date.now();
              this.negativeCache.set(allPagesKey, {
                error: this.lastError,
                expiresAt: now + TRANSIENT_5XX_NEGATIVE_CACHE_MS
              });
              this.pruneCaches(now);
              throw new Error(this.lastError);
            }
          } else {
            if (res.status === 403 && options.characterId) {
              const now = Date.now();
              this.negativeCache.set(allPagesKey, {
                error: this.lastError,
                expiresAt: now + FORBIDDEN_NEGATIVE_CACHE_MS
              });
              this.pruneCaches(now);
            }
            throw new Error(this.lastError);
          }
        } else {
          const now = Date.now();
          totalPages = Math.max(1, Number(res.headers.get('X-Pages') ?? '1') || 1);
          page1ExpiresAt = computeEsiCacheExpiresAt(
            res.headers,
            isRealtimePath(normalizedPath),
            now
          );
          page1Etag = res.headers.get('ETag');
          page1CacheControl = res.headers.get('Cache-Control') ?? '';
          firstPageItems = (await res.json()) as T[];
          this.lastError = null;
          this.rateLimitedUntil = null;
          this.lastSyncedAt = now;
          this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
        }
      } catch (err) {
        if (err instanceof Error && !this.endpointHealth.has(normalizedPath.replace(/\/\d+(?=\/|$)/g, '/{id}'))) {
          this.recordEndpoint(normalizedPath, null, Date.now() - startedAt, err.message);
        }
        if (staleEntry) {
          return staleEntry.data as T[];
        }
        throw err;
      } finally {
        this.releaseSlot();
      }

      if (shouldRetry429) {
        await sleep(retryWaitMs);
        return runAllPages(attemptRetry + 1);
      }
      if (shouldRetry5xx) {
        await sleep(this.transientRetryDelayMs);
        return runAllPages(attemptRetry + 1);
      }
      if (shouldRetry401 && options.characterId) {
        const nextToken = await this.authService.refreshAccessToken(options.characterId);
        headers.Authorization = `Bearer ${nextToken}`;
        return runAllPages(attemptRetry + 1);
      }

      if (totalPages <= 1) {
        const now = Date.now();
        if (!/\bno-store\b/i.test(page1CacheControl)) {
          this.getCache.set(allPagesKey, {
            data: firstPageItems,
            expiresAt: page1ExpiresAt,
            etag: page1Etag,
            storedAt: now
          });
          this.pruneCaches(now);
        }
        return firstPageItems;
      }

      const all = [...firstPageItems];
      let minExpiresAt = page1ExpiresAt;
      for (let p = 2; p <= totalPages; p++) {
        const pageQuery = { ...(options.query ?? {}), page: p };
        const arr = await this.request<T[]>(path, {
          ...options,
          query: pageQuery
        });
        if (Array.isArray(arr)) all.push(...arr);
        const pageUrl = new URL(`${ESI_BASE_URL}${normalizedPath}`);
        for (const [k, v] of Object.entries(pageQuery)) {
          if (v !== undefined) pageUrl.searchParams.set(k, String(v));
        }
        const pageCache = this.getCache.get(normalizeEsiCacheKey(pageUrl, options.characterId));
        if (pageCache && pageCache.expiresAt > Date.now()) {
          minExpiresAt = Math.min(minExpiresAt, pageCache.expiresAt);
        }
      }

      const now = Date.now();
      if (!/\bno-store\b/i.test(page1CacheControl)) {
        this.getCache.set(allPagesKey, {
          data: all,
          expiresAt: minExpiresAt,
          etag: null,
          storedAt: now
        });
        this.pruneCaches(now);
      }
      return all;
    };

    if (retryCount > 0) {
      return runAllPages(retryCount);
    }
    const promise = runAllPages(0).finally(() => {
      this.inFlightGets.delete(allPagesKey);
    });
    this.inFlightGets.set(allPagesKey, promise);
    return promise;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

