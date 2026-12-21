import React, { useId, useMemo } from 'react';
import { User } from 'lucide-react';

export interface PilotSelectorCharacter {
  characterId: number;
  characterName: string;
}

interface PilotSelectorProps {
  characters: PilotSelectorCharacter[];
  value: number | null;
  onChange: (characterId: number | null) => void;
  label?: string;
  emptyText?: string;
  allLabel?: string;
}

/**
 * Consistent pilot selector dropdown used across modules for targeting an active character.
 */
export const PilotSelector: React.FC<PilotSelectorProps> = ({
  characters,
  value,
  onChange,
  label = 'Pilot',
  emptyText,
  allLabel
}) => {
  const selectId = useId();
  const sortedCharacters = useMemo(
    () =>
      [...characters].sort((a, b) =>
        a.characterName.localeCompare(b.characterName, undefined, { sensitivity: 'base' })
      ),
    [characters]
  );

  if (sortedCharacters.length === 0) {
    if (!emptyText) return null;
    return (
      <span className="border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-muted">
        {emptyText}
      </span>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <label
        htmlFor={selectId}
        className="inline-flex items-center gap-1 text-[11px] text-eve-muted"
      >
        <User className="h-3 w-3 text-eve-accent" aria-hidden="true" />
        <span>{label}</span>
      </label>
      <select
        id={selectId}
        value={allLabel ? (value === null ? 'all' : String(value)) : (value ?? '')}
        onChange={(e) => {
          if (allLabel) {
            onChange(e.target.value === 'all' ? null : Number(e.target.value));
          } else {
            onChange(e.target.value ? Number(e.target.value) : null);
          }
        }}
        className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus-visible:ring-1 focus-visible:ring-eve-accent"
      >
        {allLabel && (
          <option value="all" className="bg-eve-bg text-eve-text">
            {allLabel}
          </option>
        )}
        {sortedCharacters.map((c) => (
          <option key={c.characterId} value={c.characterId} className="bg-eve-bg text-eve-text">
            {c.characterName}
          </option>
        ))}
      </select>
    </div>
  );
};
