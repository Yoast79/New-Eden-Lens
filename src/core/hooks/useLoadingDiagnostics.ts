import { useEffect, useMemo, useRef, useState } from 'react';
import type { EsiStatusSnapshot } from '@shared/types/esi';
import {
  deriveLoadingStatus,
  type LoadingDiagnosticState
} from '@shared/utils/loadingDiagnostics';

export function useLoadingDiagnostics(
  active: boolean,
  progressKey: string | number,
  fallbackLabel?: string
): LoadingDiagnosticState {
  const startedAtRef = useRef<number>(Date.now());
  const lastProgressAtRef = useRef<number>(Date.now());
  const prevProgressKeyRef = useRef<string | number>(progressKey);
  const wasActiveRef = useRef<boolean>(false);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [esiStatus, setEsiStatus] = useState<EsiStatusSnapshot | null>(null);

  if (active && !wasActiveRef.current) {
    const now = Date.now();
    startedAtRef.current = now;
    lastProgressAtRef.current = now;
    prevProgressKeyRef.current = progressKey;
  }
  wasActiveRef.current = active;

  useEffect(() => {
    if (!active) return;
    if (prevProgressKeyRef.current !== progressKey) {
      prevProgressKeyRef.current = progressKey;
      lastProgressAtRef.current = Date.now();
    }
  }, [active, progressKey]);

  useEffect(() => {
    if (!active) {
      setEsiStatus(null);
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const snap = await window.eveLens.esi.getStatus();
        if (!cancelled) {
          setEsiStatus(snap);
          setNowMs(Date.now());
        }
      } catch {
        if (!cancelled) {
          setNowMs(Date.now());
        }
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [active]);

  return useMemo(
    () =>
      deriveLoadingStatus({
        esiStatus,
        elapsedMs: Math.max(0, nowMs - startedAtRef.current),
        lastProgressChangeAgoMs: Math.max(0, nowMs - lastProgressAtRef.current),
        now: nowMs,
        fallbackLabel
      }),
    [esiStatus, nowMs, fallbackLabel]
  );
}
