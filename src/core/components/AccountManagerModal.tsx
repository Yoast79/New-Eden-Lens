import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Check,
  ChevronRight,
  Copy,
  Crown,
  ExternalLink,
  FolderPlus,
  GripVertical,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Star,
  Trash2,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { DEFAULT_ESI_SCOPES } from '@shared/constants/eve';
import type { CharacterRecord, EveAccountRecord } from '@shared/types/esi';
import type { OrgSummaryDto } from '@shared/types/modules-data';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useTheme } from '@/core/contexts/ThemeContext';
import { EveIcon } from './EveIcon';
import { EveLoginButton } from './EveLoginButton';
import { ConfirmModal } from './ConfirmModal';
import { useModalEscape } from './ModalShell';

const PKCE_CALLBACK = 'http://127.0.0.1:14580/callback';
const CHAR_COLORS = ['#00F0FF', '#E5A93C', '#2EE59D', '#E8683C', '#A855F7', '#F43F5E', ''];
const ACCOUNT_ORDER_STORAGE_KEY = 'nel:account-order:v1';
const OMEGA_STORAGE_KEY = 'eveLens:omegaExpiries';

function fuzzyMatch(query: string, target: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const t = target.toLowerCase();
  if (t.includes(q)) return true;
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length;
}

function loadOmegaExpiries(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(OMEGA_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function loadSavedAccountOrder(): number[] {
  try {
    const raw = window.localStorage.getItem(ACCOUNT_ORDER_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

export function AccountManagerModal({ onClose }: { onClose: () => void }) {
  const {
    accounts,
    characters,
    activeCharacterId,
    isAuthenticating,
    authError,
    selectCharacter,
    loginCharacter,
    removeCharacter,
    setMainCharacter,
    updateCharacterMeta,
    reloadCharacterApi,
    createAccount,
    renameAccount,
    deleteAccount,
    assignCharacterAccount,
    clearAuthError
  } = useAccounts();
  const { settings, updateSettings } = useTheme();

  const [newAccountLabel, setNewAccountLabel] = useState('');
  const [editingAccountId, setEditingAccountId] = useState<number | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [clientIdInput, setClientIdInput] = useState(settings?.esiClientId ?? '');
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [ssoCleared, setSsoCleared] = useState(false);
  const [syncingCharId, setSyncingCharId] = useState<number | null>(null);

  // Popup state for adding a new character / account via EVE SSO
  const [addPopupAccountId, setAddPopupAccountId] = useState<number | null | undefined>(undefined);
  const [confirmDeleteAccountId, setConfirmDeleteAccountId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [postAddChar, setPostAddChar] = useState<CharacterRecord | null>(null);
  const [postAddMode, setPostAddMode] = useState<'existing' | 'new'>('existing');
  const [postAddExistingId, setPostAddExistingId] = useState<number | ''>('');
  const [postAddNewName, setPostAddNewName] = useState('');
  const [postAddNewDesc, setPostAddNewDesc] = useState('');
  const [accountDescriptions, setAccountDescriptions] = useState<Record<number, string>>(() => {
    try {
      const raw = window.localStorage.getItem('eveLens:accountDescriptions');
      return raw ? (JSON.parse(raw) as Record<number, string>) : {};
    } catch {
      return {};
    }
  });

  // Account drag-and-drop sorting with live displacement
  const [accountOrder, setAccountOrder] = useState<number[]>(() => loadSavedAccountOrder());
  const [dragAccountId, setDragAccountId] = useState<number | null>(null);
  const [dragAccountOrder, setDragAccountOrder] = useState<number[] | null>(null);
  const [orgMap, setOrgMap] = useState<Record<number, OrgSummaryDto>>({});
  const [omegaDates, setOmegaDates] = useState<Record<string, string>>(() => loadOmegaExpiries());
  const [omegaWarn7d, setOmegaWarn7d] = useState<boolean>(
    () => window.localStorage.getItem('eveLens:omegaWarn7d') === 'true'
  );
  const [omegaAlert, setOmegaAlert] = useState<{
    accountLabel: string;
    kind: 'expired' | 'soon';
    daysLeft: number;
  } | null>(null);

  const updateOmegaExpiry = (accountLabel: string, value: string) => {
    setOmegaDates((prev) => {
      const next = { ...prev, [accountLabel]: value };
      if (!value) delete next[accountLabel];
      window.localStorage.setItem(OMEGA_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event('eveLens:omegaExpiriesUpdated'));
      return next;
    });
  };

  useEffect(() => {
    void window.eveLens.analytics
      .getOrgSummaries()
      .then((list) => {
        const next: Record<number, OrgSummaryDto> = {};
        for (const o of list) next[o.characterId] = o;
        setOrgMap(next);
      })
      .catch(() => {});
  }, [characters.length]);

  const hasClientId = Boolean(settings?.esiClientId?.trim());

  const orderedAccounts = useMemo(() => {
    const order = dragAccountOrder ?? accountOrder;
    const byId = new Map(accounts.map((a) => [a.id, a]));
    const sorted = order
      .map((id) => byId.get(id))
      .filter((a): a is EveAccountRecord => Boolean(a));
    for (const a of accounts) {
      if (!order.includes(a.id)) sorted.push(a);
    }
    return sorted;
  }, [accounts, accountOrder, dragAccountOrder]);

  const displaceAccount = (targetId: number) => {
    if (dragAccountId === null || dragAccountId === targetId) return;
    setDragAccountOrder((prev) => {
      const ids = [...(prev ?? orderedAccounts.map((a) => a.id))];
      const from = ids.indexOf(dragAccountId);
      const to = ids.indexOf(targetId);
      if (from === -1 || to === -1 || from === to) return prev;
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      return ids;
    });
  };

  const commitAccountDrag = () => {
    if (dragAccountOrder) {
      setAccountOrder(dragAccountOrder);
      try {
        window.localStorage.setItem(ACCOUNT_ORDER_STORAGE_KEY, JSON.stringify(dragAccountOrder));
      } catch {
        // ignore storage errors
      }
    }
    setDragAccountId(null);
    setDragAccountOrder(null);
  };

  const handleMoveToNewAccount = async (charId: number, label: string) => {
    const clean = label.trim() || `EVE Account ${accounts.length + 1}`;
    const created = await createAccount(clean);
    await assignCharacterAccount(charId, created.id);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const label = newAccountLabel.trim() || `EVE Account ${accounts.length + 1}`;
    await createAccount(label);
    setNewAccountLabel('');
  };

  const handleSaveClientId = async () => {
    await updateSettings({ esiClientId: clientIdInput.trim() });
  };

  const handleCopyCallback = async () => {
    await window.eveLens.clipboard.writeText(PKCE_CALLBACK);
    setCopiedCallback(true);
    setTimeout(() => setCopiedCallback(false), 1500);
  };

  const handleClearSsoSession = async () => {
    await window.eveLens.auth.clearSsoSession();
    setSsoCleared(true);
    setTimeout(() => setSsoCleared(false), 2500);
  };

  const handleConfirmLoginPopup = async () => {
    let targetAccountId = addPopupAccountId ?? null;
    if (targetAccountId === null && accounts.length === 0) {
      const created = await createAccount('Account 1 (Main)');
      targetAccountId = created.id;
    }
    const added = await loginCharacter(undefined, targetAccountId);
    if (added) {
      setAddPopupAccountId(undefined);
    }
  };

  const handleReloadApi = async (characterId: number) => {
    setSyncingCharId(characterId);
    try {
      await reloadCharacterApi(characterId);
    } finally {
      setSyncingCharId(null);
    }
  };

  const unassignedChars = characters.filter(
    (c) => c.accountId === null || !accounts.some((a) => a.id === c.accountId)
  );

  const accountCharCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const c of characters) {
      if (c.accountId !== null) counts[c.accountId] = (counts[c.accountId] ?? 0) + 1;
    }
    return counts;
  }, [characters]);

  const firstOpenAccountId =
    orderedAccounts.find((a) => (accountCharCounts[a.id] ?? 0) < 3)?.id ?? null;

  const handleDirectAddCharacter = async () => {
    if (!hasClientId) {
      setAddPopupAccountId(firstOpenAccountId);
      return;
    }
    const added = await loginCharacter(undefined, null);
    if (added) {
      const availableAcc = orderedAccounts.find((a) => (accountCharCounts[a.id] ?? 0) < 3);
      setPostAddMode(availableAcc ? 'existing' : 'new');
      setPostAddExistingId(availableAcc ? availableAcc.id : '');
      setPostAddNewName('');
      setPostAddNewDesc('');
      setPostAddChar(added);
    }
  };

  const handleConfirmPostAdd = async () => {
    if (!postAddChar) return;
    if (postAddMode === 'existing') {
      if (postAddExistingId !== '') {
        await assignCharacterAccount(postAddChar.characterId, Number(postAddExistingId));
      }
      setPostAddChar(null);
      return;
    }
    const label = postAddNewName.trim() || `Account ${accounts.length + 1}`;
    const created = await createAccount(label);
    if (postAddNewDesc.trim()) {
      setAccountDescriptions((prev) => {
        const next = { ...prev, [created.id]: postAddNewDesc.trim() };
        window.localStorage.setItem('eveLens:accountDescriptions', JSON.stringify(next));
        return next;
      });
    }
    await assignCharacterAccount(postAddChar.characterId, created.id);
    setPostAddChar(null);
  };

  const filteredAccounts = useMemo(() => {
    if (!searchQuery.trim()) return orderedAccounts;
    return orderedAccounts.filter((acc) => {
      if (fuzzyMatch(searchQuery, acc.label)) return true;
      return characters.some(
        (c) => c.accountId === acc.id && fuzzyMatch(searchQuery, c.characterName)
      );
    });
  }, [orderedAccounts, characters, searchQuery]);

  const filteredUnassignedChars = useMemo(() => {
    if (!searchQuery.trim()) return unassignedChars;
    return unassignedChars.filter((c) => fuzzyMatch(searchQuery, c.characterName));
  }, [unassignedChars, searchQuery]);

  useEffect(() => {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    for (const [label, dateStr] of Object.entries(omegaDates)) {
      if (!dateStr) continue;
      const expMs = new Date(`${dateStr}T00:00:00`).getTime();
      if (Number.isNaN(expMs)) continue;
      if (expMs < todayStart) {
        updateOmegaExpiry(label, '');
        setOmegaAlert({ accountLabel: label, kind: 'expired', daysLeft: 0 });
        return;
      }
      if (omegaWarn7d) {
        const daysLeft = Math.ceil((expMs - todayStart) / 86_400_000);
        const snoozeUntil = Number(window.localStorage.getItem(`eveLens:omegaSnooze:${label}`) || 0);
        if (daysLeft <= 7 && Date.now() >= snoozeUntil) {
          setOmegaAlert({ accountLabel: label, kind: 'soon', daysLeft });
          return;
        }
      }
    }
  }, [omegaDates, omegaWarn7d]);

  useModalEscape(true, () => {
    if (addPopupAccountId !== undefined) {
      setAddPopupAccountId(undefined);
      return;
    }
    onClose();
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="photon-panel relative flex h-[88vh] w-full max-w-5xl flex-col shadow-2xl"
      >
        {/* Header */}
        <div className="photon-header flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-eve-accent" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Account &amp; Character Manager
            </span>
            <span className="num-mono ml-2 text-[11px] text-eve-muted">
              Accounts: <strong className="text-eve-text">{accounts.length}</strong> | Characters:{' '}
              <strong className="text-eve-text">{characters.length}</strong>
              <label className="ml-3 inline-flex cursor-pointer items-center gap-1.5 align-middle text-[11px] leading-none text-eve-text">
                <input
                  type="checkbox"
                  checked={omegaWarn7d}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setOmegaWarn7d(next);
                    window.localStorage.setItem('eveLens:omegaWarn7d', String(next));
                  }}
                  className="h-3.5 w-3.5 accent-eve-accent"
                />
                <span>Warn 7d before Omega expiry</span>
              </label>
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="text-eve-muted hover:text-eve-text"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Static Search & Add Character Bar */}
        <div className="flex shrink-0 items-center gap-2 border-b border-eve-border bg-eve-panel/90 px-4 py-2.5">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search characters or accounts..."
            className="flex-1 border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void handleDirectAddCharacter()}
            disabled={isAuthenticating}
            className="inline-flex shrink-0 items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {isAuthenticating ? 'Opening EVE SSO...' : 'Add Character'}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {authError && (
            <div className="flex items-center justify-between border border-eve-danger/50 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
              <span>{authError}</span>
              <button type="button" onClick={clearAuthError} className="underline">
                Dismiss
              </button>
            </div>
          )}

          {/* Account Groups */}
          {accounts.length === 0 && characters.length === 0 ? (
            <div className="border border-eve-border bg-eve-bg/40 p-8 text-center">
              <div className="text-sm font-medium text-eve-text">No EVE Accounts Linked Yet</div>
              <p className="mx-auto mt-1 max-w-md text-xs text-eve-muted">
                Click <strong className="text-eve-accent">Add Character</strong> above to authorize your pilots via EVE SSO.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAccounts.map((account) => {
                const accountChars = characters.filter((c) => c.accountId === account.id);
                return (
                  <AccountGroupCard
                    key={account.id}
                    account={account}
                    accountDescription={accountDescriptions[account.id]}
                    characters={accountChars}
                    allAccounts={orderedAccounts}
                    accountCharCounts={accountCharCounts}
                    orgMap={orgMap}
                    activeCharacterId={activeCharacterId}
                    syncingCharId={syncingCharId}
                    isDragging={dragAccountId === account.id}
                    isEditing={editingAccountId === account.id}
                    editingLabel={editingLabel}
                    omegaExpiry={omegaDates[account.label] ?? ''}
                    onChangeOmegaExpiry={(val) => updateOmegaExpiry(account.label, val)}
                    onDragStart={() => {
                      setDragAccountId(account.id);
                      setDragAccountOrder(orderedAccounts.map((a) => a.id));
                    }}
                    onDragOver={() => displaceAccount(account.id)}
                    onDragEnd={commitAccountDrag}
                    onStartRename={() => {
                      setEditingAccountId(account.id);
                      setEditingLabel(account.label);
                    }}
                    onChangeEditLabel={setEditingLabel}
                    onCommitRename={async () => {
                      await renameAccount(account.id, editingLabel);
                      setEditingAccountId(null);
                    }}
                    onDeleteAccount={() => setConfirmDeleteAccountId(account.id)}
                    onOpenAddChar={() => setAddPopupAccountId(account.id)}
                    onSelectCharacter={(id) => {
                      selectCharacter(id);
                      onClose();
                    }}
                    onSetMain={(id) => void setMainCharacter(id)}
                    onUpdateMeta={(id, patch) => void updateCharacterMeta(id, patch)}
                    onAssignAccount={(charId, nextAccId) =>
                      void assignCharacterAccount(charId, nextAccId)
                    }
                    onMoveToNewAccount={(charId, label) => void handleMoveToNewAccount(charId, label)}
                    onReloadApi={(charId) => void handleReloadApi(charId)}
                    onUpdateScopes={(accId) => void loginCharacter(undefined, accId)}
                    onRemoveCharacter={(charId) => void removeCharacter(charId)}
                  />
                );
              })}

              {filteredUnassignedChars.length > 0 && (
                <div className="border-2 border-eve-border-strong bg-eve-bg/60">
                  <div className="flex items-center justify-between border-b border-eve-border bg-eve-panel px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-eve-muted">
                      Unassigned Characters ({filteredUnassignedChars.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleDirectAddCharacter()}
                      className="inline-flex items-center gap-1 border border-eve-border px-2 py-1 text-[11px] text-eve-accent hover:border-eve-accent"
                    >
                      <UserPlus className="h-3 w-3" />
                      Add Pilot
                    </button>
                  </div>
                  <div className="divide-y divide-eve-border">
                    {filteredUnassignedChars.map((char) => (
                      <CharacterRow
                        key={char.characterId}
                        char={char}
                        accounts={orderedAccounts}
                        accountCharCounts={accountCharCounts}
                        org={orgMap[char.characterId]}
                        isActive={char.characterId === activeCharacterId}
                        isSyncing={syncingCharId === char.characterId}
                        onSelect={() => {
                          selectCharacter(char.characterId);
                          onClose();
                        }}
                        onSetMain={() => void setMainCharacter(char.characterId)}
                        onUpdateMeta={(patch) => void updateCharacterMeta(char.characterId, patch)}
                        onAssignAccount={(accId) =>
                          void assignCharacterAccount(char.characterId, accId)
                        }
                        onMoveToNewAccount={(label) =>
                          void handleMoveToNewAccount(char.characterId, label)
                        }
                        onReloadApi={() => void handleReloadApi(char.characterId)}
                        onUpdateScopes={() => void loginCharacter(undefined, char.accountId)}
                        onRemove={() => void removeCharacter(char.characterId)}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Post-Login Account Assignment Popup */}
        {postAddChar && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel w-full max-w-md space-y-4 p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-eve-border pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                  Assign {postAddChar.characterName}
                </span>
                <button
                  type="button"
                  onClick={() => setPostAddChar(null)}
                  className="text-eve-muted hover:text-eve-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPostAddMode('existing')}
                  className={`border px-2.5 py-1.5 text-xs font-semibold ${
                    postAddMode === 'existing'
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  Add to Existing Account
                </button>
                <button
                  type="button"
                  onClick={() => setPostAddMode('new')}
                  className={`border px-2.5 py-1.5 text-xs font-semibold ${
                    postAddMode === 'new'
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  Create New Account
                </button>
              </div>

              {postAddMode === 'existing' ? (
                <div className="space-y-1.5">
                  <label className="text-[11px] uppercase tracking-wider text-eve-muted">
                    Select Account
                  </label>
                  <select
                    value={postAddExistingId}
                    onChange={(e) => setPostAddExistingId(e.target.value ? Number(e.target.value) : '')}
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                  >
                    <option value="">Unassigned</option>
                    {orderedAccounts.map((a) => {
                      const cnt = accountCharCounts[a.id] ?? 0;
                      const full = cnt >= 3;
                      return (
                        <option key={a.id} value={a.id} disabled={full}>
                          {a.label} ({cnt}/3{full ? ' - Full' : ''})
                        </option>
                      );
                    })}
                  </select>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="space-y-1">
                    <label className="text-[11px] uppercase tracking-wider text-eve-muted">
                      Account Name
                    </label>
                    <input
                      type="text"
                      autoFocus
                      value={postAddNewName}
                      onChange={(e) => setPostAddNewName(e.target.value)}
                      placeholder="e.g. Main Account, Dread Alt..."
                      className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] uppercase tracking-wider text-eve-muted">
                      Description (optional)
                    </label>
                    <input
                      type="text"
                      value={postAddNewDesc}
                      onChange={(e) => setPostAddNewDesc(e.target.value)}
                      placeholder="e.g. Subcap PvP / Mining / Cyno..."
                      className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-eve-border pt-3">
                <button
                  type="button"
                  onClick={() => setPostAddChar(null)}
                  className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
                >
                  Skip
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmPostAdd()}
                  className="border border-eve-accent/60 bg-eve-accent-muted px-4 py-1.5 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
                >
                  Okay
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Popup Modal for Adding Character / EVE SSO Login */}
        {addPopupAccountId !== undefined && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
            <div className="photon-panel w-full max-w-md space-y-4 p-4 shadow-2xl">
              <div className="flex items-center justify-between border-b border-eve-border pb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                  Link EVE Character
                </span>
                <button
                  type="button"
                  onClick={() => setAddPopupAccountId(undefined)}
                  className="text-eve-muted hover:text-eve-text"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {!hasClientId && (
                <div className="space-y-2 border border-eve-warning/50 bg-eve-warning/10 p-3">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-eve-warning">
                    <span>EVE Developer Client ID Required</span>
                    <button
                      type="button"
                      onClick={() =>
                        void window.eveLens.app.openExternal('https://developers.eveonline.com/applications')
                      }
                      className="inline-flex items-center gap-1 text-eve-accent hover:underline"
                    >
                      Portal <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={clientIdInput}
                      onChange={(e) => setClientIdInput(e.target.value)}
                      placeholder="Paste Client ID..."
                      className="flex-1 border border-eve-border bg-eve-bg px-2.5 py-1 font-mono text-xs text-eve-text"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveClientId()}
                      disabled={!clientIdInput.trim()}
                      className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent"
                    >
                      Save
                    </button>
                  </div>
                  <div className="flex items-center justify-between text-[10px] text-eve-muted">
                    <span className="font-mono">{PKCE_CALLBACK}</span>
                    <button
                      type="button"
                      onClick={() => void handleCopyCallback()}
                      className="inline-flex items-center gap-1 text-eve-accent"
                    >
                      {copiedCallback ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                      Copy
                    </button>
                  </div>
                </div>
              )}

              {accounts.length > 0 && (
                <div className="space-y-1">
                  <label className="text-[11px] uppercase tracking-wider text-eve-muted">
                    Assign to Account
                  </label>
                  <select
                    value={addPopupAccountId ?? ''}
                    onChange={(e) =>
                      setAddPopupAccountId(e.target.value ? Number(e.target.value) : null)
                    }
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                  >
                    <option value="">Unassigned</option>
                    {orderedAccounts.map((a) => {
                      const cnt = accountCharCounts[a.id] ?? 0;
                      const full = cnt >= 3;
                      return (
                        <option key={a.id} value={a.id} disabled={full}>
                          {a.label} ({cnt}/3{full ? ' - Full' : ''})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="border border-eve-border bg-eve-bg/60 p-3 text-[11px] leading-relaxed text-eve-muted">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                  How to Link a Character
                </div>
                <ol className="list-inside list-decimal space-y-1">
                  <li>Sign in with your EVE Online account and select the pilot to authorize.</li>
                  <li>
                    Click <span className="font-semibold text-eve-text">Authorize</span> - the window closes automatically once linked.
                  </li>
                </ol>
                <div className="mt-1.5 text-[10px] text-eve-muted/90">
                  You can add up to 3 characters per created account.
                </div>
              </div>

              <div className="flex items-start gap-2.5 border border-eve-success/40 bg-eve-success/10 p-3 text-[11px] leading-relaxed text-eve-text">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-eve-success" />
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-success">
                    Direct Fenris Creations API Only
                  </div>
                  <div className="mt-0.5 text-[11px] text-eve-muted">
                    No login credentials or personal data are ever collected or sent to any outside party - all authentication and data requests go strictly to{' '}
                    <span className="font-semibold text-eve-text">Fenris Creations</span>{' '}
                    (<span className="font-mono text-[10px] text-eve-text">login.eveonline.com</span> /{' '}
                    <span className="font-mono text-[10px] text-eve-text">esi.evetech.net</span>) for official EVE Online API access.
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-center gap-2 pt-1">
                <EveLoginButton
                  loading={isAuthenticating}
                  onClick={() => void handleConfirmLoginPopup()}
                />
                <button
                  type="button"
                  disabled={isAuthenticating}
                  onClick={() => void handleClearSsoSession()}
                  className="text-[10px] text-eve-muted underline-offset-2 hover:text-eve-accent hover:underline disabled:opacity-50"
                >
                  {ssoCleared
                    ? 'In-app SSO session cleared'
                    : 'Switch EVE account (reset in-app SSO session)'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={confirmDeleteAccountId !== null}
        title="Delete Account Group"
        onCancel={() => setConfirmDeleteAccountId(null)}
        onConfirm={async () => {
          if (confirmDeleteAccountId !== null) {
            await deleteAccount(confirmDeleteAccountId);
          }
          setConfirmDeleteAccountId(null);
        }}
      />
    </div>
  );
}

function AccountGroupCard({
  account,
  accountDescription,
  characters,
  allAccounts,
  accountCharCounts,
  orgMap,
  activeCharacterId,
  syncingCharId,
  isDragging,
  isEditing,
  editingLabel,
  omegaExpiry,
  onChangeOmegaExpiry,
  onDragStart,
  onDragOver,
  onDragEnd,
  onStartRename,
  onChangeEditLabel,
  onCommitRename,
  onDeleteAccount,
  onOpenAddChar,
  onSelectCharacter,
  onSetMain,
  onUpdateMeta,
  onAssignAccount,
  onMoveToNewAccount,
  onReloadApi,
  onUpdateScopes,
  onRemoveCharacter
}: {
  account: EveAccountRecord;
  accountDescription?: string;
  characters: CharacterRecord[];
  allAccounts: EveAccountRecord[];
  accountCharCounts: Record<number, number>;
  orgMap: Record<number, OrgSummaryDto>;
  activeCharacterId: number | null;
  syncingCharId: number | null;
  isDragging: boolean;
  isEditing: boolean;
  editingLabel: string;
  omegaExpiry: string;
  onChangeOmegaExpiry: (val: string) => void;
  onDragStart: () => void;
  onDragOver: () => void;
  onDragEnd: () => void;
  onStartRename: () => void;
  onChangeEditLabel: (val: string) => void;
  onCommitRename: () => Promise<void>;
  onDeleteAccount: () => void;
  onOpenAddChar: () => void;
  onSelectCharacter: (id: number) => void;
  onSetMain: (id: number) => void;
  onUpdateMeta: (id: number, patch: { description?: string; accentColor?: string }) => void;
  onAssignAccount: (charId: number, accId: number | null) => void;
  onMoveToNewAccount: (charId: number, label: string) => void;
  onReloadApi: (charId: number) => void;
  onUpdateScopes: (accId: number | null) => void;
  onRemoveCharacter: (charId: number) => void;
}) {
  const isFull = characters.length >= 3;
  return (
    <div
      draggable={!isEditing}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver();
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDragEnd();
      }}
      onDragEnd={onDragEnd}
      className={`border-2 bg-eve-bg/60 transition-all ${
        isDragging ? 'border-eve-accent opacity-75' : 'border-eve-accent/45'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel px-3 py-2">
        <div className="flex items-center gap-2">
          <div
            className="cursor-grab text-eve-muted hover:text-eve-accent active:cursor-grabbing"
            title="Drag to reorder account"
          >
            <GripVertical className="h-4 w-4" />
          </div>
          {isEditing ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void onCommitRename();
              }}
            >
              <input
                type="text"
                autoFocus
                value={editingLabel}
                onChange={(e) => onChangeEditLabel(e.target.value)}
                onBlur={() => void onCommitRename()}
                className="border border-eve-accent bg-eve-bg px-2 py-0.5 text-xs text-eve-text focus:outline-none"
              />
            </form>
          ) : (
            <>
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                {account.label}
              </span>
              {accountDescription && (
                <span className="text-[10px] text-eve-muted">— {accountDescription}</span>
              )}
              <span className="num-mono text-[10px] text-eve-muted">
                ({characters.length} / 3)
              </span>
              <button
                type="button"
                onClick={onStartRename}
                title="Rename Account"
                className="p-0.5 text-eve-muted hover:text-eve-accent"
              >
                <Pencil className="h-3 w-3" />
              </button>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <label className="flex items-center gap-1.5 text-[10px] text-eve-muted">
            <span>{omegaExpiry ? 'Omega Expiry:' : 'Set Omega Expiry:'}</span>
            <input
              type="date"
              value={omegaExpiry}
              onChange={(e) => onChangeOmegaExpiry(e.target.value)}
              className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text [color-scheme:dark]"
            />
          </label>
          {!isFull && (
            <button
              type="button"
              onClick={onOpenAddChar}
              className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent hover:text-eve-accent"
            >
              <UserPlus className="h-3 w-3" />
              Add Character
            </button>
          )}
          <button
            type="button"
            onClick={onDeleteAccount}
            title="Delete Account Group"
            className="border border-eve-border p-1.5 text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {characters.length === 0 ? (
        <div className="px-3 py-3 text-xs text-eve-muted">
          No characters linked to this account yet. Click <strong className="text-eve-text">Add Character</strong> to authorize a slot.
        </div>
      ) : (
        <div className="divide-y divide-eve-border">
          {characters.map((char) => (
            <CharacterRow
              key={char.characterId}
              char={char}
              accounts={allAccounts}
              accountCharCounts={accountCharCounts}
              org={orgMap[char.characterId]}
              isActive={char.characterId === activeCharacterId}
              isSyncing={syncingCharId === char.characterId}
              onSelect={() => onSelectCharacter(char.characterId)}
              onSetMain={() => onSetMain(char.characterId)}
              onUpdateMeta={(patch) => onUpdateMeta(char.characterId, patch)}
              onAssignAccount={(accId) => onAssignAccount(char.characterId, accId)}
              onMoveToNewAccount={(label) => onMoveToNewAccount(char.characterId, label)}
              onReloadApi={() => onReloadApi(char.characterId)}
              onUpdateScopes={() => onUpdateScopes(char.accountId)}
              onRemove={() => onRemoveCharacter(char.characterId)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function CharacterRow({
  char,
  accounts,
  accountCharCounts,
  org,
  isActive,
  isSyncing,
  onSelect,
  onSetMain,
  onUpdateMeta,
  onAssignAccount,
  onMoveToNewAccount,
  onReloadApi,
  onUpdateScopes,
  onRemove
}: {
  char: CharacterRecord;
  accounts: EveAccountRecord[];
  accountCharCounts: Record<number, number>;
  org?: OrgSummaryDto;
  isActive: boolean;
  isSyncing: boolean;
  onSelect: () => void;
  onSetMain: () => void;
  onUpdateMeta: (patch: { description?: string; accentColor?: string }) => void;
  onAssignAccount: (accId: number | null) => void;
  onMoveToNewAccount: (label: string) => void;
  onReloadApi: () => void;
  onUpdateScopes: () => void;
  onRemove: () => void;
}) {
  const missingScopes = DEFAULT_ESI_SCOPES.filter((s) => !char.scopes.includes(s));
  const [menuOpen, setMenuOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [creatingAcc, setCreatingAcc] = useState(false);
  const [newAccName, setNewAccName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descInput, setDescInput] = useState(char.description);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) {
      setConfirmDelete(false);
      setMoveOpen(false);
      setCreatingAcc(false);
      setNewAccName('');
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div
      title={char.description || 'No description set'}
      className="relative flex flex-wrap items-center justify-between gap-2 px-3 py-3 hover:bg-eve-elevated/40"
    >
      <div className="flex items-center gap-2.5">
        <div
          className="relative shrink-0"
          style={
            char.accentColor
              ? { boxShadow: `0 0 0 2px ${char.accentColor}` }
              : undefined
          }
        >
          <EveIcon
            path={`characters/${char.characterId}/portrait?size=64`}
            size={34}
            alt={char.characterName}
          />
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-eve-text">
              {char.characterName}
            </span>
            {char.isMain && (
              <span className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-eve-accent">
                <Crown className="h-2.5 w-2.5" />
                Main
              </span>
            )}
            {isActive && !char.isMain && (
              <span className="inline-flex items-center gap-1 border border-eve-success/50 bg-eve-success/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-eve-success">
                Active
              </span>
            )}
          </div>
          {editingDesc ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onUpdateMeta({ description: descInput.trim() });
                setEditingDesc(false);
              }}
              className="mt-1 flex items-center gap-1"
            >
              <input
                type="text"
                autoFocus
                value={descInput}
                onChange={(e) => setDescInput(e.target.value)}
                placeholder="Incursion Pilot, PI Alt, Scout..."
                className="w-52 border border-eve-accent bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text focus:outline-none"
              />
              <button
                type="submit"
                className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] text-eve-accent"
              >
                Save
              </button>
            </form>
          ) : (
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-eve-muted">
              <span>{char.description ? char.description : `Pilot #${char.characterId}`}</span>
              {org?.corporationId && (
                <span className="inline-flex items-center gap-1 border border-eve-border/70 bg-eve-panel px-1.5 py-0.5 text-eve-text">
                  <EveIcon
                    path={`corporations/${org.corporationId}/logo?size=32`}
                    size={14}
                    alt={org.corporationName ?? 'Corp'}
                  />
                  <span>
                    {org.corporationTicker ? `[${org.corporationTicker}] ` : ''}
                    {org.corporationName ?? `Corp #${org.corporationId}`}
                  </span>
                </span>
              )}
              {org?.allianceId && (
                <span className="inline-flex items-center gap-1 border border-eve-border/70 bg-eve-panel px-1.5 py-0.5 text-eve-accent">
                  <EveIcon
                    path={`alliances/${org.allianceId}/logo?size=32`}
                    size={14}
                    alt={org.allianceName ?? 'Alliance'}
                  />
                  <span>
                    {org.allianceTicker ? `[${org.allianceTicker}] ` : ''}
                    {org.allianceName ?? `Alliance #${org.allianceId}`}
                  </span>
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {missingScopes.length > 0 && (
          <button
            type="button"
            onClick={onUpdateScopes}
            title={`Missing scopes: ${missingScopes.join(', ')}`}
            className="inline-flex items-center gap-1 border border-amber-500/60 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Update Scopes ({missingScopes.length})
          </button>
        )}
        {/* Consolidated Options Menu */}
        <div ref={menuRef} className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-panel px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent"
            title="Character Options"
          >
            {isSyncing ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-eve-accent" />
            ) : (
              <MoreHorizontal className="h-3.5 w-3.5" />
            )}
            Options
          </button>

          {menuOpen && (
            <div className="photon-panel absolute right-0 top-full z-30 mt-1 w-64 py-1 shadow-2xl">
              <button
                type="button"
                onClick={() => setMoveOpen((v) => !v)}
                className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
              >
                <span className="inline-flex items-center gap-2">
                  <ArrowRightLeft className="h-3.5 w-3.5 text-eve-accent" />
                  Move to Account...
                </span>
                <ChevronRight
                  className={`h-3.5 w-3.5 text-eve-muted transition-transform ${
                    moveOpen ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {moveOpen && (
                <div className="border-y border-eve-border/60 bg-eve-bg/80 py-1">
                  {accounts
                    .filter((a) => a.id !== char.accountId && (accountCharCounts[a.id] ?? 0) < 3)
                    .map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => {
                          onAssignAccount(a.id);
                          setMenuOpen(false);
                        }}
                        className="flex w-full items-center justify-between px-5 py-1 text-left text-[11px] text-eve-text hover:bg-eve-accent-muted"
                      >
                        <span className="truncate">{a.label}</span>
                        <span className="num-mono text-[10px] text-eve-muted">
                          {accountCharCounts[a.id] ?? 0}/3
                        </span>
                      </button>
                    ))}
                  {char.accountId !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        onAssignAccount(null);
                        setMenuOpen(false);
                      }}
                      className="flex w-full items-center px-5 py-1 text-left text-[11px] text-eve-muted hover:bg-eve-accent-muted hover:text-eve-text"
                    >
                      Unassigned
                    </button>
                  )}
                  {!creatingAcc ? (
                    <button
                      type="button"
                      onClick={() => setCreatingAcc(true)}
                      className="flex w-full items-center gap-1.5 px-5 py-1 text-left text-[11px] font-semibold text-eve-accent hover:bg-eve-accent-muted"
                    >
                      <Plus className="h-3 w-3" />
                      New Account
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        onMoveToNewAccount(newAccName);
                        setMenuOpen(false);
                      }}
                      className="flex items-center gap-1 px-4 py-1"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={newAccName}
                        onChange={(e) => setNewAccName(e.target.value)}
                        placeholder="Account name..."
                        className="min-w-0 flex-1 border border-eve-accent bg-eve-panel px-1.5 py-0.5 text-[11px] text-eve-text outline-none"
                      />
                      <button
                        type="submit"
                        className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-semibold text-eve-accent"
                      >
                        Move
                      </button>
                    </form>
                  )}
                </div>
              )}
              {!isActive && (
                <button
                  type="button"
                  onClick={() => {
                    onSelect();
                    setMenuOpen(false);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
                >
                  <Star className="h-3.5 w-3.5 text-eve-accent" />
                  Set Active Pilot
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onSetMain();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
              >
                <Crown className="h-3.5 w-3.5 text-eve-accent" />
                Set Main
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingDesc(true);
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
              >
                <Pencil className="h-3.5 w-3.5 text-eve-muted" />
                Add / Edit Description
              </button>
              <button
                type="button"
                onClick={() => {
                  onReloadApi();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
              >
                <RefreshCw className="h-3.5 w-3.5 text-eve-accent" />
                Reload API
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateScopes();
                  setMenuOpen(false);
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                Update Scopes (Re-auth)
              </button>
              <div className="border-y border-eve-border/60 px-3 py-1.5">
                <div className="mb-1 flex items-center gap-1 text-[10px] uppercase text-eve-muted">
                  <Palette className="h-3 w-3" />
                  Set Color
                </div>
                <div className="flex items-center gap-1.5">
                  {CHAR_COLORS.map((col) => (
                    <button
                      key={col || 'none'}
                      type="button"
                      onClick={() => {
                        onUpdateMeta({ accentColor: col });
                        setMenuOpen(false);
                      }}
                      className="h-4 w-4 border border-white/30"
                      style={{ backgroundColor: col || 'transparent' }}
                      title={col || 'None'}
                    />
                  ))}
                </div>
              </div>
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-danger hover:bg-eve-danger/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete Character
                </button>
              ) : (
                <div className="flex items-center justify-between gap-1.5 bg-eve-danger/10 px-3 py-1.5">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-border-strong"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onRemove();
                      setMenuOpen(false);
                      setConfirmDelete(false);
                    }}
                    className="flex-1 border border-eve-danger bg-eve-danger px-2 py-1 text-[11px] font-semibold text-white"
                  >
                    Confirm Delete
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
