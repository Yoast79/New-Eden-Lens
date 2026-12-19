export interface PilotOption {
  characterId: number;
  characterName: string;
}

export function resolveTargetPilotId(
  selectedCharId: number | null,
  activeCharacterId: number | null,
  characters: readonly PilotOption[]
): number | null {
  if (selectedCharId !== null && characters.some((c) => c.characterId === selectedCharId)) {
    return selectedCharId;
  }
  if (activeCharacterId !== null && characters.some((c) => c.characterId === activeCharacterId)) {
    return activeCharacterId;
  }
  return characters[0]?.characterId ?? null;
}

export function getPilotName(
  characterId: number | null,
  characters: readonly PilotOption[]
): string | null {
  if (characterId === null) return null;
  return characters.find((c) => c.characterId === characterId)?.characterName ?? null;
}

export function formatAutopilotStatus(
  action: 'destination' | 'waypoint',
  destinationLabel: string,
  pilotName: string | null
): string {
  const prefix =
    action === 'destination' ? 'Autopilot destination set to' : 'Autopilot waypoint added:';
  return pilotName
    ? `${prefix} ${destinationLabel} for ${pilotName}.`
    : `${prefix} ${destinationLabel}.`;
}
