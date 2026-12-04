import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

const FAQ_ITEMS = [
  {
    q: 'Does this violate the EVE Online Terms of Service (ToS)?',
    a: 'No. New Eden Lens only uses official EVE Online login and game data APIs, plus standard read-only access to the chatlog text files that the EVE client writes to your Documents folder. It never reads game memory, never modifies game files, and never automates gameplay.'
  },
  {
    q: 'Does this send any illegal things to my game, like keystrokes, clicks, or macros?',
    a: 'No. New Eden Lens never sends keystrokes, mouse clicks, macros, or input commands to your EVE Online client. The only actions it can trigger are official API requests you explicitly click (such as setting an in-game autopilot destination or sending an EVE Mail).'
  },
  {
    q: 'How much space will it take on my hard drive?',
    a: 'The installer is around 120 MB. Once installed and after importing the local EVE item and map database, the app uses roughly 450 to 550 MB of disk space in total.'
  },
  {
    q: 'Is my EVE Online account login safe?',
    a: 'Yes. You sign in directly on the official EVE Online website. New Eden Lens never sees or stores your username or password, and your login tokens are encrypted locally on your own Windows PC.'
  },
  {
    q: 'Why does Windows SmartScreen or VirusTotal sometimes flag the installer?',
    a: 'The installer is currently unsigned (it does not have a paid EV code-signing certificate yet). Unsigned desktop installers commonly trigger generic "unknown publisher" SmartScreen prompts or 1 to 2 machine-learning heuristics on VirusTotal.'
  },
  {
    q: 'Does New Eden Lens work if I play with multiple accounts and alts?',
    a: 'Yes. You can connect as many EVE accounts and characters as you want, group them by account, view all pilots together in Statistics, read all EVE Mail in one inbox, and search Assets across every character at once.'
  }
];

export function FaqPage() {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  return (
    <div className="space-y-6">
      <div className="nel-glass-neon rounded-2xl p-6">
        <div className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
          Frequently Asked Questions
        </div>
        <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">FAQ</h1>
        <p className="mt-2 text-sm text-slate-300">
          Clear, honest answers about safety, rules, disk space, and how New Eden Lens works.
        </p>
      </div>

      <div className="space-y-3">
        {FAQ_ITEMS.map((item, idx) => {
          const isOpen = openIdx === idx;
          return (
            <div key={item.q} className="nel-glass overflow-hidden rounded-2xl">
              <button
                type="button"
                onClick={() => setOpenIdx(isOpen ? null : idx)}
                className="flex w-full items-center justify-between gap-4 px-6 py-4 text-left transition hover:bg-white/5"
              >
                <span className="text-sm font-bold text-white sm:text-base">{item.q}</span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-sky-300 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                />
              </button>
              {isOpen && (
                <div className="border-t border-slate-800/80 px-6 py-4 text-sm leading-relaxed text-slate-300">
                  {item.a}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
