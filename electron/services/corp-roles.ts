import type { EsiClient } from './esi-client';

export const CORP_ROLES_SCOPE = 'esi-characters.read_corporation_roles.v1';
export const CORP_WALLET_SCOPE = 'esi-wallet.read_corporation_wallets.v1';

export const CORP_WALLET_ROLES = ['Director', 'Accountant', 'Junior_Accountant'] as const;
export const CORP_STRUCTURE_ROLES = ['Director', 'Station_Manager'] as const;
export const CORP_ASSET_ROLES = ['Director'] as const;
export const CORP_BLUEPRINT_ROLES = ['Director'] as const;
export const CORP_INDUSTRY_JOB_ROLES = ['Director', 'Factory_Manager'] as const;

export const PLAYER_CORP_ID_MIN = 98_000_000;

export type CorpRoleCheckResult = 'allowed' | 'denied' | 'unknown';

export function isPlayerCorporationId(corporationId: number | null | undefined): corporationId is number {
  return typeof corporationId === 'number' && corporationId >= PLAYER_CORP_ID_MIN;
}

export function isEsiForbiddenError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /\bESI 403\b/.test(msg);
}

/**
 * Fetches a character's corporation roles from ESI (cached by EsiClient),
 * returning null when the character lacks the roles scope or the lookup fails.
 */
export async function getCharacterCorpRoles(
  esiClient: EsiClient,
  characterId: number,
  scopes?: readonly string[]
): Promise<string[] | null> {
  if (scopes && !scopes.includes(CORP_ROLES_SCOPE)) {
    return null;
  }

  try {
    const res = await esiClient.request<{ roles?: string[] }>(
      `/characters/${characterId}/roles/`,
      { characterId }
    );
    return Array.isArray(res?.roles) ? res.roles : [];
  } catch {
    return null;
  }
}

/**
 * Checks whether a character holds any of the required corporation roles.
 */
export async function checkCharacterCorpRoles(
  esiClient: EsiClient,
  characterId: number,
  requiredRoles: readonly string[],
  scopes?: readonly string[]
): Promise<CorpRoleCheckResult> {
  const roles = await getCharacterCorpRoles(esiClient, characterId, scopes);
  if (roles === null) return 'unknown';
  return roles.some((role) => requiredRoles.includes(role)) ? 'allowed' : 'denied';
}

/**
 * Finds the first scoped candidate confirmed to hold one of the required corporation roles.
 * Returns any scoped candidates whose roles could not be verified as fallbackCandidates.
 */
export async function findFirstCharacterWithCorpRoles<
  T extends { characterId: number; scopes: string[] }
>(
  esiClient: EsiClient,
  candidates: readonly T[],
  requiredScope: string,
  requiredRoles: readonly string[]
): Promise<{ character: T | null; fallbackCandidates: T[] }> {
  const scoped = candidates.filter((c) => c.scopes.includes(requiredScope));
  const fallbackCandidates: T[] = [];

  for (const candidate of scoped) {
    const status = await checkCharacterCorpRoles(
      esiClient,
      candidate.characterId,
      requiredRoles,
      candidate.scopes
    );
    if (status === 'allowed') {
      return { character: candidate, fallbackCandidates: [] };
    }
    if (status === 'unknown') {
      fallbackCandidates.push(candidate);
    }
  }

  return { character: null, fallbackCandidates };
}
