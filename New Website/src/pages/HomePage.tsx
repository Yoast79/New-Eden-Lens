import { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Github,
  Heart,
  MessageSquare,
  Send,
  ShieldCheck,
  Sparkles
} from 'lucide-react';
import { DISCORD_URL, GITHUB_URL, MODULE_LABELS, REFERRAL_URL, type PageId } from '../types/site';

const MODULE_SUMMARIES: Record<string, string> = {
  'tactical-map': '2.5D, 3D & Flat maps with Pochven triangle, Cyno Range Map, Route Planner, GPS & Wormholes.',
  'local-intel': 'Instant Local & D-Scan parser with ship classes, killboard danger, and corp/alliance standings.',
  'intel-tracker': 'Background chatlog watcher with custom sound alerts and live tactical map system pings.',
  killboard: 'Real-time zKillboard stream filtered by your tracker groups plus fuzzy entity lookup.',
  standings: 'Manage personal, corp, alliance, and custom in-app standings synced across all intel tools.',
  'skill-planner': 'Live training queues, Skill Injector calculator, and SP farmer profitability tracking.',
  'market-tracker': 'Multi-hub item appraisals, 60-day price history, undercut order alerts, and LP conversions.',
  'pilot-analytics': 'Net worth history, jump clones, implants, and all-pilot overview grouped by account.',
  mail: 'Unified EVE Mail inbox across all registered pilots with labels and reply support.',
  calendar: 'Track personal, corporation, alliance, and EVE Online events with RSVP support.',
  'assets-browser': 'Search ships, modules, and containers across all stations and Upwell structures.',
  'structure-timers': 'Corp structure fuel countdowns, reinforcement timers, and manual war-target timers.',
  'ship-fitter': 'EVE-accurate Hardware tree, Hull Restrictions, drag/swap slots, and full ship stat simulation.',
  'fleet-planner': 'Organize doctrine ship fits into fleet compositions with assigned pilot roles.',
  'industry-calculator': 'Manufacturing, reactions, and invention BOMs with craft-vs-buy and multibuy export.',
  'planetary-interaction': 'Monitor colony extractors, storage capacity, and factory timers across your alts.',
  'farming-tracker': 'Track Ratting, Missions, Abyssals, and Incursions with ISK/hr, PLEX goal & Top 5 Loot.',
  'mining-tracker': 'Mining ledger with raw vs compressed vs reprocessed mineral values and fleet payout splits.'
};

const SHOWCASE_MODULES = MODULE_LABELS.filter((m) => m.id !== 'general');

const GLANCE_POOL = [
  { value: '5,200+', label: 'Stations & Systems', color: 'text-white' },
  { value: 'Ship Fitter', label: 'Live Stat Simulation', color: 'text-sky-300' },
  { value: 'Overlay', label: 'Farming & Intel HUD', color: 'text-purple-300' },
  { value: 'Encrypted', label: 'Local Account Login', color: 'text-emerald-300' },
  { value: '2.5D / 3D', label: 'Tactical Star Maps', color: 'text-sky-300' },
  { value: 'Chatlogs', label: 'Live Sound Alerts', color: 'text-amber-300' },
  { value: '5 Hubs', label: 'Market & LP Appraisals', color: 'text-emerald-300' },
  { value: 'Industry', label: 'Craft vs Buy Planner', color: 'text-purple-300' },
  { value: 'zKillboard', label: 'Live Killstream', color: 'text-rose-300' },
  { value: '18 Tools', label: 'All In One App', color: 'text-white' }
];

