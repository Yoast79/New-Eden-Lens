import { useEffect, useState } from 'react';
import { BookOpen, Bug, Download, Globe, Lightbulb, MessageSquare, ShieldCheck, X } from 'lucide-react';
import { MODULE_REGISTRY } from '@/modules/registry';
import { sanitizeDownloadUrl } from '@shared/utils/urlValidation';
import { MODULE_HELP } from './ModuleHelpModal';
import { checkLatestVersion } from '../utils/versionCheck';

export const APP_VERSION = 'v0.9.3';

export function HelpModal({ onClose }: { onClose: () => void }) {
  const [activeTab, setActiveTab] = useState<'walkthroughs' | 'disclaimers'>('walkthroughs');
  const [selectedId, setSelectedId] = useState(MODULE_REGISTRY[0]?.id ?? 'item-evaluator');
  const [feedbackNotice, setFeedbackNotice] = useState<{ ok: boolean; msg: string } | null>(null);
  const [feedbackKind, setFeedbackKind] = useState<'bug' | 'feature' | null>(null);
  const [fbTitle, setFbTitle] = useState('');
  const [fbContact, setFbContact] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbIncludeLogs, setFbIncludeLogs] = useState(true);
  const [fbSending, setFbSending] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<{
    hasUpdate: boolean;
    latestVersion: string | null;
    downloadUrl: string;
  } | null>(null);

  useEffect(() => {
    void checkLatestVersion().then(setUpdateInfo);
  }, []);

  const selectedMod = MODULE_REGISTRY.find((m) => m.id === selectedId);
  const helpEntry = MODULE_HELP[selectedId];
  const steps = helpEntry?.steps ?? [];

  const handleOpenFeedback = (kind: 'bug' | 'feature') => {
    setFeedbackKind((prev) => (prev === kind ? null : kind));
    setFeedbackNotice(null);
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackKind || fbSending) return;
    setFbSending(true);
    setFeedbackNotice(null);
    try {
      const res = await window.eveLens.app.submitFeedback({
        kind: feedbackKind,
        title: fbTitle,
        message: fbMessage,
        contact: fbContact || undefined,
        includeLogs: feedbackKind === 'bug' ? fbIncludeLogs : false
      });
      if (res.ok) {
        setFeedbackNotice({
          ok: true,
          msg: `${feedbackKind === 'bug' ? 'Bug report' : 'Feature request'} sent! Thank you for helping improve New Eden Lens.`
        });
        setFbTitle('');
        setFbMessage('');
        setFeedbackKind(null);
      } else {
        setFeedbackNotice({ ok: false, msg: res.error ?? 'Failed to send feedback.' });
      }
    } catch {
      setFeedbackNotice({ ok: false, msg: 'Failed to send feedback.' });
    } finally {
      setFbSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="photon-panel flex max-h-[88vh] w-full max-w-3xl flex-col shadow-2xl">
        <div className="photon-header flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-eve-accent" />
            <span className="text-xs font-semibold uppercase tracking-wider">
              Help &amp; Walkthroughs
            </span>
            <span className="num-mono border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-accent">
              {APP_VERSION}
            </span>
          </div>
          <button type="button" onClick={onClose} className="text-eve-muted hover:text-eve-text">
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Top Tab Bar + Community Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel/70 px-4 py-2">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('walkthroughs')}
              className={`border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
                activeTab === 'walkthroughs'
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              Module Walkthroughs
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('disclaimers')}
              className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold uppercase tracking-wider ${
                activeTab === 'disclaimers'
                  ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Disclaimers
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {updateInfo?.hasUpdate && (
              <button
                type="button"
                onClick={() =>
                  void window.eveLens.app.openExternal(
                    sanitizeDownloadUrl(updateInfo.downloadUrl, 'https://new-eden-lens.com')
                  )
                }
                className="inline-flex items-center gap-1 border border-emerald-400/60 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/30"
              >
                <Download className="h-3 w-3" />
                Download New Version ({updateInfo.latestVersion})
              </button>
            )}
            <button
              type="button"
              onClick={() => void window.eveLens.app.openExternal('https://new-eden-lens.com')}
              className="inline-flex items-center gap-1 border border-sky-400/50 bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25"
            >
              <Globe className="h-3 w-3" />
              Website
            </button>
            <button
              type="button"
              onClick={() =>
                void window.eveLens.app.openExternal('https://discord.gg/tWM8wSJrfM')
              }
              className="inline-flex items-center gap-1 border border-indigo-400/50 bg-indigo-500/15 px-2.5 py-1 text-[11px] font-semibold text-indigo-300 hover:bg-indigo-500/25"
            >
              <MessageSquare className="h-3 w-3" />
              Join Discord
            </button>
            <button
              type="button"
              onClick={() => handleOpenFeedback('bug')}
              className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] ${
                feedbackKind === 'bug'
                  ? 'border-eve-danger/70 bg-eve-danger/15 font-semibold text-eve-danger'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:border-eve-danger/50 hover:text-eve-danger'
              }`}
            >
              <Bug className="h-3 w-3" />
              Bug Reports
            </button>
            <button
              type="button"
              onClick={() => handleOpenFeedback('feature')}
              className={`inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] ${
                feedbackKind === 'feature'
                  ? 'border-eve-accent/70 bg-eve-accent-muted font-semibold text-eve-accent'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:border-eve-accent/50 hover:text-eve-accent'
              }`}
            >
              <Lightbulb className="h-3 w-3" />
              Feature Requests
            </button>
            <button
              type="button"
              onClick={() => void window.eveLens.app.openExternal('https://new-eden-lens.com/#contact')}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-muted hover:border-eve-accent/50 hover:text-eve-accent"
            >
              <MessageSquare className="h-3 w-3" />
              Send Message
            </button>
          </div>
        </div>

        {feedbackNotice && (
          <div
            className={`flex items-center justify-between border-b px-4 py-1.5 text-[11px] ${
              feedbackNotice.ok
                ? 'border-eve-success/40 bg-eve-success/10 text-eve-success'
                : 'border-eve-danger/40 bg-eve-danger/10 text-eve-danger'
            }`}
          >
            <span>{feedbackNotice.msg}</span>
            <button type="button" onClick={() => setFeedbackNotice(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {feedbackKind && (
          <form
            onSubmit={(e) => void handleSubmitFeedback(e)}
            className="space-y-2.5 border-b border-eve-border bg-eve-bg/80 px-4 py-3 text-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-semibold uppercase tracking-wider text-eve-accent">
                {feedbackKind === 'bug' ? 'Submit Bug Report' : 'Submit Feature Request'}
              </span>
              <button
                type="button"
                onClick={() => setFeedbackKind(null)}
                className="text-[11px] text-eve-muted hover:text-eve-text"
              >
                Cancel
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="text"
                required
                value={fbTitle}
                onChange={(e) => setFbTitle(e.target.value)}
                placeholder={feedbackKind === 'bug' ? 'Short summary of the bug *' : 'Feature title *'}
                className="border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
              <input
                type="text"
                value={fbContact}
                onChange={(e) => setFbContact(e.target.value)}
                placeholder="Pilot name or Discord handle (optional)"
                className="border border-eve-border bg-eve-panel px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
              />
            </div>
            <textarea
              rows={3}
              required
              value={fbMessage}
              onChange={(e) => setFbMessage(e.target.value)}
              placeholder={
                feedbackKind === 'bug'
                  ? 'Describe what happened and how to reproduce it... *'
                  : 'Describe your idea and how it would help you... *'
              }
              className="w-full border border-eve-border bg-eve-panel p-2.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {feedbackKind === 'bug' ? (
                <label className="inline-flex items-center gap-1.5 text-[11px] text-eve-muted">
                  <input
                    type="checkbox"
                    checked={fbIncludeLogs}
                    onChange={(e) => setFbIncludeLogs(e.target.checked)}
                  />
                  Attach local error log (<code>new-eden-lens-errors.log</code>)
                </label>
              ) : (
                <span className="text-[11px] text-eve-muted">
                  Sent directly to the Feature Requests channel.
                </span>
              )}
              <button
                type="submit"
                disabled={fbSending}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
              >
                {fbSending ? 'Sending...' : 'Send Report'}
              </button>
            </div>
          </form>
        )}

        {activeTab === 'walkthroughs' ? (
          <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
            {/* Module Selector */}
            <div className="divide-y divide-eve-border/50 overflow-y-auto border-r border-eve-border bg-eve-bg/50 md:col-span-4">
              {MODULE_REGISTRY.map((mod) => {
                const Icon = mod.icon;
                const active = mod.id === selectedId;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => setSelectedId(mod.id)}
                    className={`flex w-full items-center gap-2.5 px-3 py-2 text-left text-xs ${
                      active
                        ? 'bg-eve-accent-muted text-eve-accent'
                        : 'text-eve-text hover:bg-eve-elevated'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{mod.name}</span>
                  </button>
                );
              })}
            </div>

            {/* Tutorial Content */}
            <div className="overflow-y-auto p-4 md:col-span-8">
              <div className="space-y-3">
                <div>
                  <div className="text-sm font-bold text-eve-text">{selectedMod?.name}</div>
                  <p className="mt-1 text-xs text-eve-muted">
                    {helpEntry?.summary ?? selectedMod?.description}
                  </p>
                </div>

                <div className="border border-eve-border bg-eve-bg/60 p-3">
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                    Required ESI Scopes
                  </div>
                  {selectedMod && selectedMod.requiredEsiScopes.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedMod.requiredEsiScopes.map((scope) => (
                        <code
                          key={scope}
                          className="border border-eve-border bg-eve-panel px-2 py-0.5 text-[10px] text-eve-text"
                        >
                          {scope}
                        </code>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-eve-muted">
                      No mandatory ESI scopes required (works with public data; optional character scopes may enhance features).
                    </p>
                  )}
                </div>

                <div className="border border-eve-border bg-eve-bg/60 p-3">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                    Quick Walkthrough
                  </div>
                  <ol className="list-decimal space-y-2 pl-4 text-xs text-eve-text">
                    {steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
            <div className="space-y-2 border border-eve-border bg-eve-bg/60 p-4">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
                <ShieldCheck className="h-4 w-4" />
                Privacy &amp; Local-First Guarantee
              </div>
              <p className="leading-relaxed text-eve-text">
                Nothing is shared with any 3rd party analytics or tracking backend - all EVE SSO tokens, character data, SDE tables, routes, and fittings stay locally on your device in SQLite.
              </p>
              <p className="leading-relaxed text-eve-muted">
                Outbound network requests go only to official EVE Online services (ESI &amp; Image Server) and public community data feeds you explicitly enable (such as public killstreams, Fuzzwork SDE downloads, or public wormhole/signature APIs).
              </p>
            </div>

            <div className="space-y-2 border border-eve-border bg-eve-bg/60 p-4 text-eve-muted">
              <div className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                Trademarks &amp; Data Attribution
              </div>
              <p>• New Eden Lens is an independent passion project made by an EVE Online player.</p>
              <p>• EVE Online and all associated logos, ships, items, and icons are trademarks of Fenris Creations.</p>
              <p>
                • All Thera / Turnur wormhole connections are maintained by{' '}
                <button
                  type="button"
                  onClick={() => void window.eveLens.app.openExternal('https://www.eve-scout.com/')}
                  className="text-eve-accent underline hover:text-eve-text"
                >
                  EVE-Scout (https://www.eve-scout.com/)
                </button>
                .
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
