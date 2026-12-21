import { useCallback, useEffect, useState } from 'react';
import { Download, Globe, LogIn, ShieldAlert, X } from 'lucide-react';
import type { EsiStatusSnapshot, SdeStatusSnapshot } from '@shared/types/esi';
import { sanitizeDownloadUrl } from '@shared/utils/urlValidation';
import { AccountProvider, useAccounts } from './core/contexts/AccountContext';
import { ClipboardProvider, useEveClipboard } from './core/contexts/ClipboardContext';
import { ModuleProvider, useModules } from './core/contexts/ModuleContext';
import { NavigationStateProvider } from './core/contexts/NavigationStateContext';
import { ThemeProvider } from './core/contexts/ThemeContext';
import { ModuleErrorBoundary } from './core/components/ModuleErrorBoundary';
import { AccountManagerModal } from './core/components/AccountManagerModal';
import { DonationModal } from './core/components/DonationModal';
import { HelpModal } from './core/components/HelpModal';
import { ModalShell } from './core/components/ModalShell';
import { ModuleHelpModal } from './core/components/ModuleHelpModal';
import { MotdModal } from './core/components/MotdModal';
import { ModuleManagerModal } from './core/components/ModuleManagerModal';
import { NeocomSidebar } from './core/components/NeocomSidebar';
import { NewEdenLensLogo } from './core/components/NewEdenLensLogo';
import { PopoutOverlay } from './core/components/PopoutOverlay';
import { QuickSetupModal } from './core/components/QuickSetupModal';
import { SafeRichText } from './core/components/SafeRichText';
import { SdeWizardModal } from './core/components/SdeWizardModal';
import { SettingsModal } from './core/components/SettingsModal';
import { TopBar } from './core/components/TopBar';
import { useTheme } from './core/contexts/ThemeContext';
import { parseEveClipboard } from './core/parsers/eveClipboard';
import { playAlertSound } from './core/utils/alertSounds';
import { CalendarReminderOverlay } from './modules/calendar/CalendarReminderOverlay';

