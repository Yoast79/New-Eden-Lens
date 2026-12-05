import { useEffect, useState } from 'react';
import { Download, Github, MessageSquare } from 'lucide-react';
import { DISCORD_URL, GITHUB_URL, type PageId } from '../types/site';

const NAV_ITEMS: Array<{ id: PageId; label: string }> = [
  { id: 'home', label: 'Home' },
  { id: 'modules', label: 'Modules' },
  { id: 'gallery', label: 'Gallery' },
  { id: 'changelog', label: 'Download' },
  { id: 'faq', label: 'FAQ' },
  { id: 'help', label: 'Help & Tutorials' }
];

export function Navbar({
  page,
  onNavigate
}: {
  page: PageId;
  onNavigate: (p: PageId) => void;
}) {
  const [latestVersion, setLatestVersion] = useState<string | null>(null);

  useEffect(() => {
    void fetch('/api/releases')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.releases) ? data.releases : [];
        if (list[0]?.version) {
          setLatestVersion(String(list[0].version));
        }
      })
      .catch(() => undefined);
  }, []);
  return (
    <header className="fixed inset-x-0 top-0 z-40 border-b border-sky-400/20 bg-[#050816]/88 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center gap-2.5 text-left"
        >
          <img
            src="/icon.png"
            alt="New Eden Lens"
            className="h-9 w-9 rounded-full border border-sky-400/40 bg-[#070b1d] p-0.5 shadow-[0_0_15px_rgba(56,189,248,0.28)]"
          />
          <div>
            <div className="text-sm font-bold tracking-wide text-white">New Eden Lens</div>
            <div className="text-[10px] font-medium uppercase tracking-widest text-purple-300">
              EVE Online Companion
            </div>
          </div>
        </button>

        <nav className="hidden items-center gap-1 md:flex">
          {NAV_ITEMS.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
                  active
                    ? 'bg-gradient-to-r from-sky-500/25 to-purple-500/25 text-white ring-1 ring-sky-400/50 shadow-[0_0_16px_rgba(56,189,248,0.2)]'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={DISCORD_URL}
            target="_blank"
            rel="noreferrer"
            title="Join Discord"
            className="inline-flex items-center gap-1.5 rounded-lg border border-purple-400/35 bg-purple-500/15 px-2.5 py-1.5 text-xs font-semibold text-purple-200 transition hover:border-purple-400 hover:bg-purple-500/25"
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Discord</span>
          </a>
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noreferrer"
            title="GitHub Repository"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600/60 bg-slate-800/60 px-2.5 py-1.5 text-xs font-semibold text-slate-200 transition hover:border-sky-400/60 hover:text-white"
          >
            <Github className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">GitHub</span>
          </a>
          <a
            href="/api/download"
            className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-sky-500 to-purple-600 px-3 py-1.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(56,189,248,0.35)] transition hover:brightness-110"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Download{latestVersion ? ` ${latestVersion}` : ''}</span>
          </a>
        </div>
      </div>

      {/* Mobile Nav */}
      <div className="flex items-center gap-1 overflow-x-auto border-t border-slate-800/80 px-3 py-1.5 md:hidden">
        {NAV_ITEMS.map((item) => {
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                active ? 'bg-sky-500/25 text-sky-200 ring-1 ring-sky-400/40' : 'text-slate-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </header>
  );
}
