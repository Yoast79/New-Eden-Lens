import { useEffect, useState } from 'react';
import { ArrowRight, Image as ImageIcon } from 'lucide-react';
import { MODULE_LABELS, type PageId } from '../types/site';

export interface PreviewItem {
  id: string;
  title: string;
  description: string;
  label?: string;
  destination?: string;
  badge?: string;
  imageUrl?: string;
}

const MODULE_DETAILS: Record<string, { headline: string; body: string[] }> = {
  'tactical-map': {
    headline: 'Explore New Eden in 2D, 2.5D, and 3D Views + Agent Finder',
    body: [
      'Switch between the reworked in-game-style 2D map, 2.5D cluster view, and full 3D star map. Toggle live Jumps, Ship Kills, Pod Kills, NPC Kills, Ice Belts, Incursions, Chatlog Alerts, Fleet Members, and My Characters directly from the dual toolbar.',
      'Plan shortest, safest, or custom routes with live GPS tracking, check Thera and Turnur wormhole connections, calculate capital Cyno jump ranges, browse 5,200+ NPC stations, search 10,800+ reachable NPC mission agents (including Epic Arcs, Story Line, Cosmos, Data Centers & Locator agents) in the Agent Finder, or follow the New Eden Sightseeing Tour.'
    ]
  },
  'intel-hub': {
    headline: 'Unified Intel Hub (Local, Chatlog, Killboard & Standings)',
    body: [
      'All four intel modules are now consolidated under one Intel sidebar item with instant tabs: Local & D-Scan, Live Chatlog Intel, Killboard (with global alert sounds across any tab), and Standings.',
      'View Player, Corporation, Alliance, NPC (with color-coded Corporation and Faction hierarchy pills), and In-App standings in one place.'
    ]
  },
  'local-intel': {
    headline: 'Instant Local Chat & D-Scan Threat Breakdown',
    body: [
      'Copy pilots from Local chat in-game and paste them to immediately see corporations, alliances, standings, and recent killboard danger.',
      'Paste any Directional Scan to group nearby ships into clear classes like Capitals, Recon, Logistics, Tackle, Subcapitals, Mining, and Haulers.'
    ]
  },
  'intel-tracker': {
    headline: 'Background Chatlog Watcher & Sound Alerts',
    body: [
      'Watches your EVE Online chatlog folder in real time and plays custom sound alerts when hostiles, keywords, or nearby systems are called out.',
      'Mentioned systems automatically blink on the Tactical Map and show warnings in the Route Planner.'
    ]
  },
  killboard: {
    headline: 'Live Killstream & Killboard Lookup',
    body: [
      'Watch kills happen across New Eden in real time, filtered by your saved tracker groups, or search any pilot, corporation, alliance, ship, or solar system.'
    ]
  },
  standings: {
    headline: 'Personal, Corp, Alliance & Custom Standings',
    body: [
      'View all your in-game standings alongside custom in-app notes and standings. Changes sync straight into Local & D-Scan Intel.'
    ]
  },
  'skill-planner': {
    headline: 'Training Queues, Skill Injectors & SP Farming',
    body: [
      'Track active training queues across all pilots with live countdowns, calculate how many Skill Injectors are needed for any ship or EFT fit, and monitor SP farmer profitability.'
    ]
  },
  'market-tracker': {
    headline: 'Appraisals, 60-Day History, Orders & LP Store',
    body: [
      'Paste cargo or contracts for instant Jita, Amarr, Dodixie, Rens, and Hek buy/sell/split appraisals, inspect 60-day price and volume charts, flag undercut orders, and compare NPC LP store ISK-per-LP offers.'
    ]
  },
  'pilot-analytics': {
    headline: 'Net Worth, Clones, Implants & All-Pilot Overview',
    body: [
      'Track wallet and asset value history, inspect jump clones and implants, review corporation/alliance details, and view all your accounts and pilots in one overview.'
    ]
  },
  mail: {
    headline: 'Unified EVE Mail Inbox',
    body: [
      'Read, reply to, compose, and organize EVE Mail across one or all registered characters without switching clients.'
    ]
  },
  calendar: {
    headline: 'Fleet Ops & In-Game Event Calendar',
    body: [
      'Sync personal, corporation, alliance, and official EVE Online events in EVE Time (UTC) so you never miss a fleet op.'
    ]
  },
  'assets-browser': {
    headline: 'Find Anything Across Stations & Structures',
    body: [
      'Search ships, modules (including fitted modules inside ships), blueprints, and containers across all your characters, stations, and Upwell structures, with estimated values and one-click autopilot routing.'
    ]
  },
  'structure-timers': {
    headline: 'Fuel Countdowns & Reinforcement Timers',
    body: [
      'Monitor corporation Upwell structure fuel levels alongside manual timers for hostile structures.'
    ]
  },
  'ship-fitter': {
    headline: 'EVE-Accurate Ship Fitter & Stat Simulator',
    body: [
      'Import EFT fits or sync saved fittings from EVE. Browse the full Hardware tree with Hull Restrictions, toggle active or passive modules to see exact stat differences, and use the built-in comparison tool to see minor changes between fits.'
    ]
  },
  'fleet-planner': {
    headline: 'Doctrine & Fleet Composition Planner',
    body: [
      'Group saved ship fits into doctrine fleet compositions and assign clear pilot roles like FC, Mainline DPS, Logistics, Tackle, EWAR, and Boosts.'
    ]
  },
  'industry-calculator': {
    headline: 'Manufacturing, Reactions & Invention Planner',
    body: [
      'Calculate full bills of materials with ME/TE, structure rigs, system cost indices, and craft-vs-buy decisions, plus copy Multibuy lists straight into EVE.'
    ]
  },
  'planetary-interaction': {
    headline: 'Planetary Interactions Colony Monitor',
    body: [
      'Keep track of extractor head timers, storage capacity, and factory output across all your Planetary Interaction colonies and alts so nothing sits idle.'
    ]
  },
  'farming-tracker': {
    headline: 'Ratting, Missions, Abyssals & Incursions',
    body: [
      'Track live ISK/hour, Hours to 500 PLEX, and pasted cargo loot values. Clicking any saved run displays its Top 5 Loot Items.'
    ]
  },
  'mining-tracker': {
    headline: 'Mining Ledger, Reprocessing & Fleet Splits',
    body: [
      'Sync your character mining ledger, compare raw vs compressed vs reprocessed mineral values, and split fleet mining payouts fairly.'
    ]
  }
};

