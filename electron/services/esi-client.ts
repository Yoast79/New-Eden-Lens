import { ESI_BASE_URL } from '@shared/constants/eve';
import type { EsiEndpointHealth, EsiStatusSnapshot } from '@shared/types/esi';
import type { EsiRequestOptions } from '@shared/types/ipc';
import type { AppRepository } from '../db/repositories/appRepo';
import type { PkceAuthService } from './auth-pkce';

const MAX_CONCURRENT_ESI = 2;
const MIN_DISPATCH_GAP_MS = 180;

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
  private getCache = new Map<string, { data: unknown; expiresAt: number }>();
  private negativeCache = new Map<string, { error: string; expiresAt: number }>();
  private inFlightGets = new Map<string, Promise<unknown>>();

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
    private readonly authService: PkceAuthService
  ) {}

  private async acquireSlot(): Promise<void> {
    if (this.activeRequests >= MAX_CONCURRENT_ESI) {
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
      (!options.method || options.method === 'GET') ? `${url.toString()}::${options.characterId ?? 'anon'}` : null;
    if (cacheKey && retryCount === 0) {
      const neg = this.negativeCache.get(cacheKey);
      if (neg && neg.expiresAt > Date.now()) {
        throw new Error(neg.error);
      }
      const cached = this.getCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data as T;
      }
      const existing = this.inFlightGets.get(cacheKey);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    const runFetch = async (): Promise<T> => {
      await this.acquireSlot();
      let shouldRetry429 = false;
      let shouldRetry401 = false;
      let retryWaitMs = 0;
      const startedAt = Date.now();
      try {
        const res = await fetch(url.toString(), {
          method: options.method ?? 'GET',
          headers,
          body: requestBody !== undefined ? JSON.stringify(requestBody) : undefined
        });
        const latencyMs = Date.now() - startedAt;

        const remainHeader = res.headers.get('X-ESI-Error-Limit-Remain');
        const resetHeader = res.headers.get('X-ESI-Error-Limit-Reset');
        if (remainHeader !== null) this.errorLimitRemain = Number(remainHeader);
        if (resetHeader !== null) this.errorLimitReset = Number(resetHeader);

        if (res.status === 429) {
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
          if (cacheKey && res.status === 404 && normalizedPath.includes('/fleet')) {
            this.negativeCache.set(cacheKey, {
              error: this.lastError,
              expiresAt: Date.now() + 60_000
            });
          }
          throw new Error(this.lastError);
        } else {
          this.lastError = null;
          this.rateLimitedUntil = null;
          this.lastSyncedAt = Date.now();
          this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
          if (res.status === 204) return undefined as T;
          const json = (await res.json()) as T;
          if (cacheKey) {
            const isRealtime =
              normalizedPath.includes('/location') ||
              normalizedPath.includes('/ship') ||
              normalizedPath.includes('/online') ||
              normalizedPath.includes('/fleet') ||
              normalizedPath.includes('/system_kills') ||
              normalizedPath.includes('/system_jumps') ||
              normalizedPath.includes('/incursions') ||
              normalizedPath.includes('/fw/');
            const expiresHeader = res.headers.get('Expires');
            const parsedExp = expiresHeader ? Date.parse(expiresHeader) : NaN;
            const defaultTtl = isRealtime ? 15_000 : 10 * 60_000;
            const ttlMs = Number.isFinite(parsedExp)
              ? Math.max(defaultTtl, Math.min(15 * 60_000, parsedExp - Date.now()))
              : defaultTtl;
            this.getCache.set(cacheKey, { data: json, expiresAt: Date.now() + ttlMs });
          }
          return json;
        }
      } catch (err) {
        if (err instanceof Error && !this.endpointHealth.has(normalizedPath.replace(/\/\d+(?=\/|$)/g, '/{id}'))) {
          this.recordEndpoint(normalizedPath, null, Date.now() - startedAt, err.message);
        }
        throw err;
      } finally {
        this.releaseSlot();
      }

      if (shouldRetry429) {
        await sleep(retryWaitMs);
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

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(normalizedPath.startsWith('/latest/') ? {} : { 'X-Compatibility-Date': settings.esiCompatibilityDate }),
      'User-Agent': 'NewEdenLens/0.1.0 (Local Desktop Omni-Tool)'
    };
    if (options.characterId) {
      const token = await this.authService.getValidAccessToken(options.characterId);
      headers.Authorization = `Bearer ${token}`;
    }

    await this.acquireSlot();
    let firstPageItems: T[] = [];
    let totalPages = 1;
    let shouldRetry429 = false;
    let shouldRetry401 = false;
    let retryWaitMs = 0;
    const startedAt = Date.now();
    try {
      const res = await fetch(url.toString(), { method: 'GET', headers });
      const latencyMs = Date.now() - startedAt;
      const remainHeader = res.headers.get('X-ESI-Error-Limit-Remain');
      const resetHeader = res.headers.get('X-ESI-Error-Limit-Reset');
      if (remainHeader !== null) this.errorLimitRemain = Number(remainHeader);
      if (resetHeader !== null) this.errorLimitReset = Number(resetHeader);

      if (res.status === 429) {
        const retryAfterSec = Math.max(5, Number(res.headers.get('Retry-After') ?? '15') || 15);
        this.rateLimitedUntil = Date.now() + retryAfterSec * 1000;
        this.lastError = `429 Too Many Requests (cooldown ${retryAfterSec}s)`;
        this.recordEndpoint(normalizedPath, res.status, latencyMs, this.lastError);
        if (retryCount < 1 && retryAfterSec <= 30) {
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
        throw new Error(this.lastError);
      } else {
        totalPages = Math.max(1, Number(res.headers.get('X-Pages') ?? '1') || 1);
        firstPageItems = (await res.json()) as T[];
        this.lastError = null;
        this.rateLimitedUntil = null;
        this.recordEndpoint(normalizedPath, res.status, latencyMs, null);
      }
    } finally {
      this.releaseSlot();
    }

    if (shouldRetry429) {
      await sleep(retryWaitMs);
      return this.requestAllPages<T>(path, options, retryCount + 1);
    }
    if (shouldRetry401 && options.characterId) {
      await this.authService.refreshAccessToken(options.characterId);
      return this.requestAllPages<T>(path, options, retryCount + 1);
    }

    if (totalPages <= 1) return firstPageItems;

    const all = [...firstPageItems];
    for (let p = 2; p <= totalPages; p++) {
      const arr = await this.request<T[]>(path, {
        ...options,
        query: { ...(options.query ?? {}), page: p }
      }).catch(() => [] as T[]);
      if (Array.isArray(arr)) all.push(...arr);
    }
    return all;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

