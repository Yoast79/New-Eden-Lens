import React, { useId, useMemo } from 'react';
import { Building2, User, Users } from 'lucide-react';

export type OwnerScopeValue =
  | { kind: 'all_with_corp' }
  | { kind: 'all_chars' }
  | { kind: 'all_corps' }
  | { kind: 'char'; characterId: number; includeCorp: boolean }
  | { kind: 'corp'; corporationId: number };

export interface OwnerCorpOption {
  corporationId: number;
  name: string;
  ticker?: string;
}

export interface OwnerScopeCharacter {
  characterId: number;
  characterName: string;
  corporationId: number | null;
}

const PLAYER_CORP_MIN_ID = 2_000_000;

export function sortCharactersByName<T extends { characterName: string }>(characters: readonly T[]): T[] {
  return [...characters].sort((a, b) =>
    a.characterName.localeCompare(b.characterName, undefined, { sensitivity: 'base' })
  );
}

export function sortCorporationsByName<T extends { name: string }>(corporations: readonly T[]): T[] {
  return [...corporations].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  );
}

export function ownerScopeToQueryParams(
  scope: OwnerScopeValue,
  fallbackCharacterId: number | null,
  characters: OwnerScopeCharacter[]
): {
  characterId: number | null;
  includeCorp: boolean;
  corporationId: number | null;
  corpOnly: boolean;
  skillPilotId: number | null;
  useAllCharactersAssets: boolean;
} {
  const defaultPilotId = fallbackCharacterId ?? characters[0]?.characterId ?? null;
  if (scope.kind === 'all_with_corp') {
    return {
      characterId: null,
      includeCorp: true,
      corporationId: null,
      corpOnly: false,
      skillPilotId: defaultPilotId,
      useAllCharactersAssets: true
    };
  }
  if (scope.kind === 'all_chars') {
    return {
      characterId: null,
      includeCorp: false,
      corporationId: null,
      corpOnly: false,
      skillPilotId: defaultPilotId,
      useAllCharactersAssets: true
    };
  }
  if (scope.kind === 'all_corps') {
    return {
      characterId: null,
      includeCorp: true,
      corporationId: null,
      corpOnly: true,
      skillPilotId: defaultPilotId,
      useAllCharactersAssets: false
    };
  }
  if (scope.kind === 'corp') {
    const corpChars = characters.filter((c) => c.corporationId === scope.corporationId);
    const matchingFallback =
      fallbackCharacterId !== null
        ? corpChars.find((c) => c.characterId === fallbackCharacterId)?.characterId
        : undefined;
    const skillPilotId = matchingFallback ?? corpChars[0]?.characterId ?? defaultPilotId;
    return {
      characterId: null,
      includeCorp: true,
      corporationId: scope.corporationId,
      corpOnly: true,
      skillPilotId,
      useAllCharactersAssets: false
    };
  }
  return {
    characterId: scope.characterId,
    includeCorp: scope.includeCorp,
    corporationId: null,
    corpOnly: false,
    skillPilotId: scope.characterId,
    useAllCharactersAssets: false
  };
}

function encodeScopeValue(scope: OwnerScopeValue): string {
  if (scope.kind === 'all_with_corp') return 'all_with_corp';
  if (scope.kind === 'all_chars') return 'all_chars';
  if (scope.kind === 'all_corps') return 'all_corps';
  if (scope.kind === 'char') return `char:${scope.characterId}`;
  return `corp:${scope.corporationId}`;
}

interface OwnerScopeSelectorProps {
  characters: OwnerScopeCharacter[];
  corporations: OwnerCorpOption[];
  value: OwnerScopeValue;
  onChange: (next: OwnerScopeValue) => void;
  label?: string;
  showIncludeCorpToggle?: boolean;
}

/**
 * Unified pilot and corporation scope selector used across modules that support both personal and corp data.
 */
