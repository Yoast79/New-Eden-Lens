import { useEffect, useMemo, useState } from 'react';
import { sortCorporationsByName, type OwnerCorpOption } from '@/core/components/OwnerScopeSelector';

const PLAYER_CORP_MIN_ID = 2_000_000;
const CORP_NAMES_CACHE_KEY = 'eveLens:corpNamesCache:v1';

interface CachedCorpEntry {
  name: string;
  ticker?: string;
}

const cachedCorpNames = new Map<number, CachedCorpEntry>();
const inFlightCorpIds = new Set<number>();
const listeners = new Set<() => void>();

function hydrateCorpNamesCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(CORP_NAMES_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CachedCorpEntry>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (Number.isFinite(id) && id > 0 && v && typeof v.name === 'string' && v.name.trim()) {
        cachedCorpNames.set(id, { name: v.name, ticker: v.ticker });
      }
    }
  } catch {
    // ignore corrupt cache
  }
}

function persistCorpNamesCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const out: Record<string, CachedCorpEntry> = {};
    for (const [id, entry] of cachedCorpNames.entries()) {
      out[String(id)] = entry;
    }
    localStorage.setItem(CORP_NAMES_CACHE_KEY, JSON.stringify(out));
  } catch {
    // ignore storage quota failures
  }
}

hydrateCorpNamesCache();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

export async function resolveCorporationNamesBatch(
  ids: number[],
  esiRequest: <T>(path: string, options?: { method?: 'GET' | 'POST'; body?: unknown }) => Promise<T>,
  targetCache: Map<number, CachedCorpEntry> = cachedCorpNames
): Promise<void> {
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const resolved = await esiRequest<Array<{ id: number; name: string }>>('/universe/names/', {
      method: 'POST',
      body: chunk
    }).catch(() => []);
    for (const entry of Array.isArray(resolved) ? resolved : []) {
      if (entry.id && entry.name) {
        const existing = targetCache.get(entry.id);
        targetCache.set(entry.id, { name: entry.name, ticker: existing?.ticker });
      }
    }

    const stillMissing = chunk.filter((id) => !targetCache.has(id));
    if (stillMissing.length > 0) {
      await Promise.all(
        stillMissing.map(async (id) => {
          const info = await esiRequest<{ name?: string; ticker?: string }>(`/corporations/${id}/`).catch(
            () => null
          );
          if (info && typeof info.name === 'string' && info.name.trim()) {
            targetCache.set(id, { name: info.name, ticker: info.ticker });
          }
        })
      );
    }
  }
}

/**
 * Returns sorted player corporations for the registered characters, resolving names via a batch POST /universe/names/ lookup with /corporations/{id}/ fallback.
 */
export function usePlayerCorporations(
  characters: Array<{ corporationId: number | null }>
): OwnerCorpOption[] {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const bump = () => setVersion((v) => v + 1);
    listeners.add(bump);
    return () => {
      listeners.delete(bump);
    };
  }, []);

  const playerCorpIds = useMemo(() => {
    const ids = new Set<number>();
    for (const c of characters) {
      if (c.corporationId && c.corporationId >= PLAYER_CORP_MIN_ID) {
        ids.add(c.corporationId);
      }
    }
    return Array.from(ids);
  }, [characters]);

  useEffect(() => {
    const missingIds = playerCorpIds.filter(
      (id) => !cachedCorpNames.has(id) && !inFlightCorpIds.has(id)
    );
    if (missingIds.length === 0) return;

    for (const id of missingIds) inFlightCorpIds.add(id);

    const resolveBatch = async () => {
      try {
        await resolveCorporationNamesBatch(missingIds, (path, options) =>
          window.eveLens.esi.request(path, options)
        );
        persistCorpNamesCache();
        notifyListeners();
      } finally {
        for (const id of missingIds) inFlightCorpIds.delete(id);
      }
    };

    void resolveBatch();
  }, [playerCorpIds]);

  return useMemo(() => {
    void version;
    return sortCorporationsByName(
      playerCorpIds.map((corporationId) => {
        const entry = cachedCorpNames.get(corporationId);
        return {
          corporationId,
          name: entry?.name ?? `Corp #${corporationId}`,
          ticker: entry?.ticker
        };
      })
    );
  }, [playerCorpIds, version]);
}
