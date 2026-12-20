import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  CheckCheck,
  Mail,
  MailOpen,
  PenSquare,
  RefreshCw,
  Reply,
  Search,
  Send,
  Trash2,
  Volume2,
  X
} from 'lucide-react';
import { useAccounts } from '@/core/contexts/AccountContext';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { ModalShell } from '@/core/components/ModalShell';
import { EveIcon } from '@/core/components/EveIcon';
import { useLoadingDiagnostics } from '@/core/hooks/useLoadingDiagnostics';
import {
  COMM_CATEGORY_LIST,
  MAIL_SOUND_OPTIONS,
  commKey,
  getCommCategoryForNotif,
  loadLocalDeletedCommKeys,
  loadLocalReadCommKeys,
  loadLocalReadMailKeys,
  loadLocalTrashMailKeys,
  loadMailNotificationSettings,
  mailItemKey,
  playMailNotificationSound,
  saveLocalDeletedCommKeys,
  saveLocalReadCommKeys,
  saveLocalReadMailKeys,
  saveLocalTrashMailKeys,
  saveMailNotificationSettings,
  type CommCategoryKey,
  type MailNotificationSettings,
  type MailSoundId
} from './mailNotificationSettings';
import type { ModuleProps } from '@shared/types/module';
import type {
  CommunicationDto,
  MailDetailDto,
  MailHeaderDto,
  MailSummaryDto
} from '@shared/types/modules-data';