export const OwnerScopeSelector: React.FC<OwnerScopeSelectorProps> = ({
  characters,
  corporations,
  value,
  onChange,
  label = 'Owner',
  showIncludeCorpToggle = true
}) => {
  const selectId = useId();
  const sortedCharacters = useMemo(() => sortCharactersByName(characters), [characters]);
  const sortedCorporations = useMemo(() => sortCorporationsByName(corporations), [corporations]);

  if (sortedCharacters.length === 0 && sortedCorporations.length === 0) return null;

  const selectedChar =
    value.kind === 'char'
      ? sortedCharacters.find((c) => c.characterId === value.characterId)
      : undefined;
  const charHasPlayerCorp =
    selectedChar?.corporationId !== null &&
    selectedChar?.corporationId !== undefined &&
    selectedChar.corporationId >= PLAYER_CORP_MIN_ID;

  const Icon =
    value.kind === 'corp' || value.kind === 'all_corps'
      ? Building2
      : value.kind === 'all_with_corp' || value.kind === 'all_chars'
        ? Users
        : User;

  return (
    <div className="flex items-center gap-1.5">
      <label
        htmlFor={selectId}
        className="inline-flex items-center gap-1 text-[11px] text-eve-muted"
      >
        <Icon className="h-3 w-3 text-eve-accent" aria-hidden="true" />
        <span>{label}</span>
      </label>
      <select
        id={selectId}
        value={encodeScopeValue(value)}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === 'all_with_corp') {
            onChange({ kind: 'all_with_corp' });
          } else if (raw === 'all_chars') {
            onChange({ kind: 'all_chars' });
          } else if (raw === 'all_corps') {
            onChange({ kind: 'all_corps' });
          } else if (raw.startsWith('char:')) {
            const characterId = Number(raw.slice(5));
            const prevIncludeCorp = value.kind === 'char' ? value.includeCorp : true;
            onChange({ kind: 'char', characterId, includeCorp: prevIncludeCorp });
          } else if (raw.startsWith('corp:')) {
            onChange({ kind: 'corp', corporationId: Number(raw.slice(5)) });
          }
        }}
        className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus-visible:ring-1 focus-visible:ring-eve-accent"
      >
        {sortedCorporations.length > 0 && (
          <option value="all_with_corp" className="bg-eve-bg text-eve-text">
            All Characters + Corps
          </option>
        )}
        <option value="all_chars" className="bg-eve-bg text-eve-text">
          All Characters
        </option>
        {sortedCorporations.length > 0 && (
          <optgroup label="Corporations" className="bg-eve-bg text-eve-muted">
            {sortedCorporations.length > 1 && (
              <option value="all_corps" className="bg-eve-bg text-eve-text">
                All Corporations
              </option>
            )}
            {sortedCorporations.map((corp) => (
              <option
                key={corp.corporationId}
                value={`corp:${corp.corporationId}`}
                className="bg-eve-bg text-eve-text"
              >
                {corp.ticker ? `${corp.name} [${corp.ticker}]` : corp.name}
              </option>
            ))}
          </optgroup>
        )}
        {sortedCharacters.length > 0 && (
          <optgroup label="Characters" className="bg-eve-bg text-eve-muted">
            {sortedCharacters.map((c) => (
              <option
                key={c.characterId}
                value={`char:${c.characterId}`}
                className="bg-eve-bg text-eve-text"
              >
                {c.characterName}
              </option>
            ))}
          </optgroup>
        )}
      </select>
      {showIncludeCorpToggle && value.kind === 'char' && charHasPlayerCorp && (
        <label
          className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-eve-muted hover:text-eve-text"
          title="Include corporation assets, blueprints, and jobs for this character's corporation"
        >
          <input
            type="checkbox"
            checked={value.includeCorp}
            onChange={(e) =>
              onChange({
                kind: 'char',
                characterId: value.characterId,
                includeCorp: e.target.checked
              })
            }
          />
          <span>+ Corp</span>
        </label>
      )}
    </div>
  );
};