export function HomePage({
  onNavigate,
  onSelectModule
}: {
  onNavigate: (p: PageId) => void;
  onSelectModule: (id: string) => void;
}) {
  const [activeIdx, setActiveIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [glanceIndices, setGlanceIndices] = useState<number[]>([0, 1, 2, 3]);

  useEffect(() => {
    const t = setInterval(() => {
      setGlanceIndices((prev) => {
        const slot = Math.floor(Math.random() * 4);
        const used = new Set(prev);
        const candidates = GLANCE_POOL.map((_, i) => i).filter((i) => !used.has(i));
        if (candidates.length === 0) return prev;
        const pick = candidates[Math.floor(Math.random() * candidates.length)]!;
        const next = [...prev];
        next[slot] = pick;
        return next;
      });
    }, 5000);
    return () => clearInterval(t);
  }, []);

  // Contact form + 2nd-message 120s slow-mode
  const [latestRelease, setLatestRelease] = useState<{
    version: string;
    title: string;
    date: string;
    fileSize?: string;
    virusTotalUrl?: string;
  } | null>(null);

  useEffect(() => {
    void fetch('/api/releases')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.releases) ? data.releases : [];
        if (list[0]) {
          setLatestRelease(list[0]);
        }
      })
      .catch(() => undefined);
  }, []);
  const [category, setCategory] = useState<'general' | 'bug' | 'feature'>('general');
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);
  const [cooldownLeft, setCooldownLeft] = useState(0);

  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => {
      setActiveIdx((i) => (i + 1) % SHOWCASE_MODULES.length);
    }, 6500);
    return () => clearInterval(t);
  }, [paused]);

  useEffect(() => {
    const tick = () => {
      const until = Number(localStorage.getItem('nel:contactCooldownUntil') || 0);
      const rem = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      setCooldownLeft(rem);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, []);

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending || cooldownLeft > 0) return;
    setSending(true);
    setStatus(null);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, name, contact, message })
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setStatus({ ok: false, msg: data.error || 'Failed to send message.' });
      } else {
        const now = Date.now();
        const windowStart = Number(localStorage.getItem('nel:contactWindowStart') || 0);
        const expired = !windowStart || now - windowStart >= 15 * 60 * 1000;
        const prevCount = expired ? 0 : Number(localStorage.getItem('nel:contactSentCount') || 0);
        const sentCount = prevCount + 1;
        if (expired) localStorage.setItem('nel:contactWindowStart', String(now));
        localStorage.setItem('nel:contactSentCount', String(sentCount));
        if (sentCount >= 2) {
          localStorage.setItem('nel:contactCooldownUntil', String(now + 120_000));
          setCooldownLeft(120);
        }
        setMessage('');
        setStatus({ ok: true, msg: 'Message sent to Discord!' });
      }
    } catch {
      setStatus({ ok: false, msg: 'Network error sending message.' });
    } finally {
      setSending(false);
    }
  };

  const currentMod = SHOWCASE_MODULES[activeIdx]!;

  return (
    <div className="space-y-14">
      {/* 1. Hero Section */}
      <section className="nel-glass-neon relative overflow-hidden rounded-2xl p-8 sm:p-12">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-sky-400/35 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-widest text-sky-300">
              <Sparkles className="h-3.5 w-3.5" />
              Local-First Windows Companion • {latestRelease?.version ?? 'v0.8.6'}
            </div>
            <h1 className="text-3xl font-extrabold leading-tight tracking-tight text-white sm:text-5xl">
              Every tool you need in{' '}
              <span className="bg-gradient-to-r from-sky-300 via-cyan-200 to-purple-300 bg-clip-text text-transparent">
                New Eden
              </span>
              , in one fast desktop app.
            </h1>
            <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
              New Eden Lens brings together 2.5D, 3D &amp; Flat tactical maps, live chatlog intel, zKillboard
              streams, an EVE-accurate Ship Fitter, Industry &amp; PI calculators, and an always-on-top
              Popout Overlay, with your account tokens encrypted locally on your PC.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <a
                href="/api/download"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-purple-600 px-5 py-3 text-sm font-bold text-white shadow-[0_0_24px_rgba(56,189,248,0.35)] transition hover:brightness-110"
              >
                <Download className="h-4 w-4" />
                Download for Windows{latestRelease?.version ? ` (${latestRelease.version})` : ''}
              </a>
              <a
                href={DISCORD_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-purple-400/40 bg-purple-500/15 px-4 py-3 text-sm font-semibold text-purple-200 transition hover:border-purple-400 hover:bg-purple-500/25"
              >
                <MessageSquare className="h-4 w-4" />
                Join Discord
              </a>
              <a
                href={GITHUB_URL}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 rounded-xl border border-slate-600/70 bg-slate-900/70 px-4 py-3 text-sm font-semibold text-slate-200 transition hover:border-sky-400/60 hover:text-white"
              >
                <Github className="h-4 w-4" />
                GitHub
              </a>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="rounded-xl border border-sky-400/30 bg-[#070b1a]/90 p-5 shadow-2xl">
              <div className="mb-3 flex items-center justify-between border-b border-slate-800 pb-2 text-xs">
                <span className="font-bold uppercase tracking-wider text-sky-300">At a Glance</span>
                <span className="font-mono text-[11px] text-purple-300">18 Modules</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                {glanceIndices.map((poolIdx, slotIdx) => {
                  const card = GLANCE_POOL[poolIdx]!;
                  return (
                    <div
                      key={`${slotIdx}-${poolIdx}`}
                      className="rounded-lg border border-slate-800 bg-[#0b1128] p-3 transition-all duration-500"
                    >
                      <div className={`font-mono text-lg font-bold ${card.color}`}>{card.value}</div>
                      <div className="text-slate-400">{card.label}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Download Section */}
      <section className="nel-glass-neon rounded-2xl p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
              Latest Release {latestRelease?.version ? `• ${latestRelease.version}` : ''}
              {latestRelease?.fileSize ? ` (${latestRelease.fileSize})` : ''}
            </div>
            <h2 className="text-xl font-extrabold text-white">
              Download New Eden Lens
            </h2>
            <p className="text-xs text-slate-300">
              {latestRelease?.title || 'Windows x64 Installer — Local-first EVE Online companion.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href="/api/download"
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-purple-600 px-4 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(56,189,248,0.3)] transition hover:brightness-110"
            >
              <Download className="h-4 w-4" />
              Download {latestRelease?.version ?? ''}
            </a>
            {latestRelease?.virusTotalUrl && (
              <a
                href={latestRelease.virusTotalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
              >
                <ShieldCheck className="h-4 w-4" />
                VirusTotal
              </a>
            )}
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-600/70 bg-slate-900/70 px-3.5 py-2.5 text-xs font-semibold text-slate-200 hover:border-sky-400/60 hover:text-white"
            >
              <Github className="h-4 w-4" />
              GitHub
            </a>
            <button
              type="button"
              onClick={() => onNavigate('changelog')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-purple-400/40 bg-purple-500/15 px-3.5 py-2.5 text-xs font-semibold text-purple-200 hover:bg-purple-500/25"
            >
              <FileText className="h-4 w-4" />
              Patch Notes
            </button>
          </div>
        </div>
      </section>

      {/* 2. Lightbox-Like Scrolling Module Info Window */}
      <section
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className="nel-glass rounded-2xl p-6 sm:p-8"
      >
        <div className="mb-4 flex items-center justify-between">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
              Module Spotlight
            </div>
            <h2 className="text-xl font-bold text-white">Explore Integrated Modules</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveIdx((i) => (i - 1 + SHOWCASE_MODULES.length) % SHOWCASE_MODULES.length)}
              className="rounded-lg border border-slate-700 bg-slate-900/80 p-2 text-slate-300 hover:border-sky-400 hover:text-white"
              title="Previous module"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveIdx((i) => (i + 1) % SHOWCASE_MODULES.length)}
              className="rounded-lg border border-slate-700 bg-slate-900/80 p-2 text-slate-300 hover:border-sky-400 hover:text-white"
              title="Next module"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            onSelectModule(currentMod.id);
            onNavigate('modules');
          }}
          className="group flex w-full flex-col items-start justify-between gap-4 rounded-xl border border-sky-400/30 bg-gradient-to-r from-[#090f26] to-[#130d2a] p-6 text-left transition hover:border-sky-400/70 sm:flex-row sm:items-center"
        >
          <div className="space-y-1.5">
            <div className="text-xs font-mono text-sky-300">
              {activeIdx + 1} / {SHOWCASE_MODULES.length}
            </div>
            <h3 className="text-lg font-bold text-white group-hover:text-sky-300">{currentMod.label}</h3>
            <p className="max-w-2xl text-sm text-slate-300">{MODULE_SUMMARIES[currentMod.id]}</p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 group-hover:bg-sky-500/25">
            View Module Details
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </button>
      </section>

      {/* 3. 1 Million Free Skillpoints & In-Game Donations */}
      <section className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="nel-glass flex flex-col justify-between rounded-2xl p-6">
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
              New or Returning Pilot?
            </div>
            <h3 className="text-lg font-bold text-white">Claim 1,000,000 Free Skill Points</h3>
            <p className="text-sm text-slate-300">
              Start your EVE Online journey (or a new alt) with 1,000,000 bonus Skill Points using the
              official recruitment link.
            </p>
          </div>
          <div className="pt-4">
            <a
              href={REFERRAL_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2.5 text-xs font-bold text-sky-200 transition hover:bg-sky-500/25"
            >
              Claim 1M Skill Points
              <ArrowRight className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>

        <div className="nel-glass flex flex-col justify-between rounded-2xl p-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest text-purple-300">
              <Heart className="h-3.5 w-3.5" />
              Support Development
            </div>
            <h3 className="text-lg font-bold text-white">In-Game ISK Donations</h3>
            <p className="text-sm text-slate-300">
              New Eden Lens is completely free. If it saves you time or ships in New Eden, in-game ISK
              donations are always appreciated!
            </p>
          </div>
          <div className="mt-4 rounded-xl border border-purple-400/30 bg-[#080d20] px-4 py-3 text-xs">
            <span className="text-slate-400">Send ISK in-game to corporation: </span>
            <strong className="font-mono text-purple-200">New-Eden Lens [NELNS]</strong>
          </div>
        </div>
      </section>

      {/* 4. Contact Form (Bottom of Landing Page) */}
      <section className="nel-glass-neon rounded-2xl p-6 sm:p-8">
        <div className="mb-5">
          <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">Direct to Discord</div>
          <h2 className="text-xl font-bold text-white">Contact, Bug Reports &amp; Feature Requests</h2>
        </div>

        <form onSubmit={(e) => void handleContactSubmit(e)} className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['general', 'General Message'],
                ['bug', 'Bug Report'],
                ['feature', 'Feature Request']
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  category === id
                    ? 'border-sky-400 bg-sky-500/20 text-white'
                    : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Pilot Name / Alias (optional)"
              className="rounded-xl border border-slate-700 bg-[#070b1a] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400"
            />
            <input
              type="text"
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              placeholder="Discord @handle or Email (optional)"
              className="rounded-xl border border-slate-700 bg-[#070b1a] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400"
            />
          </div>

          <textarea
            rows={4}
            required
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Write your message, bug details, or feature idea..."
            className="w-full rounded-xl border border-slate-700 bg-[#070b1a] px-3.5 py-2.5 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-400"
          />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="submit"
              disabled={sending || cooldownLeft > 0}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-purple-600 px-5 py-2.5 text-xs font-bold text-white transition hover:brightness-110 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {sending
                ? 'Sending...'
                : cooldownLeft > 0
                  ? `Slow-mode (${cooldownLeft}s)`
                  : 'Send to Discord'}
            </button>
            {status && (
              <span className={`text-xs font-medium ${status.ok ? 'text-emerald-300' : 'text-rose-300'}`}>
                {status.msg}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
