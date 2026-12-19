import { describe, expect, it } from 'vitest';
import type { EsiStatusSnapshot } from '@shared/types/esi';
import {
  deriveLoadingStatus,
  formatElapsedDuration
} from '@shared/utils/loadingDiagnostics';

function baseStatus(overrides: Partial<EsiStatusSnapshot> = {}): EsiStatusSnapshot {
  return {
    compatibilityDate: '2026-08-18',
    errorLimitRemain: 100,
    errorLimitReset: 60,
    rateLimitedUntil: null,
    errorLimitPausedUntil: null,
    activeRequests: 0,
    queuedRequests: 0,
    lastError: null,
    ...overrides
  };
}

describe('formatElapsedDuration', () => {
  it('formats seconds and minutes cleanly', () => {
    expect(formatElapsedDuration(0)).toBe('0s');
    expect(formatElapsedDuration(14_200)).toBe('14s');
    expect(formatElapsedDuration(65_000)).toBe('1m 05s');
  });
});

describe('deriveLoadingStatus', () => {
  const now = 1_000_000;

  it('reports RATE LIMITED (429) with countdown when rateLimitedUntil is in the future', () => {
    const res = deriveLoadingStatus({
      esiStatus: baseStatus({
        rateLimitedUntil: now + 14_200,
        lastError: '429 Too Many Requests (cooldown 15s)'
      }),
      elapsedMs: 5_000,
      lastProgressChangeAgoMs: 5_000,
      now
    });
    expect(res.phase).toBe('rate_limited');
    expect(res.tone).toBe('warning');
    expect(res.badge).toBe('RATE LIMITED (429)');
    expect(res.detail).toContain('resuming in 15s');
    expect(res.lastError).toBe('429 Too Many Requests (cooldown 15s)');
  });

  it('reports ESI THROTTLED when errorLimitPausedUntil is active', () => {
    const res = deriveLoadingStatus({
      esiStatus: baseStatus({
        errorLimitRemain: 10,
        errorLimitPausedUntil: now + 8_500
      }),
      elapsedMs: 12_000,
      lastProgressChangeAgoMs: 12_000,
      now
    });
    expect(res.phase).toBe('error_limit_pause');
    expect(res.tone).toBe('warning');
    expect(res.badge).toBe('ESI THROTTLED');
    expect(res.detail).toContain('10 left');
    expect(res.detail).toContain('pausing 9s');
  });

  it('reports PROCESSING with active and queued ESI counts', () => {
    const res = deriveLoadingStatus({
      esiStatus: baseStatus({ activeRequests: 2, queuedRequests: 11 }),
      elapsedMs: 4_000,
      lastProgressChangeAgoMs: 2_000,
      now,
      fallbackLabel: 'Syncing wallet & assets...'
    });
    expect(res.phase).toBe('processing');
    expect(res.tone).toBe('accent');
    expect(res.badge).toBe('PROCESSING');
    expect(res.queueSummary).toBe('2 active ESI (11 queued)');
    expect(res.elapsedLabel).toBe('4s');
  });

  it('reports SLOW RESPONSE vs WAITING ON API when no progress has occurred for 15s+', () => {
    const slowEsi = deriveLoadingStatus({
      esiStatus: baseStatus({ activeRequests: 1, queuedRequests: 3 }),
      elapsedMs: 22_000,
      lastProgressChangeAgoMs: 18_000,
      now
    });
    expect(slowEsi.phase).toBe('stalled');
    expect(slowEsi.badge).toBe('SLOW RESPONSE');
    expect(slowEsi.detail).toContain('18s without progress');

    const externalWait = deriveLoadingStatus({
      esiStatus: baseStatus({ activeRequests: 0, queuedRequests: 0 }),
      elapsedMs: 20_000,
      lastProgressChangeAgoMs: 16_000,
      now
    });
    expect(externalWait.phase).toBe('stalled');
    expect(externalWait.badge).toBe('WAITING ON API');
    expect(externalWait.detail).toContain('16s without progress');
  });
});