function getSenderMeta(h: MailHeaderDto): { label: string; cls: string } {
  if (h.fromType === 'corporation') {
    return h.fromId < 2_000_000
      ? { label: 'NPC / In-Game', cls: 'border-slate-500/50 bg-slate-500/15 text-slate-300' }
      : { label: 'Corp', cls: 'border-amber-500/50 bg-amber-500/15 text-amber-300' };
  }
  if (h.fromType === 'alliance') {
    return { label: 'Alliance', cls: 'border-purple-500/50 bg-purple-500/15 text-purple-300' };
  }
  if (h.fromType === 'mailing_list') {
    return { label: 'Mailing List', cls: 'border-sky-500/50 bg-sky-500/15 text-sky-300' };
  }
  if (h.fromType === 'character') {
    return h.fromId < 4_000_000
      ? { label: 'In-Game / Agent', cls: 'border-slate-500/50 bg-slate-500/15 text-slate-300' }
      : { label: 'Player', cls: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' };
  }
  return { label: 'In-Game', cls: 'border-eve-border bg-eve-bg text-eve-muted' };
}

function getScopeTag(h: MailHeaderDto): string | null {
  const types = new Set(h.recipients.map((r) => r.recipientType));
  if (types.has('alliance')) return 'Alliance Mail';
  if (types.has('corporation')) return 'Corp Mail';
  if (types.has('mailing_list')) return 'Mailing List';
  return null;
}

type MailSection = 'mail' | 'comm';
type MailDirection = 'received' | 'sent';
type MailCategory = 'all' | 'npc' | 'player' | 'corp' | 'alliance' | 'mailingList' | 'trash' | 'unread';
type CommFilter = 'all' | CommCategoryKey | 'unread';

function getMailCategory(h: MailHeaderDto): Exclude<MailCategory, 'all' | 'trash' | 'unread'> {
  const recipientTypes = new Set(h.recipients.map((r) => r.recipientType));
  if (h.fromType === 'alliance' || recipientTypes.has('alliance')) return 'alliance';
  if (
    (h.fromType === 'corporation' && h.fromId >= 2_000_000) ||
    recipientTypes.has('corporation')
  ) {
    return 'corp';
  }
  if (h.fromType === 'mailing_list' || recipientTypes.has('mailing_list')) {
    return 'mailingList';
  }
  if (
    h.fromType === 'unknown' ||
    (h.fromType === 'corporation' && h.fromId < 2_000_000) ||
    (h.fromType === 'character' && h.fromId < 4_000_000)
  ) {
    return 'npc';
  }
  return 'player';
}

function stripEveHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function MailModule({ activeCharacterId }: ModuleProps) {
  const { characters, accounts } = useAccounts();
  const [charScope, setCharScope] = useState<number | null>(null);
  const [allCharsConfirmed, setAllCharsConfirmed] = useState(false);
  const [allCharsPromptOpen, setAllCharsPromptOpen] = useState(true);
  const [showSingleCharPicker, setShowSingleCharPicker] = useState(false);
  const [mailbox, setMailbox] = useState<MailSummaryDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState('Loading Data...');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [sectionTab, setSectionTab] = useState<MailSection>('mail');
  const [directionTab, setDirectionTab] = useState<MailDirection>('received');
  const [categoryTab, setCategoryTab] = useState<MailCategory>('all');
  const [commTab, setCommTab] = useState<CommFilter>('all');

  const charAccountLabelMap = useMemo(() => {
    const accById = new Map(accounts.map((a) => [a.id, a.label]));
    const map = new Map<number, string>();
    for (const c of characters) {
      if (c.accountId !== null) {
        const label = accById.get(c.accountId);
        if (label) map.set(c.characterId, label);
      }
    }
    return map;
  }, [characters, accounts]);

  const [selectedHeader, setSelectedHeader] = useState<MailHeaderDto | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<MailDetailDto | null>(null);
  const [selectedComm, setSelectedComm] = useState<CommunicationDto | null>(null);
  const [readingLoading, setReadingLoading] = useState(false);
  const [confirmMarkAllOpen, setConfirmMarkAllOpen] = useState(false);
  const [confirmMarkAllCommOpen, setConfirmMarkAllCommOpen] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const [markingSelectedRead, setMarkingSelectedRead] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [selectedCommKeys, setSelectedCommKeys] = useState<Set<string>>(() => new Set());
  const [localReadComms, setLocalReadComms] = useState<Set<string>>(() => loadLocalReadCommKeys());
  const [localReadMails, setLocalReadMails] = useState<Set<string>>(() => loadLocalReadMailKeys());
  const [localDeletedComms, setLocalDeletedComms] = useState<Set<string>>(() =>
    loadLocalDeletedCommKeys()
  );
  const [localTrashMails, setLocalTrashMails] = useState<Set<string>>(() => loadLocalTrashMailKeys());
  const [confirmBulkDeleteOpen, setConfirmBulkDeleteOpen] = useState(false);
  const [confirmBulkDeleteCommOpen, setConfirmBulkDeleteCommOpen] = useState(false);
  const [confirmEmptyTrashOpen, setConfirmEmptyTrashOpen] = useState(false);
  const [pendingDeleteMail, setPendingDeleteMail] = useState<MailHeaderDto | null>(null);
  const [pendingDeleteComm, setPendingDeleteComm] = useState<CommunicationDto | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const mailLoadDiag = useLoadingDiagnostics(
    loading || bulkDeleting,
    `${loadProgress}:${loadLabel}`,
    loadLabel
  );
  const [notifModalOpen, setNotifModalOpen] = useState(false);
  const [notifSettings, setNotifSettings] = useState<MailNotificationSettings>(() =>
    loadMailNotificationSettings()
  );

  // Compose modal state
  const [composeOpen, setComposeOpen] = useState(false);
  const [sendFromCharId, setSendFromCharId] = useState<number>(
    activeCharacterId ?? characters[0]?.characterId ?? 0
  );
  const [recipientType, setRecipientType] = useState<
    'character' | 'corporation' | 'alliance' | 'mailing_list'
  >('character');
  const [recipientQuery, setRecipientQuery] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [sending, setSending] = useState(false);
  const [sendMsg, setSendMsg] = useState<string | null>(null);

  useEffect(() => {
    if (activeCharacterId && !sendFromCharId) {
      setSendFromCharId(activeCharacterId);
    }
  }, [activeCharacterId, sendFromCharId]);

  const notifyMailUpdated = () => {
    window.dispatchEvent(new CustomEvent('nel:mail-updated'));
  };

  useEffect(() => {
    return window.eveLens.mail.onProgress((p) => {
      setLoadProgress(p.pct);
      setLoadLabel(p.label);
    });
  }, []);

  const syncMailbox = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setLoadProgress(5);
      setLoadLabel('Loading cached mail...');
      setError(null);
      try {
        const res = await window.eveLens.mail.getMailbox(charScope, forceRefresh);
        setMailbox(res);
        setLoadProgress(100);
        notifyMailUpdated();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load EVE Mail');
      } finally {
        setLoading(false);
      }
    },
    [charScope]
  );

  useEffect(() => {
    if (charScope === null && !allCharsConfirmed) {
      setAllCharsPromptOpen(true);
      return;
    }
    void syncMailbox(false);
  }, [syncMailbox, charScope, allCharsConfirmed]);

  const openMailSeqRef = useRef(0);

  const handleOpenMail = async (hdr: MailHeaderDto) => {
    const seq = ++openMailSeqRef.current;
    setSelectedComm(null);
    setSelectedHeader(hdr);
    setReadingLoading(true);
    try {
      const detail = await window.eveLens.mail.readMail(hdr.characterId, hdr.mailId);
      if (seq !== openMailSeqRef.current) return;
      setSelectedDetail(detail);
      const alreadyRead = hdr.isRead || localReadMails.has(mailItemKey(hdr));
      if (!alreadyRead) {
        const nextLocal = new Set(localReadMails);
        nextLocal.add(mailItemKey(hdr));
        setLocalReadMails(nextLocal);
        saveLocalReadMailKeys(nextLocal);
        setMailbox((prev) =>
          prev
            ? {
                ...prev,
                unreadCount: Math.max(0, prev.unreadCount - 1),
                headers: prev.headers.map((h) =>
                  h.mailId === hdr.mailId && h.characterId === hdr.characterId
                    ? { ...h, isRead: true }
                    : h
                )
              }
            : prev
        );
        notifyMailUpdated();
      }
    } catch (err) {
      if (seq === openMailSeqRef.current) {
        setError(err instanceof Error ? err.message : 'Failed to open mail');
      }
    } finally {
      if (seq === openMailSeqRef.current) {
        setReadingLoading(false);
      }
    }
  };

  const handleToggleRead = async (hdr: MailHeaderDto) => {
    const currentlyRead = hdr.isRead || localReadMails.has(mailItemKey(hdr));
    const nextRead = !currentlyRead;
    try {
      await window.eveLens.mail.setReadStatus(hdr.characterId, hdr.mailId, nextRead);
      const key = mailItemKey(hdr);
      setLocalReadMails((prev) => {
        const next = new Set(prev);
        if (nextRead) next.add(key);
        else next.delete(key);
        saveLocalReadMailKeys(next);
        return next;
      });
      setMailbox((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: Math.max(0, prev.unreadCount + (nextRead ? -1 : 1)),
              headers: prev.headers.map((h) =>
                h.mailId === hdr.mailId && h.characterId === hdr.characterId
                  ? { ...h, isRead: nextRead }
                  : h
              )
            }
          : prev
      );
      if (selectedHeader?.mailId === hdr.mailId && selectedHeader?.characterId === hdr.characterId) {
        setSelectedHeader({ ...hdr, isRead: nextRead });
      }
      notifyMailUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update read status');
    }
  };

  const mailKey = (h: MailHeaderDto) => mailItemKey(h);
  const isMailRead = useCallback(
    (h: MailHeaderDto) => h.isRead || localReadMails.has(mailItemKey(h)),
    [localReadMails]
  );
  const isCommRead = useCallback(
    (n: CommunicationDto) => n.isRead || localReadComms.has(commKey(n)),
    [localReadComms]
  );

  const toggleSelectMail = (h: MailHeaderDto) => {
    const k = mailKey(h);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleSelectComm = (n: CommunicationDto) => {
    const k = commKey(n);
    setSelectedCommKeys((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const handleMarkSelectedMailRead = async () => {
    const targets = (mailbox?.headers ?? []).filter(
      (h) => selectedKeys.has(mailKey(h)) && !isMailRead(h)
    );
    if (targets.length === 0) {
      setSelectedKeys(new Set());
      return;
    }
    setMarkingSelectedRead(true);
    try {
      const nextLocal = new Set(localReadMails);
      for (const h of targets) {
        nextLocal.add(mailKey(h));
        await window.eveLens.mail.setReadStatus(h.characterId, h.mailId, true).catch(() => {});
      }
      setLocalReadMails(nextLocal);
      saveLocalReadMailKeys(nextLocal);
      const targetSet = new Set(targets.map(mailKey));
      setMailbox((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: Math.max(0, prev.unreadCount - targets.length),
              headers: prev.headers.map((h) =>
                targetSet.has(mailKey(h)) ? { ...h, isRead: true } : h
              )
            }
          : prev
      );
      setSelectedKeys(new Set());
      notifyMailUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark selected mail as read');
    } finally {
      setMarkingSelectedRead(false);
    }
  };

  const handleMarkSelectedCommRead = () => {
    if (selectedCommKeys.size === 0) return;
    const next = new Set(localReadComms);
    for (const k of selectedCommKeys) next.add(k);
    setLocalReadComms(next);
    saveLocalReadCommKeys(next);
    setSelectedCommKeys(new Set());
    notifyMailUpdated();
  };

  const handleMarkAllCommRead = () => {
    setConfirmMarkAllCommOpen(false);
    const next = new Set(localReadComms);
    for (const n of mailbox?.notifications ?? []) {
      next.add(commKey(n));
    }
    setLocalReadComms(next);
    saveLocalReadCommKeys(next);
    setSelectedCommKeys(new Set());
    notifyMailUpdated();
  };

  const handleDeleteSelectedComms = () => {
    setConfirmBulkDeleteCommOpen(false);
    if (selectedCommKeys.size === 0) return;
    const next = new Set(localDeletedComms);
    for (const k of selectedCommKeys) next.add(k);
    setLocalDeletedComms(next);
    saveLocalDeletedCommKeys(next);
    if (selectedComm && selectedCommKeys.has(commKey(selectedComm))) {
      setSelectedComm(null);
    }
    setSelectedCommKeys(new Set());
    notifyMailUpdated();
  };

  const handleDeleteSingleComm = (n: CommunicationDto) => {
    const k = commKey(n);
    const next = new Set(localDeletedComms);
    next.add(k);
    setLocalDeletedComms(next);
    saveLocalDeletedCommKeys(next);
    if (selectedComm && commKey(selectedComm) === k) {
      setSelectedComm(null);
    }
    setSelectedCommKeys((prev) => {
      if (!prev.has(k)) return prev;
      const copy = new Set(prev);
      copy.delete(k);
      return copy;
    });
    notifyMailUpdated();
  };

  const updateNotifSettings = (updater: (prev: MailNotificationSettings) => MailNotificationSettings) => {
    setNotifSettings((prev) => {
      const next = updater(prev);
      saveMailNotificationSettings(next);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    setConfirmBulkDeleteOpen(false);
    if (categoryTab !== 'trash') {
      // Move selected mails to Trash first
      const next = new Set(localTrashMails);
      for (const k of selectedKeys) next.add(k);
      setLocalTrashMails(next);
      saveLocalTrashMailKeys(next);
      setSelectedKeys(new Set());
      notifyMailUpdated();
      return;
    }

    const items = (mailbox?.headers ?? [])
      .filter((h) => selectedKeys.has(mailKey(h)))
      .map((h) => ({ characterId: h.characterId, mailId: h.mailId }));
    if (items.length === 0) return;

    setBulkDeleting(true);
    try {
      await window.eveLens.mail.deleteMails(items);
      const deletedSet = new Set(items.map((it) => `${it.characterId}:${it.mailId}`));
      const nextTrash = new Set(localTrashMails);
      for (const k of deletedSet) nextTrash.delete(k);
      setLocalTrashMails(nextTrash);
      saveLocalTrashMailKeys(nextTrash);
      setMailbox((prev) =>
        prev
          ? {
              ...prev,
              headers: prev.headers.filter((h) => !deletedSet.has(mailKey(h)))
            }
          : prev
      );
      if (selectedHeader && deletedSet.has(mailKey(selectedHeader))) {
        setSelectedHeader(null);
        setSelectedDetail(null);
      }
      setSelectedKeys(new Set());
      notifyMailUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete selected mail');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleEmptyTrash = async () => {
    setConfirmEmptyTrashOpen(false);
    const items = (mailbox?.headers ?? [])
      .filter((h) => localTrashMails.has(mailKey(h)))
      .map((h) => ({ characterId: h.characterId, mailId: h.mailId }));
    if (items.length === 0) return;

    setBulkDeleting(true);
    try {
      await window.eveLens.mail.deleteMails(items);
      const deletedSet = new Set(items.map((it) => `${it.characterId}:${it.mailId}`));
      const nextTrash = new Set(localTrashMails);
      for (const k of deletedSet) nextTrash.delete(k);
      setLocalTrashMails(nextTrash);
      saveLocalTrashMailKeys(nextTrash);
      setMailbox((prev) =>
        prev
          ? {
              ...prev,
              headers: prev.headers.filter((h) => !deletedSet.has(mailKey(h)))
            }
          : prev
      );
      if (selectedHeader && deletedSet.has(mailKey(selectedHeader))) {
        setSelectedHeader(null);
        setSelectedDetail(null);
      }
      setSelectedKeys(new Set());
      notifyMailUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to empty trash');
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleMarkAllRead = async () => {
    setConfirmMarkAllOpen(false);
    setMarkingAllRead(true);
    try {
      const nextLocal = new Set(localReadMails);
      for (const h of mailbox?.headers ?? []) {
        nextLocal.add(mailKey(h));
      }
      setLocalReadMails(nextLocal);
      saveLocalReadMailKeys(nextLocal);
      await window.eveLens.mail.markAllRead(charScope).catch(() => {});
      setMailbox((prev) =>
        prev
          ? {
              ...prev,
              unreadCount: 0,
              headers: prev.headers.map((h) => ({ ...h, isRead: true }))
            }
          : prev
      );
      if (selectedHeader) {
        setSelectedHeader({ ...selectedHeader, isRead: true });
      }
      notifyMailUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to mark all mail as read');
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleDelete = async (hdr: MailHeaderDto) => {
    await window.eveLens.mail.deleteMail(hdr.characterId, hdr.mailId);
    setMailbox((prev) =>
      prev
        ? {
            ...prev,
            headers: prev.headers.filter(
              (h) => !(h.mailId === hdr.mailId && h.characterId === hdr.characterId)
            )
          }
        : prev
    );
    if (selectedHeader?.mailId === hdr.mailId) {
      setSelectedHeader(null);
      setSelectedDetail(null);
    }
    notifyMailUpdated();
  };

  const handleReply = (detail: MailDetailDto) => {
    setSendFromCharId(detail.characterId);
    setRecipientType(detail.fromType === 'corporation' || detail.fromType === 'alliance' ? detail.fromType : 'character');
    setRecipientQuery(detail.fromName);
    setSubject(detail.subject.startsWith('Re:') ? detail.subject : `Re: ${detail.subject}`);
    setBody(`\n\n--- Original Message from ${detail.fromName} ---\n${stripEveHtml(detail.body)}`);
    setSendMsg(null);
    setComposeOpen(true);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendFromCharId) {
      setSendMsg('Select a sending character.');
      return;
    }
    setSending(true);
    setSendMsg(null);
    try {
      await window.eveLens.mail.sendMail(sendFromCharId, {
        recipientQuery,
        recipientType,
        subject,
        body
      });
      setComposeOpen(false);
      setRecipientQuery('');
      setSubject('');
      setBody('');
      void syncMailbox();
    } catch (err) {
      setSendMsg(err instanceof Error ? err.message : 'Failed to send mail');
    } finally {
      setSending(false);
    }
  };

  const directionCounts = useMemo(() => {
    const all = mailbox?.headers ?? [];
    let received = 0;
    let sent = 0;
    for (const h of all) {
      if (h.fromId === h.characterId) sent += 1;
      else received += 1;
    }
    return { received, sent };
  }, [mailbox]);

  const directionHeaders = useMemo(() => {
    const all = mailbox?.headers ?? [];
    return all.filter((h) =>
      directionTab === 'sent' ? h.fromId === h.characterId : h.fromId !== h.characterId
    );
  }, [mailbox, directionTab]);

  const trashedHeaders = useMemo(
    () => (mailbox?.headers ?? []).filter((h) => localTrashMails.has(mailKey(h))),
    [mailbox, localTrashMails]
  );

  const categoryCounts = useMemo(() => {
    const active = directionHeaders.filter((h) => !localTrashMails.has(mailKey(h)));
    const counts: Record<MailCategory, number> = {
      all: active.length,
      npc: 0,
      player: 0,
      corp: 0,
      alliance: 0,
      mailingList: 0,
      trash: trashedHeaders.length,
      unread: 0
    };
    for (const h of active) {
      counts[getMailCategory(h)] += 1;
      if (!isMailRead(h)) counts.unread += 1;
    }
    return counts;
  }, [directionHeaders, trashedHeaders.length, localTrashMails, isMailRead]);

  const mailUnreadCount = useMemo(
    () =>
      (mailbox?.headers ?? []).filter(
        (h) => h.fromId !== h.characterId && !localTrashMails.has(mailKey(h)) && !isMailRead(h)
      ).length,
    [mailbox, localTrashMails, isMailRead]
  );

  const filteredHeaders = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      categoryTab === 'trash'
        ? trashedHeaders
        : directionHeaders.filter((h) => !localTrashMails.has(mailKey(h)));
    return base.filter((h) => {
      if (categoryTab === 'unread') {
        if (isMailRead(h)) return false;
      } else if (
        categoryTab !== 'all' &&
        categoryTab !== 'trash' &&
        getMailCategory(h) !== categoryTab
      ) {
        return false;
      }
      if (q) {
        return (
          h.subject.toLowerCase().includes(q) ||
          h.fromName.toLowerCase().includes(q) ||
          h.characterName.toLowerCase().includes(q) ||
          h.recipients.some((r) => (r.name ?? '').toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [directionHeaders, trashedHeaders, categoryTab, search, localTrashMails, isMailRead]);

  const visibleNotifications = useMemo(
    () => (mailbox?.notifications ?? []).filter((n) => !localDeletedComms.has(commKey(n))),
    [mailbox, localDeletedComms]
  );

  const commCategoryCounts = useMemo(() => {
    const list = visibleNotifications;
    const counts: Record<CommFilter, number> = {
      all: list.length,
      agents: 0,
      bills: 0,
      bounties: 0,
      clones: 0,
      contacts: 0,
      contracts: 0,
      corporate: 0,
      expertSystems: 0,
      factionWarfare: 0,
      insurance: 0,
      insurgencies: 0,
      killReports: 0,
      miscellaneous: 0,
      moonMining: 0,
      old: 0,
      seasonalChallenges: 0,
      sovereignty: 0,
      structures: 0,
      war: 0,
      unread: 0
    };
    for (const n of list) {
      counts[getCommCategoryForNotif(n)] += 1;
      if (!isCommRead(n)) counts.unread += 1;
    }
    return counts;
  }, [visibleNotifications, isCommRead]);

  const commUnreadCount = commCategoryCounts.unread;

  const filteredNotifications = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = visibleNotifications;
    return list.filter((n) => {
      if (commTab === 'unread') {
        if (isCommRead(n)) return false;
      } else if (commTab !== 'all' && getCommCategoryForNotif(n) !== commTab) {
        return false;
      }
      if (q) {
        return (
          n.title.toLowerCase().includes(q) ||
          n.senderName.toLowerCase().includes(q) ||
          n.characterName.toLowerCase().includes(q) ||
          n.body.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [mailbox, commTab, search, isCommRead]);

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      {/* Header */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Mail className="h-4 w-4 text-eve-accent" />
            EVE Mail
            {mailUnreadCount > 0 && (
              <span className="num-mono rounded-full bg-rose-500 px-2 py-0.5 text-[10px] font-bold text-white">
                {mailUnreadCount} unread
              </span>
            )}
          </div>

          <span className="text-eve-muted">-</span>

          {/* Eve Mail: [Received (N)] [Sent (N)] */}
          <div className="flex items-center gap-1">
            {(
              [
                { id: 'received', label: `Received (${directionCounts.received})` },
                { id: 'sent', label: `Sent (${directionCounts.sent})` }
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSectionTab('mail');
                  setDirectionTab(t.id);
                  setSelectedComm(null);
                }}
                className={`border px-2.5 py-1 text-xs font-semibold ${
                  sectionTab === 'mail' && directionTab === t.id
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <span className="text-eve-muted">-</span>

          {/* Communication: [Received (N)] [Unread (N)] */}
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Mail className="h-4 w-4 text-eve-accent" />
              Communication
            </div>
            <button
              type="button"
              onClick={() => {
                setSectionTab('comm');
                setCommTab('all');
                setSelectedHeader(null);
                setSelectedDetail(null);
              }}
              className={`border px-2.5 py-1 text-xs font-semibold ${
                sectionTab === 'comm' && commTab === 'all'
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              Received ({visibleNotifications.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSectionTab('comm');
                setCommTab('unread');
                setCharScope(null);
                setSelectedHeader(null);
                setSelectedDetail(null);
              }}
              className={`border px-2.5 py-1 text-xs font-semibold ${
                sectionTab === 'comm' && commTab === 'unread'
                  ? 'border-sky-500/70 bg-sky-500/20 text-sky-300'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              Unread ({commUnreadCount})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={charScope === null ? 'all' : String(charScope)}
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'all') {
                setCharScope(null);
                if (!allCharsConfirmed) {
                  setShowSingleCharPicker(false);
                  setAllCharsPromptOpen(true);
                }
              } else {
                setCharScope(Number(v));
                setAllCharsPromptOpen(false);
              }
            }}
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
          >
            <option value="all">All Registered Characters</option>
            {characters.map((c) => (
              <option key={c.characterId} value={c.characterId}>
                {c.characterName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setSendFromCharId(activeCharacterId ?? characters[0]?.characterId ?? 0);
              setSendMsg(null);
              setComposeOpen(true);
            }}
            className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <PenSquare className="h-3 w-3" />
            Compose
          </button>

          <button
            type="button"
            onClick={() => setNotifModalOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text hover:border-eve-accent hover:text-eve-accent"
            title="Mail & Communication Notification Settings"
          >
            <Bell className="h-3 w-3 text-eve-accent" />
            Mail Settings
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void syncMailbox(true)}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Sync Mail
          </button>
        </div>
      </div>

      {error && (
        <div className="border border-eve-danger/60 bg-eve-danger/10 px-3 py-2 text-xs text-eve-danger">
          {error}
        </div>
      )}

      {/* Split Mail List + Reader (or Loading Data Progress Bar) */}
      {loading || bulkDeleting ? (
        <div className="photon-panel flex flex-1 flex-col items-center justify-center gap-3 p-10">
          <div className="text-xs font-semibold uppercase tracking-widest text-eve-accent">
            {loadLabel || 'Loading Data...'}
          </div>
          <div className="h-2 w-72 overflow-hidden border border-eve-border bg-eve-bg">
            <div
              className={`h-full transition-all duration-200 ${
                mailLoadDiag.tone === 'warning' ? 'bg-eve-warning' : 'bg-eve-accent'
              }`}
              style={{ width: `${loadProgress}%` }}
            />
          </div>
          <div className="num-mono text-[11px] text-eve-muted">{loadProgress}%</div>
          <div className="flex flex-wrap items-center justify-center gap-2 text-[11px]">
            <span
              className={`border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${
                mailLoadDiag.tone === 'warning'
                  ? 'border-eve-warning/60 bg-eve-warning/10 text-eve-warning'
                  : 'border-eve-accent/40 bg-eve-accent-muted text-eve-accent'
              }`}
            >
              {mailLoadDiag.badge}
            </span>
            <span className="num-mono text-eve-muted">Elapsed: {mailLoadDiag.elapsedLabel}</span>
            {mailLoadDiag.queueSummary && (
              <span className="num-mono text-eve-muted">{mailLoadDiag.queueSummary}</span>
            )}
          </div>
          {mailLoadDiag.phase !== 'processing' && mailLoadDiag.phase !== 'idle' && (
            <div className="max-w-md text-center text-xs text-eve-warning">{mailLoadDiag.detail}</div>
          )}
          {mailLoadDiag.lastError && (
            <div className="max-w-md truncate text-center text-[11px] text-eve-danger" title={mailLoadDiag.lastError}>
              Last error: {mailLoadDiag.lastError}
            </div>
          )}
        </div>
      ) : (
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-5">
          {sectionTab === 'mail' ? (
            <>
              {/* 2. Sub-tabs: All / NPC / Player / Corp / Alliance / Mailing List / Trash / Unread */}
              <div className="flex flex-wrap items-center gap-1 border-b border-eve-border bg-eve-bg/60 px-3 py-1.5">
                {(
                  [
                    { id: 'all', label: `All (${categoryCounts.all})` },
                    { id: 'npc', label: `NPC (${categoryCounts.npc})` },
                    { id: 'player', label: `Player (${categoryCounts.player})` },
                    { id: 'corp', label: `Corp (${categoryCounts.corp})` },
                    { id: 'alliance', label: `Alliance (${categoryCounts.alliance})` },
                    { id: 'mailingList', label: `Mailing List (${categoryCounts.mailingList})` },
                    { id: 'trash', label: `Trash (${categoryCounts.trash})` },
                    { id: 'unread', label: `Unread (${categoryCounts.unread})` }
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setCategoryTab(sub.id);
                      if (sub.id === 'unread') {
                        setDirectionTab('received');
                        setCharScope(null);
                      }
                    }}
                    className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      categoryTab === sub.id
                        ? sub.id === 'unread'
                          ? 'border-rose-500/70 bg-rose-500/20 text-rose-300'
                          : 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                        : 'border-eve-border bg-eve-panel text-eve-muted hover:text-eve-text'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-3 py-2">
                <label
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-semibold uppercase text-eve-muted hover:text-eve-text"
                  title="Select or deselect all visible mail"
                >
                  <input
                    type="checkbox"
                    checked={
                      filteredHeaders.length > 0 &&
                      filteredHeaders.every((h) => selectedKeys.has(mailKey(h)))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedKeys(new Set(filteredHeaders.map(mailKey)));
                      } else {
                        setSelectedKeys(new Set());
                      }
                    }}
                  />
                  <span>All</span>
                </label>
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-eve-muted" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search subject, sender, or pilot..."
                    className="w-full border border-eve-border bg-eve-bg py-1 pl-6 pr-2 text-xs outline-none focus:border-eve-accent"
                  />
                </div>
                {selectedKeys.size > 0 && (
                  <>
                    <button
                      type="button"
                      disabled={markingSelectedRead}
                      onClick={() => void handleMarkSelectedMailRead()}
                      className="inline-flex items-center gap-1 border border-eve-success/60 bg-eve-success/15 px-2 py-1 text-[10px] font-semibold uppercase text-eve-success hover:bg-eve-success/25 disabled:opacity-50"
                      title="Mark selected EVE Mail as read"
                    >
                      <CheckCheck className="h-3 w-3" />
                      {markingSelectedRead ? 'Marking...' : 'Mark Selected Read'}
                    </button>
                    <button
                      type="button"
                      disabled={bulkDeleting}
                      onClick={() => setConfirmBulkDeleteOpen(true)}
                      className="inline-flex items-center gap-1 border border-eve-danger/70 bg-eve-danger/15 px-2 py-1 text-[10px] font-semibold uppercase text-eve-danger hover:bg-eve-danger/25 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      {bulkDeleting
                        ? 'Deleting...'
                        : categoryTab === 'trash'
                          ? `Delete (${selectedKeys.size})`
                          : `Trash (${selectedKeys.size})`}
                    </button>
                  </>
                )}
                {categoryTab === 'trash' && trashedHeaders.length > 0 && (
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmEmptyTrashOpen(true)}
                    className="inline-flex items-center gap-1 border border-eve-danger/70 bg-eve-danger/20 px-2 py-1 text-[10px] font-semibold uppercase text-eve-danger hover:bg-eve-danger/30 disabled:opacity-50"
                    title="Permanently delete all mail in Trash"
                  >
                    <Trash2 className="h-3 w-3" />
                    Empty Trash ({trashedHeaders.length})
                  </button>
                )}
                <button
                  type="button"
                  disabled={markingAllRead || mailUnreadCount === 0}
                  onClick={() => setConfirmMarkAllOpen(true)}
                  className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[10px] font-semibold uppercase text-eve-text hover:border-eve-accent disabled:opacity-50"
                  title="Mark all unread EVE Mail as read in-game"
                >
                  <CheckCheck className="h-3 w-3 text-eve-success" />
                  {markingAllRead ? 'Marking...' : 'Mark All Read'}
                </button>
              </div>

              <div className="flex-1 divide-y divide-eve-border/40 overflow-y-auto">
            {filteredHeaders.length === 0 ? (
              <div className="flex h-full items-center justify-center p-6 text-xs text-eve-muted">
                No mail messages found.
              </div>
            ) : (
              filteredHeaders.map((h) => {
                const selected =
                  selectedHeader?.mailId === h.mailId &&
                  selectedHeader?.characterId === h.characterId;
                const checked = selectedKeys.has(mailKey(h));
                return (
                  <div
                    key={`${h.characterId}-${h.mailId}`}
                    onClick={() => void handleOpenMail(h)}
                    className={`flex w-full cursor-pointer items-start gap-2 px-3 py-2.5 text-left transition-colors ${
                      selected
                        ? 'bg-eve-accent-muted/40'
                        : checked
                          ? 'bg-eve-danger/10'
                          : 'hover:bg-eve-elevated/40'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => toggleSelectMail(h)}
                      className="mt-1 shrink-0 cursor-pointer"
                    />
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        isMailRead(h) ? 'bg-transparent' : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`truncate text-xs ${
                              isMailRead(h) ? 'text-eve-muted' : 'font-bold text-eve-text'
                            }`}
                          >
                            {h.fromName}
                          </span>
                          {(() => {
                            const meta = getSenderMeta(h);
                            return (
                              <span className={`shrink-0 border px-1 py-0 text-[9px] font-semibold uppercase ${meta.cls}`}>
                                {meta.label}
                              </span>
                            );
                          })()}
                          {(() => {
                            const scopeTag = getScopeTag(h);
                            return scopeTag ? (
                              <span className="shrink-0 border border-eve-accent/40 bg-eve-accent-muted px-1 py-0 text-[9px] text-eve-accent">
                                {scopeTag}
                              </span>
                            ) : null;
                          })()}
                        </div>
                        <span className="shrink-0 text-[10px] text-eve-muted">
                          {new Date(h.timestamp).toLocaleDateString()}
                        </span>
                      </div>
                      <div
                        className={`truncate text-xs ${
                          isMailRead(h) ? 'text-eve-text/80' : 'font-semibold text-eve-accent'
                        }`}
                      >
                        {h.subject}
                      </div>
                      {directionTab === 'sent' && h.recipients.length > 0 && (
                        <div className="mt-0.5 truncate text-[10px] text-eve-muted">
                          To: <span className="text-eve-text">{h.recipients.map((r) => r.name ?? r.recipientType).join(', ')}</span>
                        </div>
                      )}
                      {(charScope === null || categoryTab === 'unread') && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          <span className="border border-eve-border-strong bg-eve-bg px-1.5 py-0.5 text-eve-text">
                            Received on: <strong className="text-eve-accent">{h.characterName}</strong>
                            {charAccountLabelMap.get(h.characterId)
                              ? ` (${charAccountLabelMap.get(h.characterId)})`
                              : ''}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1 border-b border-eve-border bg-eve-bg/60 px-3 py-1.5">
                {(
                  [
                    { id: 'all', label: `All (${commCategoryCounts.all})` },
                    ...COMM_CATEGORY_LIST.map((c) => ({
                      id: c.key,
                      label: `${c.label} (${commCategoryCounts[c.key]})`
                    })),
                    { id: 'unread', label: `Unread (${commCategoryCounts.unread})` }
                  ] as Array<{ id: CommFilter; label: string }>
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      setCommTab(sub.id);
                      if (sub.id === 'unread') setCharScope(null);
                    }}
                    className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      commTab === sub.id
                        ? sub.id === 'unread'
                          ? 'border-sky-500/70 bg-sky-500/20 text-sky-300'
                          : 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                        : 'border-eve-border bg-eve-panel text-eve-muted hover:text-eve-text'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-3 py-2">
                <label
                  className="inline-flex cursor-pointer items-center gap-1.5 text-[10px] font-semibold uppercase text-eve-muted hover:text-eve-text"
                  title="Select or deselect all visible communications"
                >
                  <input
                    type="checkbox"
                    checked={
                      filteredNotifications.length > 0 &&
                      filteredNotifications.every((n) => selectedCommKeys.has(commKey(n)))
                    }
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedCommKeys(new Set(filteredNotifications.map(commKey)));
                      } else {
                        setSelectedCommKeys(new Set());
                      }
                    }}
                  />
                  <span>All</span>
                </label>
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-2 top-1.5 h-3 w-3 text-eve-muted" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search communications, sender, or pilot..."
                    className="w-full border border-eve-border bg-eve-bg py-1 pl-6 pr-2 text-xs outline-none focus:border-eve-accent"
                  />
                </div>
                {selectedCommKeys.size > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={handleMarkSelectedCommRead}
                      className="inline-flex items-center gap-1 border border-sky-500/60 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold uppercase text-sky-300 hover:bg-sky-500/25"
                      title="Mark selected communications as read"
                    >
                      <CheckCheck className="h-3 w-3" />
                      Mark Selected Read
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmBulkDeleteCommOpen(true)}
                      className="inline-flex items-center gap-1 border border-eve-danger/70 bg-eve-danger/15 px-2 py-1 text-[10px] font-semibold uppercase text-eve-danger hover:bg-eve-danger/25"
                      title="Delete selected communications"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete ({selectedCommKeys.size})
                    </button>
                  </>
                )}
                <button
                  type="button"
                  disabled={commUnreadCount === 0}
                  onClick={() => setConfirmMarkAllCommOpen(true)}
                  className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[10px] font-semibold uppercase text-eve-text hover:border-eve-accent disabled:opacity-50"
                  title="Mark all communications as read"
                >
                  <CheckCheck className="h-3 w-3 text-sky-400" />
                  Mark All Read
                </button>
              </div>

              <div className="flex-1 divide-y divide-eve-border/40 overflow-y-auto">
                {filteredNotifications.length === 0 ? (
                  <div className="flex h-full items-center justify-center p-6 text-xs text-eve-muted">
                    No communications found.
                  </div>
                ) : (
                  filteredNotifications.map((n) => {
                    const selected =
                      selectedComm?.notificationId === n.notificationId &&
                      selectedComm?.characterId === n.characterId;
                    const checked = selectedCommKeys.has(commKey(n));
                    const read = isCommRead(n);
                    return (
                      <div
                        key={`${n.characterId}-${n.notificationId}`}
                        onClick={() => {
                          setSelectedHeader(null);
                          setSelectedDetail(null);
                          setSelectedComm(n);
                          if (!isCommRead(n)) {
                            const next = new Set(localReadComms);
                            next.add(commKey(n));
                            setLocalReadComms(next);
                            saveLocalReadCommKeys(next);
                            notifyMailUpdated();
                          }
                        }}
                        className={`flex w-full cursor-pointer items-start gap-2 px-3 py-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-eve-accent-muted/40'
                            : checked
                              ? 'bg-sky-500/10'
                              : 'hover:bg-eve-elevated/40'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleSelectComm(n)}
                          className="mt-1 shrink-0 cursor-pointer"
                        />
                        <span
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            read ? 'bg-transparent' : 'bg-sky-400'
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`truncate text-xs ${
                                  read ? 'text-eve-muted' : 'font-bold text-eve-text'
                                }`}
                              >
                                {n.senderName}
                              </span>
                              <span className="shrink-0 border border-eve-accent/40 bg-eve-accent-muted px-1 py-0 text-[9px] text-eve-accent">
                                {n.title}
                              </span>
                            </div>
                            <span className="shrink-0 text-[10px] text-eve-muted">
                              {new Date(n.timestamp).toLocaleDateString()}
                            </span>
                          </div>
                          {(charScope === null || commTab === 'unread') && (
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                              <span className="border border-eve-border-strong bg-eve-bg px-1.5 py-0.5 text-eve-text">
                                Received on: <strong className="text-eve-accent">{n.characterName}</strong>
                                {charAccountLabelMap.get(n.characterId)
                                  ? ` (${charAccountLabelMap.get(n.characterId)})`
                                  : ''}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>

        {/* Mail / Communication Reader */}
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-7">
          {sectionTab === 'comm' && selectedComm ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  {selectedComm.senderType === 'corporation' ? (
                    <EveIcon path={`corporations/${selectedComm.senderId}/logo?size=64`} size={32} alt={selectedComm.senderName} />
                  ) : selectedComm.senderType === 'alliance' ? (
                    <EveIcon path={`alliances/${selectedComm.senderId}/logo?size=64`} size={32} alt={selectedComm.senderName} />
                  ) : selectedComm.senderType === 'character' && selectedComm.senderId > 0 ? (
                    <EveIcon path={`characters/${selectedComm.senderId}/portrait?size=64`} size={32} alt={selectedComm.senderName} />
                  ) : (
                    <div className="flex h-8 w-8 items-center justify-center border border-eve-border bg-eve-bg text-eve-accent">
                      <Mail className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-eve-text">
                        {selectedComm.title}
                      </span>
                      <span className="border border-eve-accent/40 bg-eve-accent-muted px-1.5 py-0.5 text-[9px] font-semibold uppercase text-eve-accent">
                        {selectedComm.type}
                      </span>
                    </div>
                    <div className="text-[11px] text-eve-muted">
                      From <span className="text-eve-text">{selectedComm.senderName}</span> •{' '}
                      {new Date(selectedComm.timestamp).toLocaleString()} • Pilot:{' '}
                      <span className="text-eve-accent">
                        {selectedComm.characterName}
                        {charAccountLabelMap.get(selectedComm.characterId)
                          ? ` (${charAccountLabelMap.get(selectedComm.characterId)})`
                          : ''}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setPendingDeleteComm(selectedComm)}
                    className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger"
                    title="Delete Communication"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto whitespace-pre-wrap p-4 text-xs leading-relaxed text-eve-text">
                {selectedComm.body}
                <div className="mt-4 border-t border-eve-border/60 pt-2 text-[10px] text-eve-muted">
                  Note: EVE Online ESI provides Communications read-only; marking communications as read is done in-game.
                </div>
              </div>
            </>
          ) : selectedHeader ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/60 px-4 py-2.5">
                <div className="flex items-center gap-2.5 min-w-0">
                  {selectedHeader.fromType === 'corporation' ? (
                    <EveIcon path={`corporations/${selectedHeader.fromId}/logo?size=64`} size={32} alt={selectedHeader.fromName} />
                  ) : selectedHeader.fromType === 'alliance' ? (
                    <EveIcon path={`alliances/${selectedHeader.fromId}/logo?size=64`} size={32} alt={selectedHeader.fromName} />
                  ) : (
                    <EveIcon path={`characters/${selectedHeader.fromId}/portrait?size=64`} size={32} alt={selectedHeader.fromName} />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-bold text-eve-text">
                        {selectedHeader.subject}
                      </span>
                      {(() => {
                        const meta = getSenderMeta(selectedHeader);
                        return (
                          <span className={`border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${meta.cls}`}>
                            Sent by: {meta.label}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="text-[11px] text-eve-muted">
                      From <span className="text-eve-text">{selectedHeader.fromName}</span> •{' '}
                      {new Date(selectedHeader.timestamp).toLocaleString()} • Pilot:{' '}
                      <span className="text-eve-accent">{selectedHeader.characterName}</span>
                    </div>
                    {selectedHeader.recipients.length > 0 && (
                      <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[10px] text-eve-muted">
                        <span>To:</span>
                        {selectedHeader.recipients.map((r) => (
                          <span
                            key={`${r.recipientType}-${r.recipientId}`}
                            className="border border-eve-border/70 bg-eve-bg px-1.5 py-0.2 text-eve-text"
                          >
                            [{r.recipientType.replace('_', ' ')}] {r.name ?? `#${r.recipientId}`}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 text-xs">
                  {selectedDetail && (
                    <button
                      type="button"
                      onClick={() => handleReply(selectedDetail)}
                      className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-1 text-[11px] font-semibold text-eve-accent"
                    >
                      <Reply className="h-3 w-3" />
                      Reply
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleToggleRead(selectedHeader)}
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent"
                  >
                    <MailOpen className="h-3 w-3" />
                    {selectedHeader.isRead ? 'Mark Unread' : 'Mark Read'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingDeleteMail(selectedHeader)}
                    className="border border-eve-border bg-eve-bg p-1 text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger"
                    title="Delete Mail"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 text-xs leading-relaxed text-eve-text whitespace-pre-wrap">
                {readingLoading ? (
                  <div className="text-eve-muted">Loading message body...</div>
                ) : selectedDetail ? (
                  stripEveHtml(selectedDetail.body) || '(Empty message)'
                ) : null}
              </div>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-xs text-eve-muted">
              <Mail className="h-8 w-8 text-eve-muted/60" />
              Select a mail from the inbox to read it.
            </div>
          )}
        </div>
      </div>
      )}

      {/* Compose Modal */}
      <ModalShell
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        title="Compose EVE Mail"
        maxWidthClass="max-w-lg"
        bodyClassName="p-0"
      >
            <form onSubmit={(e) => void handleSend(e)} className="space-y-3 p-4 text-xs">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">From Pilot</span>
                  <select
                    value={sendFromCharId}
                    onChange={(e) => setSendFromCharId(Number(e.target.value))}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                  >
                    {characters.map((c) => (
                      <option key={c.characterId} value={c.characterId}>
                        {c.characterName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Recipient Type</span>
                  <select
                    value={recipientType}
                    onChange={(e) => setRecipientType(e.target.value as typeof recipientType)}
                    className="w-full border border-eve-border bg-eve-bg px-2 py-1.5 text-xs text-eve-text"
                  >
                    <option value="character">Character</option>
                    <option value="corporation">Corporation</option>
                    <option value="alliance">Alliance</option>
                    <option value="mailing_list">Mailing List</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">To (Exact Name or ID) *</span>
                <input
                  type="text"
                  required
                  value={recipientQuery}
                  onChange={(e) => setRecipientQuery(e.target.value)}
                  placeholder="Pilot, Corp, Alliance, or Mailing List name..."
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Subject *</span>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject..."
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Message *</span>
                <textarea
                  rows={6}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Write your EVE Mail..."
                  className="w-full border border-eve-border bg-eve-bg p-2.5 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
              </label>
              {sendMsg && <div className="text-[11px] text-eve-danger">{sendMsg}</div>}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent disabled:opacity-50"
                >
                  <Send className="h-3.5 w-3.5" />
                  {sending ? 'Sending...' : 'Send Mail'}
                </button>
              </div>
            </form>
      </ModalShell>

      <ConfirmModal
        open={confirmMarkAllOpen}
        title="Mark All EVE Mail As Read"
        message={`Are you sure you want to mark all ${mailUnreadCount} unread EVE Mail(s) as read? This will also mark them as read in EVE Online and will not affect Communications.`}
        confirmLabel="Mark All Read"
        onConfirm={() => void handleMarkAllRead()}
        onCancel={() => setConfirmMarkAllOpen(false)}
      />

      <ConfirmModal
        open={confirmMarkAllCommOpen}
        title="Mark All Communications As Read"
        message={`Are you sure you want to mark all ${commUnreadCount} unread Communication(s) as read in New Eden Lens? This will not affect EVE Mail.`}
        confirmLabel="Mark All Read"
        onConfirm={handleMarkAllCommRead}
        onCancel={() => setConfirmMarkAllCommOpen(false)}
      />

      <ConfirmModal
        open={confirmBulkDeleteOpen}
        title={categoryTab === 'trash' ? 'Delete Selected Mail Forever' : 'Move Selected Mail To Trash'}
        message={
          categoryTab === 'trash'
            ? `Are you sure you want to permanently delete ${selectedKeys.size} selected mail(s)? This will also delete them in EVE Online (throttled safely for ESI limits).`
            : `Move ${selectedKeys.size} selected mail(s) to Trash? You can permanently delete them from the Trash tab using Empty Trash.`
        }
        confirmLabel={categoryTab === 'trash' ? `Delete (${selectedKeys.size})` : `Move to Trash (${selectedKeys.size})`}
        onConfirm={() => void handleBulkDelete()}
        onCancel={() => setConfirmBulkDeleteOpen(false)}
      />

      <ConfirmModal
        open={confirmEmptyTrashOpen}
        title="Empty Trash"
        message={`Are you sure you want to permanently delete all ${trashedHeaders.length} mail(s) in Trash? This will also delete them in EVE Online (throttled safely for ESI limits).`}
        confirmLabel={`Empty Trash (${trashedHeaders.length})`}
        onConfirm={() => void handleEmptyTrash()}
        onCancel={() => setConfirmEmptyTrashOpen(false)}
      />

      <ConfirmModal
        open={confirmBulkDeleteCommOpen}
        title="Delete Selected Communications"
        message={`Remove ${selectedCommKeys.size} selected communication(s) from New Eden Lens? (EVE ESI exposes Communications read-only, so this hides them locally without affecting EVE Mail.)`}
        confirmLabel={`Delete (${selectedCommKeys.size})`}
        onConfirm={handleDeleteSelectedComms}
        onCancel={() => setConfirmBulkDeleteCommOpen(false)}
      />

      {notifModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setNotifModalOpen(false);
          }}
        >
          <div className="photon-panel w-full max-w-lg space-y-4 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-eve-accent">
                <Bell className="h-3.5 w-3.5" />
                Mail &amp; Communication Settings
              </span>
              <button
                type="button"
                onClick={() => setNotifModalOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                Alert Channels &amp; Sound
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-2">
                  <span>Desktop Notifications</span>
                  <input
                    type="checkbox"
                    checked={notifSettings.desktopEnabled}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, desktopEnabled: e.target.checked }))
                    }
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-2">
                  <span>Sound Notification</span>
                  <input
                    type="checkbox"
                    checked={notifSettings.soundEnabled}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, soundEnabled: e.target.checked }))
                    }
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                    Sidebar: EVE Mail (Red)
                  </span>
                  <input
                    type="checkbox"
                    checked={notifSettings.sidebarMailDot}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, sidebarMailDot: e.target.checked }))
                    }
                  />
                </label>
                <label className="flex cursor-pointer items-center justify-between border border-eve-border bg-eve-bg/60 px-3 py-2">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                    Sidebar: Comm (Blue)
                  </span>
                  <input
                    type="checkbox"
                    checked={notifSettings.sidebarCommDot}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({ ...s, sidebarCommDot: e.target.checked }))
                    }
                  />
                </label>
              </div>

              <div className="space-y-2 border border-eve-border bg-eve-bg/60 p-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-eve-muted">Alert Sound</span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={notifSettings.soundId}
                      onChange={(e) => {
                        const soundId = e.target.value as MailSoundId;
                        updateNotifSettings((s) => ({ ...s, soundId }));
                        playMailNotificationSound(soundId, notifSettings.soundVolume);
                      }}
                      className="border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
                    >
                      {MAIL_SOUND_OPTIONS.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        playMailNotificationSound(notifSettings.soundId, notifSettings.soundVolume)
                      }
                      className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-1 text-[11px] font-semibold text-eve-accent"
                    >
                      <Volume2 className="h-3 w-3" />
                      Test
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[11px] text-eve-muted">Volume</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round(notifSettings.soundVolume * 100)}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({
                        ...s,
                        soundVolume: Number(e.target.value) / 100
                      }))
                    }
                    className="flex-1 accent-eve-accent"
                  />
                  <span className="num-mono w-9 text-right text-[11px] text-eve-text">
                    {Math.round(notifSettings.soundVolume * 100)}%
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <div className="space-y-1.5 border border-eve-border bg-eve-bg/40 p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-rose-400">
                  EVE Mail Categories
                </div>
                {(
                  [
                    { key: 'allMails', label: 'All Mails' },
                    { key: 'inbox', label: 'Inbox' },
                    { key: 'sent', label: 'Sent' },
                    { key: 'corp', label: 'Corp' },
                    { key: 'alliance', label: 'Alliance' },
                    { key: 'mailingList', label: 'Mailing List' }
                  ] as const
                ).map((cat) => (
                  <label
                    key={cat.key}
                    className="flex cursor-pointer items-center justify-between border border-eve-border/70 bg-eve-bg/60 px-2.5 py-1.5"
                  >
                    <span>{cat.label}</span>
                    <input
                      type="checkbox"
                      checked={notifSettings.mailCategories[cat.key]}
                      onChange={(e) =>
                        updateNotifSettings((s) => ({
                          ...s,
                          mailCategories: { ...s.mailCategories, [cat.key]: e.target.checked }
                        }))
                      }
                    />
                  </label>
                ))}
              </div>

              <div className="space-y-1.5 border border-eve-border bg-eve-bg/40 p-2.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                  Communications Labels
                </div>
                <label className="flex cursor-pointer items-center justify-between border border-eve-border/70 bg-eve-bg/60 px-2.5 py-1.5 font-semibold">
                  <span>All Communications</span>
                  <input
                    type="checkbox"
                    checked={notifSettings.commCategories.allComms}
                    onChange={(e) =>
                      updateNotifSettings((s) => ({
                        ...s,
                        commCategories: { ...s.commCategories, allComms: e.target.checked }
                      }))
                    }
                  />
                </label>
                <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
                  {COMM_CATEGORY_LIST.map((cat) => (
                    <label
                      key={cat.key}
                      className="flex cursor-pointer items-center justify-between border border-eve-border/70 bg-eve-bg/60 px-2.5 py-1.5"
                    >
                      <span>{cat.label}</span>
                      <input
                        type="checkbox"
                        checked={notifSettings.commCategories[cat.key]}
                        onChange={(e) =>
                          updateNotifSettings((s) => ({
                            ...s,
                            commCategories: { ...s.commCategories, [cat.key]: e.target.checked }
                          }))
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setNotifModalOpen(false)}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(pendingDeleteMail)}
        title="Delete Mail Forever"
        message={
          pendingDeleteMail
            ? `Permanently delete "${pendingDeleteMail.subject || '(No Subject)'}" in EVE Online via ESI? This bypasses Trash and cannot be undone.`
            : ''
        }
        confirmLabel="Delete Forever"
        variant="danger"
        onConfirm={() => {
          const target = pendingDeleteMail;
          setPendingDeleteMail(null);
          if (target) void handleDelete(target);
        }}
        onCancel={() => setPendingDeleteMail(null)}
      />

      <ConfirmModal
        open={Boolean(pendingDeleteComm)}
        title="Delete Communication"
        message="Remove this communication from your New Eden Lens view?"
        confirmLabel="Delete"
        variant="danger"
        onConfirm={() => {
          const target = pendingDeleteComm;
          setPendingDeleteComm(null);
          if (target) handleDeleteSingleComm(target);
        }}
        onCancel={() => setPendingDeleteComm(null)}
      />

      <ModalShell
        open={allCharsPromptOpen && charScope === null}
        onClose={() => setAllCharsPromptOpen(false)}
        title="Load All Characters Mail"
        maxWidthClass="max-w-md"
        bodyClassName="space-y-4 p-4"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAllCharsPromptOpen(false)}
              className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setShowSingleCharPicker(true)}
              className="border border-eve-border-strong bg-eve-elevated px-3 py-1.5 text-xs font-medium text-eve-text hover:border-eve-accent"
            >
              Select a single character
            </button>
            <button
              type="button"
              onClick={() => {
                setAllCharsConfirmed(true);
                setAllCharsPromptOpen(false);
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-4 py-1.5 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
            >
              Yes
            </button>
          </div>
        }
      >
        <p className="text-xs leading-relaxed text-eve-text">
          You are about to load a large sum of data. Are you sure you want to load all your mail
          across all characters?
        </p>
        {showSingleCharPicker && (
          <div className="space-y-1">
            <label className="text-[10px] uppercase tracking-wider text-eve-muted">
              Select Character
            </label>
            <select
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                setCharScope(Number(e.target.value));
                setAllCharsPromptOpen(false);
              }}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            >
              <option value="">Choose a character...</option>
              {characters.map((c) => (
                <option key={c.characterId} value={c.characterId}>
                  {c.characterName}
                </option>
              ))}
            </select>
          </div>
        )}
      </ModalShell>
    </div>
  );
}

