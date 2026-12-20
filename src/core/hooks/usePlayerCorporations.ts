import { useEffect, useMemo, useState } from 'react';
import { sortCorporationsByName, type OwnerCorpOption } from '@/core/components/OwnerScopeSelector';

const PLAYER_CORP_MIN_ID = 2_000_000;

const cachedCorpNames = new Map<number, string>();
const inFlightCorpIds = new Set<number>();
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) fn();
}

/**
 * Returns sorted player corporations for the registered characters, resolving names via a single batch POST /universe/names/ lookup.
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
        for (let i = 0; i < missingIds.length; i += 500) {
          const chunk = missingIds.slice(i, i + 500);
          const resolved = await window.eveLens.esi
            .request<Array<{ id: number; name: string }>>('/universe/names/', {
              method: 'POST',
              body: chunk
            })
            .catch(() => []);
          for (const entry of Array.isArray(resolved) ? resolved : []) {
            if (entry.id && entry.name) {
              cachedCorpNames.set(entry.id, entry.name);
            }
          }
        }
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
      playerCorpIds.map((corporationId) => ({
        corporationId,
        name: cachedCorpNames.get(corporationId) ?? `Corp #${corporationId}`
      }))
    );
  }, [playerCorpIds, version]);
}
