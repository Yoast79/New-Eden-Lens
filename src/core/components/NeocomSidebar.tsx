import { useEffect, useRef, useState } from 'react';
import { checkLatestVersion } from '../utils/versionCheck';
import {
  ChevronRight,
  Heart,
  HelpCircle,
  Layers,
  PictureInPicture2,
  Settings,
  Users
} from 'lucide-react';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useModules } from '@/core/contexts/ModuleContext';
import { useTheme } from '@/core/contexts/ThemeContext';
import {
  commKey,
  isCommNotifEnabled,
  isMailNotifEnabled,
  loadLocalDeletedCommKeys,
  loadLocalReadCommKeys,
  loadLocalReadMailKeys,
  loadLocalTrashMailKeys,
  loadMailNotificationSettings,
  mailItemKey,
  playMailNotificationSound
} from '@/modules/mail/mailNotificationSettings';
import { EveIcon } from './EveIcon';
import { NewEdenLensLogo } from './NewEdenLensLogo';

export interface NeocomUtilityItemMeta {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
}

export const NEOCOM_UTILITY_ITEMS: NeocomUtilityItemMeta[] = [
  { id: 'overlay', label: 'Open Overlay', icon: PictureInPicture2 },
  { id: 'accounts', label: 'Account Management', icon: Users },
  { id: 'modules', label: 'Sidebar Settings', icon: Layers },
  { id: 'help', label: 'Help & Tutorials', icon: HelpCircle },
  { id: 'settings', label: 'Settings', icon: Settings },
  { id: 'donate', label: 'Thank You', icon: Heart }
];

interface NeocomSidebarProps {
  onOpenAccountManager: () => void;
  onOpenModuleManager: () => void;
  onOpenHelp: () => void;
  onOpenDonate: () => void;
  onOpenSettings: () => void;
}

