import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { useAccounts } from '@/core/contexts/AccountContext';
import type { OwnerScopeValue } from '@/core/components/OwnerScopeSelector';

export function sortCharactersByName<T extends { characterName: string }>(chars: readonly T[]): T[] {
  return [...chars].sort((a, b) => a.characterName.localeCompare(b.characterName));
}

export function useSyncedPilot(options?: {
  defaultToAll?: boolean;
  syncGlobal?: boolean;
}): [number | null, (next: SetStateAction<number | null>) => void] {
  const defaultToAll = options?.defaultToAll ?? false;
  const syncGlobal = options?.syncGlobal ?? true;
  const { activeCharacterId, selectCharacter } = useAccounts();

  const [selectedId, setSelectedId] = useState<number | null>(() =>
    defaultToAll ? null : activeCharacterId
  );
  const selectedIdRef = useRef<number | null>(selectedId);
  selectedIdRef.current = selectedId;

  useEffect(() => {
    if (activeCharacterId === null) return;
    if (defaultToAll) {
      setSelectedId((prev) => (prev === null ? null : activeCharacterId));
    } else {
      setSelectedId(activeCharacterId);
    }
  }, [activeCharacterId, defaultToAll]);

  const setPilot = useCallback(
    (next: SetStateAction<number | null>) => {
      const resolved = typeof next === 'function' ? next(selectedIdRef.current) : next;
      setSelectedId(resolved);
      if (syncGlobal && resolved !== null) {
        selectCharacter(resolved);
      }
    },
    [syncGlobal, selectCharacter]
  );

  return [selectedId, setPilot];
}

export function useSyncedOwnerScope(
  initialScope: OwnerScopeValue | (() => OwnerScopeValue)
): [OwnerScopeValue, (next: OwnerScopeValue) => void] {
  const { activeCharacterId, selectCharacter } = useAccounts();
  const [scope, setScopeState] = useState<OwnerScopeValue>(initialScope);

  useEffect(() => {
    if (activeCharacterId === null) return;
    setScopeState((prev) =>
      prev.kind === 'char' && prev.characterId !== activeCharacterId
        ? { ...prev, characterId: activeCharacterId }
        : prev
    );
  }, [activeCharacterId]);

  const setScope = useCallback(
    (next: OwnerScopeValue) => {
      setScopeState(next);
      if (next.kind === 'char') {
        selectCharacter(next.characterId);
      }
    },
    [selectCharacter]
  );

  return [scope, setScope];
}
