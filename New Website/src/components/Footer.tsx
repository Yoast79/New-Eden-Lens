import { Github, MessageSquare } from 'lucide-react';
import { DISCORD_URL, GITHUB_URL, type PageId } from '../types/site';

export function Footer({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  return (
    <footer className="relative z-10 mt-16 border-t border-sky-400/20 bg-[#040612]/92 backdrop-blur-md">
      <div className="mx-auto grid max-w-7xl grid-cols-1 gap-8 px-4 py-10 text-xs text-slate-300 sm:px-6 md:grid-cols-3">
        <div className="space-y-3">
          <div className="flex items-center gap-2.5">
            <img src="/icon.png" alt="New Eden Lens" className="h-8 w-8 rounded-full border border-sky-400/40 p-0.5" />
            <span className="text-sm font-bold text-white">New Eden Lens</span>
          </div>
          <p className="leading-relaxed text-slate-400">
            Local-first EVE Online desktop companion. Built for pilots who want fast intel, accurate fitting,
            and clean industry &amp; farming tools.
          </p>
        </div>

        <div>
          <div className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">Sitemap</div>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['home', 'Home'],
                ['modules', 'Modules'],
                ['gallery', 'Gallery'],
                ['changelog', 'Changelog'],
                ['faq', 'FAQ'],
                ['help', 'Help & Tutorials']
              ] as Array<[PageId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate(id)}
                className="text-left text-slate-300 transition hover:text-sky-300"
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-purple-300">
            Community &amp; Legal
          </div>
          <div className="flex items-center gap-3">
            <a
              href={DISCORD_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-slate-200 hover:text-purple-300"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              Discord
            </a>
            <a
              href={GITHUB_URL}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-slate-200 hover:text-sky-300"
            >
              <Github className="h-3.5 w-3.5" />
              GitHub
            </a>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            EVE Online, the EVE logo, and all associated in-game assets, ships, and icons are the registered
            trademarks of Fenris Creations. Uses official EVE Online APIs in full compliance with third-party
            developer policies. Thera and Turnur wormhole connection data is provided courtesy of{' '}
            <a
              href="https://www.eve-scout.com/"
              target="_blank"
              rel="noreferrer"
              className="text-sky-300 hover:underline"
            >
              EVE-Scout / Signal Cartel
            </a>
            , who do an amazing job mapping and keeping them up to date almost 24/7.
          </p>
        </div>
      </div>
    </footer>
  );
}