export function NeocomSidebar({
  onOpenAccountManager,
  onOpenModuleManager,
  onOpenHelp,
  onOpenDonate,
  onOpenSettings
}: NeocomSidebarProps) {
  const { enabledModules, activeModuleId, setActiveModuleId } = useModules();
  const [unreadIntel, setUnreadIntel] = useState(false);
  const [farmingActive, setFarmingActive] = useState(() => {
    try {
      const raw = localStorage.getItem('eveLens:farmingLive');
      return raw ? Boolean((JSON.parse(raw) as { running?: boolean }).running) : false;
    } catch {
      return false;
    }
  });
  const [miningActive, setMiningActive] = useState(false);

  useEffect(() => {
    if (activeModuleId === 'intel-hub') {
      setUnreadIntel(false);
    }
  }, [activeModuleId]);

  useEffect(() => {
    const u1 = window.eveLens.intelTracker.onEvent(() => {
      if (activeModuleId !== 'intel-hub') {
        setUnreadIntel(true);
      }
    });
    const u2 = window.eveLens.killboard.onNewKill(() => {
      if (activeModuleId !== 'intel-hub') {
        setUnreadIntel(true);
      }
    });
    return () => {
      u1();
      u2();
    };
  }, [activeModuleId]);

  useEffect(() => {
    const syncFarm = () => {
      try {
        const raw = localStorage.getItem('eveLens:farmingLive');
        setFarmingActive(raw ? Boolean((JSON.parse(raw) as { running?: boolean }).running) : false);
      } catch {
        setFarmingActive(false);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:farmingLive') syncFarm();
    };
    window.addEventListener('nel:farming-live', syncFarm);
    window.addEventListener('storage', onStorage);
    const pollMining = () => {
      void window.eveLens.mining
        .getLiveStatus()
        .then((s) => setMiningActive(Boolean(s?.running)))
        .catch(() => {});
    };
    pollMining();
    const mTimer = window.setInterval(pollMining, 3000);
    return () => {
      window.removeEventListener('nel:farming-live', syncFarm);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(mTimer);
    };
  }, []);
  const { activeCharacter, characters } = useAccounts();
  const { settings, updateSettings } = useTheme();
  const [unreadMailCount, setUnreadMailCount] = useState(0);
  const [unreadCommCount, setUnreadCommCount] = useState(0);
  const [hasAppUpdate, setHasAppUpdate] = useState(false);

  useEffect(() => {
    void checkLatestVersion().then((res) => setHasAppUpdate(res.hasUpdate));
  }, []);
  const [notifSettings, setNotifSettings] = useState(() => loadMailNotificationSettings());
  const seenMailIdsRef = useRef<Set<string> | null>(null);
  const seenCommIdsRef = useRef<Set<string> | null>(null);
  const lastMailboxRef = useRef<Awaited<ReturnType<typeof window.eveLens.mail.getMailbox>> | null>(null);

  useEffect(() => {
    const syncSettings = () => setNotifSettings(loadMailNotificationSettings());
    window.addEventListener('nel:mail-notif-settings', syncSettings);
    return () => window.removeEventListener('nel:mail-notif-settings', syncSettings);
  }, []);

  useEffect(() => {
    const recomputeFromBox = (
      box: NonNullable<typeof lastMailboxRef.current>,
      fireAlerts: boolean
    ) => {
      const cfg = loadMailNotificationSettings();
      const localReadComms = loadLocalReadCommKeys();
      const localDeletedComms = loadLocalDeletedCommKeys();
      const localReadMails = loadLocalReadMailKeys();
      const localTrashMails = loadLocalTrashMailKeys();

      const unreadMails = box.headers.filter(
        (h) =>
          h.fromId !== h.characterId &&
          !h.isRead &&
          !localReadMails.has(mailItemKey(h)) &&
          !localTrashMails.has(mailItemKey(h)) &&
          isMailNotifEnabled(h, cfg)
      );
      const unreadComms = box.notifications.filter(
        (n) =>
          !n.isRead &&
          !localReadComms.has(commKey(n)) &&
          !localDeletedComms.has(commKey(n)) &&
          isCommNotifEnabled(n, cfg)
      );

      setUnreadMailCount(unreadMails.length);
      setUnreadCommCount(unreadComms.length);

      const nextMailKeys = new Set(unreadMails.map((h) => mailItemKey(h)));
      const nextCommKeys = new Set(unreadComms.map((n) => commKey(n)));

      if (fireAlerts && seenMailIdsRef.current !== null && seenCommIdsRef.current !== null) {
        const newMails = unreadMails.filter((h) => !seenMailIdsRef.current!.has(mailItemKey(h)));
        const newComms = unreadComms.filter((n) => !seenCommIdsRef.current!.has(commKey(n)));

        if (newMails.length > 0 || newComms.length > 0) {
          if (cfg.soundEnabled) {
            playMailNotificationSound(cfg.soundId, cfg.soundVolume);
          }
          if (cfg.desktopEnabled) {
            if (newMails.length > 0) {
              const uniqueMailIds = new Set(newMails.map((m) => m.mailId));
              const first = newMails[0];
              void window.eveLens.app.notify(
                uniqueMailIds.size === 1
                  ? `EVE Mail: ${first.fromName}`
                  : `${uniqueMailIds.size} New EVE Mails`,
                uniqueMailIds.size === 1
                  ? `${first.subject} (${first.characterName})`
                  : `Received across your pilots`
              );
            }
            if (newComms.length > 0) {
              const first = newComms[0];
              void window.eveLens.app.notify(
                newComms.length === 1
                  ? `Communication: ${first.title}`
                  : `${newComms.length} New Communications`,
                newComms.length === 1
                  ? `${first.senderName} (${first.characterName})`
                  : `Received across your pilots`
              );
            }
          }
        }
      }

      seenMailIdsRef.current = nextMailKeys;
      seenCommIdsRef.current = nextCommKeys;
    };

    const fetchUnread = async () => {
      if (characters.length === 0) {
        setUnreadMailCount(0);
        setUnreadCommCount(0);
        return;
      }
      try {
        const box = await window.eveLens.mail.getMailbox(null, false);
        lastMailboxRef.current = box;
        recomputeFromBox(box, true);
      } catch {
        // ignore transient poll errors
      }
    };

    const onLocalRefresh = () => {
      if (lastMailboxRef.current) {
        recomputeFromBox(lastMailboxRef.current, false);
      } else {
        void fetchUnread();
      }
    };

    void fetchUnread();
    const timer = window.setInterval(() => void fetchUnread(), 600_000);
    window.addEventListener('nel:mail-updated', onLocalRefresh);
    window.addEventListener('nel:mail-notif-settings', onLocalRefresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('nel:mail-updated', onLocalRefresh);
      window.removeEventListener('nel:mail-notif-settings', onLocalRefresh);
    };
  }, [characters.length]);

  const expanded = settings?.neocomExpanded ?? true;
  const orderedUtilities = NEOCOM_UTILITY_ITEMS;

  const handleUtilityClick = (id: string) => {
    if (id === 'overlay') void window.eveLens.app.openPopout();
    else if (id === 'accounts') onOpenAccountManager();
    else if (id === 'modules') onOpenModuleManager();
    else if (id === 'help') onOpenHelp();
    else if (id === 'donate') onOpenDonate();
    else if (id === 'settings') onOpenSettings();
  };

  const [moduleColors, setModuleColors] = useState<
    Record<string, { iconColor?: string; textColor?: string }>
  >(() => {
    try {
      const raw = localStorage.getItem('eveLens:moduleColors');
      return raw ? (JSON.parse(raw) as Record<string, { iconColor?: string; textColor?: string }>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    const sync = () => {
      try {
        const raw = localStorage.getItem('eveLens:moduleColors');
        setModuleColors(
          raw ? (JSON.parse(raw) as Record<string, { iconColor?: string; textColor?: string }>) : {}
        );
      } catch {
        setModuleColors({});
      }
    };
    window.addEventListener('eveLens:moduleColorsUpdated', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('eveLens:moduleColorsUpdated', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  return (
    <aside
      className={`relative z-30 flex h-full shrink-0 flex-col border-r border-eve-border bg-eve-panel/95 select-none transition-all duration-150 ${
        expanded ? 'w-52' : 'w-[52px]'
      }`}
    >
      {/* Top Sidebar Toggle */}
      <button
        type="button"
        onClick={() => void updateSettings({ neocomExpanded: !expanded })}
        title={expanded ? 'Collapse Sidebar' : 'Expand Sidebar'}
        className={`relative flex h-11 w-full items-center border-b border-eve-border hover:bg-eve-elevated ${
          expanded ? 'justify-between px-2.5' : 'justify-center px-1'
        }`}
      >
        <div className="flex items-center gap-2.5 overflow-hidden">
          <div className="flex h-[28px] w-[28px] shrink-0 items-center justify-center">
            <img
              src={new URL('../../../resources/Logo Transparent.png', import.meta.url).href}
              alt="New Eden Lens"
              className="h-6 w-6 object-contain"
            />
          </div>
          {expanded && (
            <span className="truncate text-xs font-bold uppercase tracking-[0.16em] text-eve-text">
              MODULES
            </span>
          )}
        </div>
        <ChevronRight
          className={`shrink-0 text-eve-accent transition-transform ${
            expanded ? 'h-3.5 w-3.5 rotate-180' : 'absolute right-1 bottom-1 h-3 w-3'
          }`}
        />
      </button>

      {/* Module Navigation Icons */}
      <nav className="flex-1 overflow-y-auto py-1.5">
        {enabledModules.map(({ definition }) => {
          const Icon = definition.icon;
          const active = definition.id === activeModuleId;
          const displayName = settings?.moduleCustomNames?.[definition.id]?.trim() || definition.name;
          const mc = moduleColors[definition.id];
          return (
            <button
              key={definition.id}
              type="button"
              onClick={() => setActiveModuleId(definition.id)}
              title={!expanded ? `${displayName} - ${definition.description}` : undefined}
              className={`group relative flex h-10 w-full items-center gap-3 px-3.5 text-left transition-colors ${
                active
                  ? 'bg-eve-accent-muted text-eve-accent'
                  : 'text-eve-muted hover:bg-eve-elevated hover:text-eve-text'
              }`}
            >
              <span
                className={`absolute left-0 top-1 bottom-1 w-[3px] transition-opacity ${
                  active
                    ? 'bg-eve-accent opacity-100 shadow-[0_0_8px_var(--eve-accent)]'
                    : 'opacity-0 group-hover:bg-eve-border-strong group-hover:opacity-100'
                }`}
              />
              <div className="relative shrink-0">
                <span
                  style={{ color: mc?.iconColor || undefined }}
                  className={
                    (definition.id === 'farming-tracker' && farmingActive) ||
                    (definition.id === 'mining-tracker' && miningActive)
                      ? 'animate-pulse text-emerald-400 drop-shadow-[0_0_6px_rgba(52,211,153,0.9)]'
                      : undefined
                  }
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                </span>
                {definition.id === 'intel-hub' && unreadIntel && (
                  <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]" />
                )}
                {definition.id === 'mail' &&
                  ((notifSettings.sidebarMailDot && unreadMailCount > 0) ||
                    (notifSettings.sidebarCommDot && unreadCommCount > 0)) && (
                    <span className="absolute -right-1.5 -top-1 flex items-center gap-0.5">
                      {notifSettings.sidebarMailDot && unreadMailCount > 0 && (
                        <span
                          className="h-2 w-2 rounded-full bg-rose-500 shadow-[0_0_6px_#f43f5e]"
                          title={`${unreadMailCount} unread EVE Mail`}
                        />
                      )}
                      {notifSettings.sidebarCommDot && unreadCommCount > 0 && (
                        <span
                          className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_6px_#38bdf8]"
                          title={`${unreadCommCount} unread Communications`}
                        />
                      )}
                    </span>
                  )}
              </div>
              {expanded && (
                <span className="flex flex-1 items-center justify-between truncate text-xs font-medium tracking-wide">
                  <span className="truncate" style={{ color: mc?.textColor || undefined }}>{displayName}</span>
                  {definition.id === 'mail' && (
                    <span className="ml-1 flex items-center gap-1">
                      {notifSettings.sidebarMailDot && unreadMailCount > 0 && (
                        <span className="num-mono rounded-full bg-rose-500 px-1.5 py-0 text-[10px] font-bold text-white">
                          {unreadMailCount}
                        </span>
                      )}
                      {notifSettings.sidebarCommDot && unreadCommCount > 0 && (
                        <span className="num-mono rounded-full bg-sky-500 px-1.5 py-0 text-[10px] font-bold text-white">
                          {unreadCommCount}
                        </span>
                      )}
                    </span>
                  )}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Utility Rail (Fixed) */}
      <div className="border-t border-eve-border py-1.5">
        {orderedUtilities.map((item) => {
          const Icon = item.icon;
          const isOverlay = item.id === 'overlay';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleUtilityClick(item.id)}
              title={!expanded ? item.label : undefined}
              className={`relative flex h-9 w-full items-center gap-3 px-3.5 text-left transition-colors ${
                isOverlay
                  ? 'border-l-2 border-eve-accent bg-eve-accent-muted/35 font-bold text-eve-accent hover:bg-eve-accent-muted'
                  : 'text-eve-muted hover:bg-eve-elevated hover:text-eve-text'
              }`}
            >
              <div className="relative shrink-0">
                <Icon className="h-[17px] w-[17px]" strokeWidth={isOverlay ? 2.1 : 1.75} />
              </div>
              {expanded && (
                <span className={`truncate text-xs ${isOverlay ? 'font-bold tracking-wide' : ''}`}>
                  {item.label}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