const DISPLAY_MODULES = MODULE_LABELS.filter((m) => m.id !== 'general');

export function ModulesPage({
  selectedModuleId,
  onSelectModule,
  onOpenGalleryForModule
}: {
  selectedModuleId: string;
  onSelectModule: (id: string) => void;
  onOpenGalleryForModule: (label: string) => void;
}) {
  const [previews, setPreviews] = useState<PreviewItem[]>([]);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    void fetch('/api/screenshots')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : (data as { screenshots?: PreviewItem[] } | null)?.screenshots;
        if (Array.isArray(list)) setPreviews(list);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!selectedModuleId) return;
    const el = document.getElementById(`mod-${selectedModuleId}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [selectedModuleId]);

  const findScreenshotsForModule = (id: string, label: string) =>
    previews.filter((p) => {
      const val = (p.label || p.destination || p.badge || '').toLowerCase();
      return val === id.toLowerCase() || val === label.toLowerCase();
    });

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left Jump List */}
      <aside className="lg:col-span-3">
        <div className="nel-glass sticky top-24 rounded-2xl p-4">
          <div className="mb-3 text-[11px] font-bold uppercase tracking-widest text-sky-300">
            All 18 Modules
          </div>
          <div className="space-y-1">
            {DISPLAY_MODULES.map((m) => {
              const active = selectedModuleId === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectModule(m.id);
                    document.getElementById(`mod-${m.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                  }}
                  className={`block w-full rounded-lg px-3 py-1.5 text-left text-xs font-medium transition ${
                    active
                      ? 'bg-sky-500/20 font-semibold text-white ring-1 ring-sky-400/50'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      {/* Right Module Cards */}
      <div className="space-y-6 lg:col-span-9">
        <div className="nel-glass-neon rounded-2xl p-6">
          <div className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
            Module Breakdown
          </div>
          <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">
            Every Tool Inside New Eden Lens
          </h1>
          <p className="mt-2 text-sm text-slate-300">
            Click any screenshot beside a module to jump straight to its full-size gallery section.
          </p>
        </div>

        {DISPLAY_MODULES.map((m) => {
          const info = MODULE_DETAILS[m.id] ?? { headline: m.label, body: [] };
          const modShots = findScreenshotsForModule(m.id, m.label);
          const shotIdx = modShots.length > 0 ? tick % modShots.length : 0;
          const shot = modShots[shotIdx];
          const isSelected = selectedModuleId === m.id;
          return (
            <article
              key={m.id}
              id={`mod-${m.id}`}
              className={`nel-glass rounded-2xl p-6 transition ${
                isSelected ? 'ring-1 ring-sky-400/60' : ''
              }`}
            >
              <div className="grid grid-cols-1 items-center gap-6 md:grid-cols-12">
                <div className="space-y-3 md:col-span-7">
                  <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
                    {m.label}
                  </div>
                  <h2 className="text-xl font-bold text-white">{info.headline}</h2>
                  {info.body.map((p, idx) => (
                    <p key={idx} className="text-sm leading-relaxed text-slate-300">
                      {p}
                    </p>
                  ))}
                </div>

                <div className="md:col-span-5">
                  <button
                    type="button"
                    onClick={() => onOpenGalleryForModule(m.label)}
                    className="group relative block w-full overflow-hidden rounded-xl border border-sky-400/30 bg-[#070b1a] text-left transition hover:border-sky-400"
                    title={`Open ${m.label} screenshots in Gallery`}
                  >
                    {shot?.imageUrl ? (
                      <img
                        src={shot.imageUrl}
                        alt={shot.title || m.label}
                        className="h-48 w-full object-cover transition duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-48 flex-col items-center justify-center gap-2 bg-gradient-to-br from-sky-500/10 to-purple-500/15 p-4 text-center">
                        <ImageIcon className="h-8 w-8 text-sky-300/70" />
                        <span className="text-xs font-semibold text-slate-200">{m.label} Gallery</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-slate-800 bg-[#080d20] px-3 py-2 text-[11px] font-semibold text-sky-300">
                      <span>
                        View in Gallery{modShots.length > 1 ? ` (${shotIdx + 1}/${modShots.length})` : ''}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                    </div>
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
