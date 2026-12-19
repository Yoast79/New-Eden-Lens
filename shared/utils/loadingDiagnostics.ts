import type { EsiStatusSnapshot } from '../types/esi';

export type LoadingDiagnosticPhase =
  | 'rate_limited'
  | 'error_limit_pause'
  | 'processing'
  | 'stalled'
  | 'idle';

export interface LoadingDiagnosticState {
  phase: LoadingDiagnosticPhase;
  badge: string;
  detail: string;
  tone: 'accent' | 'warning' | 'danger';
  elapsedLabel: string;
  queueSummary: string | null;
  lastError: string | null;
}

export function formatElapsedDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
}

export function deriveLoadingStatus(input: {
  esiStatus: EsiStatusSnapshot | null;
  elapsedMs: number;
  lastProgressChangeAgoMs: number;
  now?: number;
  stalledAfterMs?: number;
  fallbackLabel?: string;
}): LoadingDiagnosticState {
  const now = input.now ?? Date.now();
  const stalledAfterMs = input.stalledAfterMs ?? 15_000;
  const elapsedLabel = formatElapsedDuration(input.elapsedMs);
  const esi = input.esiStatus;
  const active = esi?.activeRequests ?? 0;
  const queued = esi?.queuedRequests ?? 0;
  const queueSummary =
    active > 0 || queued > 0
      ? `${active} active ESI${queued > 0 ? ` (${queued} queued)` : ''}`
      : null;
  const lastError = esi?.lastError ?? null;

  if (esi?.rateLimitedUntil && esi.rateLimitedUntil > now) {
    const remainSec = Math.max(1, Math.ceil((esi.rateLimitedUntil - now) / 1000));
    return {
      phase: 'rate_limited',
      badge: 'RATE LIMITED (429)',
      detail: `ESI cooldown active: resuming in ${remainSec}s`,
      tone: 'warning',
      elapsedLabel,
      queueSummary,
      lastError
    };
  }

  if (esi?.errorLimitPausedUntil && esi.errorLimitPausedUntil > now) {
    const remainSec = Math.max(1, Math.ceil((esi.errorLimitPausedUntil - now) / 1000));
    return {
      phase: 'error_limit_pause',
      badge: 'ESI THROTTLED',
      detail: `ESI error budget low (${esi.errorLimitRemain ?? 0} left): pausing ${remainSec}s`,
      tone: 'warning',
      elapsedLabel,
      queueSummary,
      lastError
    };
  }

  if (input.lastProgressChangeAgoMs >= stalledAfterMs) {
    const stallSec = Math.floor(input.lastProgressChangeAgoMs / 1000);
    if (active > 0 || queued > 0) {
      return {
        phase: 'stalled',
        badge: 'SLOW RESPONSE',
        detail: `Still waiting on ESI (${stallSec}s without progress)`,
        tone: 'warning',
        elapsedLabel,
        queueSummary,
        lastError
      };
    }
    return {
      phase: 'stalled',
      badge: 'WAITING ON API',
      detail: `Waiting on external API (zKillboard / ESI) or local processing (${stallSec}s without progress)`,
      tone: 'warning',
      elapsedLabel,
      queueSummary,
      lastError
    };
  }

  if (active > 0 || queued > 0) {
    return {
      phase: 'processing',
      badge: 'PROCESSING',
      detail: input.fallbackLabel || 'Fetching data from ESI...',
      tone: 'accent',
      elapsedLabel,
      queueSummary,
      lastError
    };
  }

  return {
    phase: 'idle',
    badge: 'PROCESSING',
    detail: input.fallbackLabel || 'Working...',
    tone: 'accent',
    elapsedLabel,
    queueSummary,
    lastError
  };
}