function LensWorkspace() {
  const { enabledModules, activeModule, setActiveModuleId, subscribeWorkerEvents } = useModules();
  const { activeCharacterId, activeCharacter, loginCharacter } = useAccounts();
  const { settings } = useTheme();
  const { lastParsed, clearClipboardBanner } = useEveClipboard();
  const [skillPlannerEft, setSkillPlannerEft] = useState<ReturnType<typeof parseEveClipboard> | null>(null);

  const [accountManagerOpen, setAccountManagerOpen] = useState(false);
  const [moduleManagerOpen, setModuleManagerOpen] = useState(false);
  const [quickSetupOpen, setQuickSetupOpen] = useState(false);

  // Global killboard alert sound listener (fires regardless of active module/tab)
  useEffect(() => {
    const unsub = window.eveLens.killboard.onNewKill((kill) => {
      if (!kill.matchedGroupIds || kill.matchedGroupIds.length === 0) return;
      try {
        const soundMap = JSON.parse(localStorage.getItem('eveLens:kbTrackerSounds') || '{}') as Record<string, Parameters<typeof playAlertSound>[0]>;
        for (const gid of kill.matchedGroupIds) {
          const soundId = soundMap[String(gid)] ?? 'ping';
          if (soundId && soundId !== 'none') {
            playAlertSound(soundId, 75);
            break;
          }
        }
      } catch {
        playAlertSound('ping', 75);
      }
    });
    return () => unsub();
  }, []);
  const [quickSetupAutoChecked, setQuickSetupAutoChecked] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [moduleHelpOpen, setModuleHelpOpen] = useState(false);
  const [donateOpen, setDonateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sdeWizardOpen, setSdeWizardOpen] = useState(false);
  const [sdeStatus, setSdeStatus] = useState<SdeStatusSnapshot | null>(null);
  const [sdeRevision, setSdeRevision] = useState(0);
  const [esiStatus, setEsiStatus] = useState<EsiStatusSnapshot | null>(null);
  const [bootReady, setBootReady] = useState(false);
  const [visitedModuleIds, setVisitedModuleIds] = useState<Set<string>>(() => new Set());
  const [updatePrompt, setUpdatePrompt] = useState<{
    currentVersion: string;
    version: string;
    title: string;
    date: string;
    downloadUrl: string;
    fileSize?: string;
    notes: string;
  } | null>(null);

  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      void window.eveLens.app.logError('RENDERER_ERROR', ev.error?.stack ?? ev.message ?? 'Unknown error');
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      const msg = ev.reason instanceof Error ? ev.reason.stack ?? ev.reason.message : String(ev.reason);
      void window.eveLens.app.logError('RENDERER_REJECTION', msg);
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);

  const [sdeUpdatePrompt, setSdeUpdatePrompt] = useState<{
    remoteTag: string;
    downloading: boolean;
    error?: string;
  } | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void window.eveLens.app
        .checkForUpdates()
        .then((res) => {
          if (res.updateAvailable && res.latestRelease) {
            const skipped = window.localStorage.getItem('nel:skipped-update-version');
            if (skipped !== res.latestRelease.version) {
              setUpdatePrompt({
                currentVersion: res.currentVersion,
                ...res.latestRelease
              });
            }
          }
        })
        .catch(() => {});
    }, 2000);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!sdeStatus?.installed) return;
    let cancelled = false;
    const t = window.setTimeout(() => {
      void window.eveLens.sde
        .checkUpdate()
        .then((res) => {
          if (cancelled || !res.available || !res.remoteTag) return;
          const skipped = window.localStorage.getItem('nel:sde-skipped-tag');
          const lastTag = window.localStorage.getItem('nel:sde-last-remote-tag');
          if (skipped === res.remoteTag || lastTag === res.remoteTag) return;
          if (!lastTag && sdeStatus.importedAt) {
            const remoteMs = Date.parse(res.remoteTag);
            const localMs = sdeStatus.importedAt;
            if (Number.isFinite(remoteMs) && Number.isFinite(localMs) && remoteMs <= localMs) {
              window.localStorage.setItem('nel:sde-last-remote-tag', res.remoteTag);
              return;
            }
          }
          setSdeUpdatePrompt({ remoteTag: res.remoteTag, downloading: false });
        })
        .catch(() => {});
    }, 2500);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [sdeStatus?.installed, sdeStatus?.importedAt]);

  useEffect(() => {
    const onSendToSkillPlanner = (e: Event) => {
      const eft = (e as CustomEvent<string>).detail;
      if (!eft) return;
      setSkillPlannerEft(parseEveClipboard(eft));
      setActiveModuleId('skill-planner');
    };
    window.addEventListener('eveLens:sendToSkillPlanner', onSendToSkillPlanner);
    const onOpenStructuresForLp = (e: Event) => {
      const detail = (e as CustomEvent<{ corpIds: number[]; itemName: string }>).detail;
      if (!detail?.corpIds?.length) return;
      window.localStorage.setItem('nel:structuresLpFilter', JSON.stringify(detail));
      setActiveModuleId('tactical-map');
    };
    window.addEventListener('eveLens:openStructuresForLp', onOpenStructuresForLp);
    return () => {
      window.removeEventListener('eveLens:sendToSkillPlanner', onSendToSkillPlanner);
      window.removeEventListener('eveLens:openStructuresForLp', onOpenStructuresForLp);
    };
  }, [setActiveModuleId]);

  const refreshTelemetry = useCallback(async () => {
    try {
      const [sde, esi] = await Promise.all([
        window.eveLens.sde.getStatus(),
        window.eveLens.esi.getStatus()
      ]);
      setSdeStatus(sde);
      setEsiStatus(esi);
    } catch {
      // Allow boot to complete even if telemetry IPC fails
    } finally {
      setBootReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshTelemetry();
    const timer = window.setInterval(() => {
      void window.eveLens.esi.getStatus().then(setEsiStatus).catch(() => {});
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [refreshTelemetry]);

  useEffect(() => {
    if (!quickSetupAutoChecked && settings && sdeStatus) {
      setQuickSetupAutoChecked(true);
      if (!settings.quickSetupCompleted && !sdeStatus.installed) {
        setQuickSetupOpen(true);
      }
    }
  }, [quickSetupAutoChecked, settings, sdeStatus]);

  const activeModuleId = activeModule?.definition.id ?? null;
  useEffect(() => {
    if (!activeModuleId) return;
    setVisitedModuleIds((prev) => {
      if (prev.has(activeModuleId)) return prev;
      const next = new Set(prev);
      next.add(activeModuleId);
      return next;
    });
  }, [activeModuleId]);

  const missingScopes =
    activeModule && activeCharacter && activeModule.definition.requiredEsiScopes.length > 0
      ? activeModule.definition.requiredEsiScopes.filter(
          (s) => !activeCharacter.scopes.includes(s)
        )
      : [];

  const ActiveComponent = activeModule?.definition.component;

  if (!bootReady || !settings) {
    return (
      <div className="flex h-screen w-screen flex-col items-center justify-center gap-4 bg-eve-bg text-eve-text select-none">
        <NewEdenLensLogo size={56} />
        <div className="text-sm font-bold uppercase tracking-[0.28em] text-eve-accent">
          NEW EDEN LENS
        </div>
        <div className="h-1 w-56 overflow-hidden bg-eve-elevated">
          <div className="h-full w-1/2 animate-pulse bg-eve-accent" />
        </div>
        <div className="font-mono text-[11px] text-eve-muted">
          Initializing local SQLite &amp; capsuleer systems...
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-eve-bg text-eve-text">
      <NeocomSidebar
        onOpenAccountManager={() => setAccountManagerOpen(true)}
        onOpenModuleManager={() => setModuleManagerOpen(true)}
        onOpenHelp={() => setHelpOpen(true)}
        onOpenDonate={() => setDonateOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar
          esiStatus={esiStatus}
          onOpenAccountManager={() => setAccountManagerOpen(true)}
          onOpenModuleHelp={() => setModuleHelpOpen(true)}
        />

        {/* Scope guard banner if active character lacks required scopes */}
        {missingScopes.length > 0 && activeModule && (
          <div className="flex items-center justify-between border-b border-eve-warning/40 bg-eve-warning/10 px-4 py-1.5 text-xs text-eve-warning">
            <div className="flex items-center gap-2 truncate">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {activeCharacter?.characterName} is missing {missingScopes.length} ESI scope(s) for{' '}
                {activeModule.definition.name}.
              </span>
            </div>
            <button
              type="button"
              onClick={() => void loginCharacter()}
              className="inline-flex shrink-0 items-center gap-1 border border-eve-warning/60 px-2 py-0.5 text-[11px] font-medium hover:bg-eve-warning/20"
            >
              <LogIn className="h-3 w-3" />
              Re-Authorize
            </button>
          </div>
        )}

        {/* Clipboard detection notification bar */}
        {lastParsed && lastParsed.format !== 'unknown' && (
          <div className="flex items-center justify-between border-b border-eve-accent/30 bg-eve-accent-muted px-4 py-1 text-[11px] text-eve-accent">
            <span>
              Clipboard detected: <strong className="uppercase">{lastParsed.format}</strong>
            </span>
            <button
              type="button"
              onClick={clearClipboardBanner}
              className="text-eve-muted hover:text-eve-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Main Workspace Canvas (Lazy-mount on first visit, then keep-alive) */}
        <main className="relative min-h-0 flex-1 overflow-hidden bg-eve-bg">
          {enabledModules.length > 0 && activeModule ? (
            enabledModules.map(({ definition }) => {
              const isActive = definition.id === activeModule.definition.id;
              if (!isActive && !visitedModuleIds.has(definition.id)) return null;
              const ModComponent = definition.component;
              return (
                <div key={`${definition.id}:${sdeRevision}`} className={isActive ? 'h-full w-full' : 'hidden'}>
                  <ModuleErrorBoundary moduleId={definition.id} moduleName={definition.name}>
                    <ModComponent
                      activeCharacterId={activeCharacterId}
                      incomingClipboard={
                        isActive
                          ? definition.id === 'skill-planner' && skillPlannerEft
                            ? skillPlannerEft
                            : lastParsed
                          : null
                      }
                      onWorkerEvent={(handler) => subscribeWorkerEvents(definition.id, handler)}
                    />
                  </ModuleErrorBoundary>
                </div>
              );
            })
          ) : (
            <div className="flex h-full items-center justify-center text-xs text-eve-muted">
              All modules are disabled. Open Sidebar &amp; Modules to enable a module.
            </div>
          )}
        </main>
      </div>

      {accountManagerOpen && <AccountManagerModal onClose={() => setAccountManagerOpen(false)} />}
      {moduleManagerOpen && <ModuleManagerModal onClose={() => setModuleManagerOpen(false)} />}
      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      {!updatePrompt && !sdeUpdatePrompt && <MotdModal />}
      {!updatePrompt && sdeUpdatePrompt && (
        <ModalShell
          open
          onClose={() => {
            if (!sdeUpdatePrompt.downloading) setSdeUpdatePrompt(null);
          }}
          title="New SDE Available"
          titleClassName="text-eve-accent"
          maxWidthClass="max-w-md"
          bodyClassName="p-4"
          closeOnBackdrop={!sdeUpdatePrompt.downloading}
          closeOnEscape={!sdeUpdatePrompt.downloading}
          footer={
            <>
              <button
                type="button"
                disabled={sdeUpdatePrompt.downloading}
                onClick={() => {
                  window.localStorage.setItem('nel:sde-skipped-tag', sdeUpdatePrompt.remoteTag);
                  setSdeUpdatePrompt(null);
                }}
                className="border border-eve-border bg-eve-bg px-3 py-1.5 text-xs text-eve-muted hover:text-eve-text disabled:opacity-50"
              >
                Skip This Version
              </button>
              <button
                type="button"
                disabled={sdeUpdatePrompt.downloading}
                onClick={async () => {
                  setSdeUpdatePrompt((prev) => (prev ? { ...prev, downloading: true, error: undefined } : null));
                  try {
                    const next = await window.eveLens.sde.importFuzzwork();
                    window.localStorage.setItem('nel:sde-last-remote-tag', sdeUpdatePrompt.remoteTag);
                    setSdeStatus(next);
                    if (next.installed) {
                      setSdeRevision((r) => r + 1);
                      setVisitedModuleIds(activeModule ? new Set([activeModule.definition.id]) : new Set());
                    }
                    setSdeUpdatePrompt(null);
                  } catch (err) {
                    setSdeUpdatePrompt((prev) =>
                      prev
                        ? {
                            ...prev,
                            downloading: false,
                            error: err instanceof Error ? err.message : 'Failed to download SDE'
                          }
                        : null
                    );
                  }
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1.5 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
              >
                {sdeUpdatePrompt.downloading ? 'Downloading SDE...' : 'Download SDE'}
              </button>
            </>
          }
        >
          <p className="text-xs text-eve-text">
            A newer Static Data Export (SDE) is available from Fuzzwork ({sdeUpdatePrompt.remoteTag}).
            Updating ensures new ships, modules, and event items show their proper names.
          </p>
          {sdeUpdatePrompt.error && (
            <p className="mt-2 text-xs text-eve-danger">{sdeUpdatePrompt.error}</p>
          )}
        </ModalShell>
      )}
      {moduleHelpOpen && activeModule && (
        <ModuleHelpModal
          moduleId={activeModule.definition.id}
          moduleName={activeModule.definition.name}
          onClose={() => setModuleHelpOpen(false)}
        />
      )}
      {donateOpen && <DonationModal onClose={() => setDonateOpen(false)} />}
      {quickSetupOpen && (
        <QuickSetupModal
          sdeStatus={sdeStatus}
          onSdeUpdated={(next) => {
            setSdeStatus(next);
            if (next.installed) {
              setSdeRevision((r) => r + 1);
              setVisitedModuleIds(activeModule ? new Set([activeModule.definition.id]) : new Set());
            }
          }}
          onClose={() => setQuickSetupOpen(false)}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          onClose={() => setSettingsOpen(false)}
          onOpenQuickSetup={() => setQuickSetupOpen(true)}
          onOpenSdeWizard={() => setSdeWizardOpen(true)}
        />
      )}
      {sdeWizardOpen && (
        <SdeWizardModal
          sdeStatus={sdeStatus}
          onUpdated={(next) => {
            setSdeStatus(next);
            if (next.installed) {
              setSdeRevision((r) => r + 1);
              setVisitedModuleIds(activeModule ? new Set([activeModule.definition.id]) : new Set());
            }
          }}
          onClose={() => setSdeWizardOpen(false)}
        />
      )}
      {updatePrompt && (
        <ModalShell
          open
          onClose={() => setUpdatePrompt(null)}
          title="Update Available"
          icon={<Download className="h-4 w-4" />}
          titleClassName="text-eve-accent"
          maxWidthClass="max-w-lg"
          panelClassName="border-eve-accent/60"
          bodyClassName="space-y-3 p-4 text-xs"
        >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-bold text-eve-text">{updatePrompt.title}</div>
                <div className="num-mono border border-eve-success/50 bg-eve-success/10 px-2 py-0.5 text-[11px] font-semibold text-eve-success">
                  v{updatePrompt.currentVersion} → {updatePrompt.version.startsWith('v') ? updatePrompt.version : `v${updatePrompt.version}`}
                </div>
              </div>
              <div className="text-[11px] text-eve-muted">
                Released {updatePrompt.date}
                {updatePrompt.fileSize ? ` • ${updatePrompt.fileSize}` : ''}
              </div>
              {updatePrompt.notes && (
                <SafeRichText
                  html={updatePrompt.notes}
                  className="max-h-40 overflow-y-auto whitespace-pre-wrap border border-eve-border bg-eve-bg/60 p-2.5 text-[11px] text-eve-text [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4"
                />
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      window.localStorage.setItem('nel:skipped-update-version', updatePrompt.version);
                      setUpdatePrompt(null);
                    }}
                    className="border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-muted hover:text-eve-text"
                  >
                    Skip This Version
                  </button>
                  <button
                    type="button"
                    onClick={() => setUpdatePrompt(null)}
                    className="border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-muted hover:text-eve-text"
                  >
                    Later
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void window.eveLens.app.openExternal('https://new-eden-lens.com')}
                    className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent hover:text-eve-accent"
                  >
                    <Globe className="h-3 w-3" />
                    Website
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void window.eveLens.app.openExternal(
                        sanitizeDownloadUrl(updatePrompt.downloadUrl, 'https://new-eden-lens.com')
                      );
                      setUpdatePrompt(null);
                    }}
                    className="inline-flex items-center gap-1 border border-eve-accent/70 bg-eve-accent-muted px-3 py-1 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                  >
                    <Download className="h-3 w-3" />
                    Download Installer
                  </button>
                </div>
              </div>
        </ModalShell>
      )}
      <CalendarReminderOverlay />
    </div>
  );
}

function hasBuiltInClearButton(input: HTMLInputElement, rect: DOMRect): boolean {
  if (input.hasAttribute('data-no-global-clear')) return true;
  const parent = input.parentElement;
  if (!parent) return false;
  const buttons = parent.querySelectorAll('button');
  for (const btn of buttons) {
    if (window.getComputedStyle(btn).position !== 'absolute') continue;
    const bRect = btn.getBoundingClientRect();
    if (
      bRect.width > 0 &&
      bRect.height > 0 &&
      bRect.left >= rect.right - 40 &&
      bRect.right <= rect.right + 4 &&
      bRect.bottom >= rect.top - 4 &&
      bRect.top <= rect.bottom + 4
    ) {
      return true;
    }
  }
  return false;
}

function GlobalInputClearOverlay() {
  const [targetRect, setTargetRect] = useState<{ top: number; left: number; height: number } | null>(null);
  const [activeInput, setActiveInput] = useState<HTMLInputElement | null>(null);

  useEffect(() => {
    let timerId: number | null = null;

    const update = () => {
      const el = document.activeElement;
      if (
        el instanceof HTMLInputElement &&
        (el.type === 'text' || el.type === 'search' || el.type === '') &&
        !el.readOnly &&
        !el.disabled &&
        el.value.length > 0
      ) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 40 && rect.height > 12 && !hasBuiltInClearButton(el, rect)) {
          setActiveInput(el);
          setTargetRect({ top: rect.top, left: rect.right - 20, height: rect.height });
          return;
        }
      }
      setActiveInput(null);
      setTargetRect(null);
    };

    const scheduleUpdate = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      const el = document.activeElement;
      const eligible =
        el instanceof HTMLInputElement &&
        (el.type === 'text' || el.type === 'search' || el.type === '') &&
        !el.readOnly &&
        !el.disabled &&
        el.value.length > 0;
      if (!eligible) {
        update();
        return;
      }
      timerId = window.setTimeout(() => {
        timerId = null;
        update();
      }, 0);
    };

    document.addEventListener('focusin', scheduleUpdate, true);
    document.addEventListener('focusout', scheduleUpdate, true);
    document.addEventListener('input', scheduleUpdate, true);
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      document.removeEventListener('focusin', scheduleUpdate, true);
      document.removeEventListener('focusout', scheduleUpdate, true);
      document.removeEventListener('input', scheduleUpdate, true);
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, []);

  if (!targetRect || !activeInput) return null;

  return (
    <button
      type="button"
      tabIndex={-1}
      title="Clear"
      onMouseDown={(e) => {
        e.preventDefault();
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
        if (setter) {
          setter.call(activeInput, '');
        } else {
          activeInput.value = '';
        }
        activeInput.dispatchEvent(new Event('input', { bubbles: true }));
        activeInput.focus();
      }}
      style={{
        position: 'fixed',
        top: targetRect.top + (targetRect.height - 16) / 2,
        left: targetRect.left,
        zIndex: 9999
      }}
      className="flex h-4 w-4 items-center justify-center rounded-full text-eve-muted hover:bg-eve-elevated hover:text-eve-text"
    >
      <X className="h-3 w-3" />
    </button>
  );
}

export default function App() {
  const isPopout =
    typeof window !== 'undefined' && window.location.search.includes('popout=1');

  return (
    <ThemeProvider>
      <AccountProvider>
        {isPopout ? (
          <PopoutOverlay />
        ) : (
          <ModuleProvider>
            <NavigationStateProvider>
              <ClipboardProvider>
                <LensWorkspace />
                <GlobalInputClearOverlay />
              </ClipboardProvider>
            </NavigationStateProvider>
          </ModuleProvider>
        )}
      </AccountProvider>
    </ThemeProvider>
  );
}

