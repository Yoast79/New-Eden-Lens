import { useState } from 'react';
import { MODULE_LABELS } from '../types/site';

const HELP_GUIDES: Record<string, { title: string; steps: string[] }> = {
  'tactical-map': {
    title: 'Navigation & Maps',
    steps: [
      'Switching Map Views (2D, 2.5D & 3D Map): Use the reworked 2D map for an in-game-style regional or All New Eden view with sovereignty/FW/EDENCOM logos, or switch to 2.5D / 3D Map for full-galaxy and Cyno Range views.',
      'Using Map Overlays & Toggles: Toggle Jumps, Ship Kills, Pod Kills, NPC Kills, Ice Belts, Incursions, Chatlog Alerts, Fleet Members, and My Characters from the dual toolbar.',
      'Route Planner & Live GPS: Pick your Origin and Destination, choose Shortest, Safest, Avoid Low/Null, or Most Dangerous, and click Calculate Route. Toggle GPS On to automatically remove systems as you jump through them.',
      'Cyno Jump Planner: Pick your jump ship, set your Jump Drive Calibration and Fuel Conservation skills, and click any reachable system to open the Cyno Range Map.',
      'Thera / Turnur & Wormhole Mapper: Check live wormhole connections into Thera and Turnur, or auto-track your J-space wormhole chain as you jump.',
      'Agent Finder Tab: Search 10,800+ reachable NPC mission agents by level (L1-L5), faction, corporation, division, Locator, or Special Missions (Epic Arc, Story Line, Cosmos, Data Center). Check jump distances from any character, see eligible characters for Epic Arcs and Locator agents, and click Set Destination.'
    ]
  },
  'intel-hub': {
    title: 'Intel',
    steps: [
      'Local & D-Scan Tab: Paste Local or D-Scan results to see ship classes, killboard danger, and personal/corp standings.',
      'Live Chatlog Intel Tab: Monitor EVE chatlogs in real time for hostile system mentions and trigger map/audio alerts.',
      'Killboard Tab: Track live zKillboard feeds with custom alert groups and global audio alerts that fire regardless of which tab is open.',
      'Standings Tab: View and filter Player, Corporation, Alliance, NPC (Factions, Corporations, Agents with hierarchy pills), and In-App standings.'
    ]
  },
  'local-intel': {
    title: 'Local & D-Scan Intel',
    steps: [
      'Checking Local Chat: Click inside Local in EVE, press Ctrl+A then Ctrl+C, and paste here (Ctrl+V) to see each pilot, their corp, alliance, and standings.',
      'Standings & Notes: Click any pilot to inspect their public killboard stats, or add your own custom standing and note.',
      'Checking D-Scan: Copy your Directional Scan window (Ctrl+A, Ctrl+C) and paste here to group ships into Capitals, Recon, Logistics, Tackle, Frigates to Battleships, Mining, and Haulers.'
    ]
  },
  'intel-tracker': {
    title: 'Live Chatlog Intel',
    steps: [
      'Set Your Chatlog Folder: By default, New Eden Lens watches your standard EVE Documents Chatlogs folder. You can pick a custom folder at the top if needed.',
      'Create Trackers: Add one or more trackers and choose which intel channel names to watch.',
      'Keywords & Sound Alerts: Add keywords, system names, or pilot names to watch for and pick a custom sound alert. Mentioned systems automatically blink on the Tactical Map.'
    ]
  },
  killboard: {
    title: 'Killboard',
    steps: [
      'Live Killstream: Watch kills happen across New Eden in real time, or filter the feed using your saved Tracker Groups.',
      'Killboard Lookup: Search for any Pilot, Corporation, Alliance, Ship, or Solar System.',
      'Inspect Kills: Filter by All, Kills, or Losses, click any row to open the killmail on zKillboard, or add a target to your tracker.'
    ]
  },
  standings: {
    title: 'Standings',
    steps: [
      'Viewing Standings: Pick a single character or view all registered characters, corporations, and alliances together.',
      'Notes & Updates: Add notes to remind yourself why someone is blue or red, and pull or push standing updates when your character has contact write permission.',
      'Synced Everywhere: Standings you view or set here automatically appear in Local & D-Scan Intel.'
    ]
  },
  'skill-planner': {
    title: 'Skills & Training',
    steps: [
      'Active Skill Queue: Select a pilot to see what is training, live countdowns, completion dates, attributes, and implants.',
      'Injector Calculator: Search any ship, module, or skill (or paste an EFT fit) to see missing skills and how many Large or Small Skill Injectors are needed.',
      'Skill Farming: Add SP farmer alts, track queue progress, get idle warnings, and compare PLEX and MPTC costs against Skill Injector prices.'
    ]
  },
  'market-tracker': {
    title: 'Finance',
    steps: [
      'Item Appraisal: Copy items from your Hangar, Cargo, Contract, or Assets (Ctrl+C) and paste here for Jita, Amarr, Dodixie, Rens, or Hek Buy, Sell, and Split prices.',
      'Market History: Search any item to view its 60-day price trend and daily trade volume.',
      'Active Orders & LP Store: Sync your market orders (undercut orders are flagged in red) and compare NPC Loyalty Point store payouts.',
      'PLEX & Hauling Calculators: Compare instant sell vs sell order ISK for PLEX, or calculate hauling collateral and reward per jump.'
    ]
  },
  'pilot-analytics': {
    title: 'Statistics',
    steps: [
      'Net Worth: View your wallet and asset value history for one pilot or across all registered characters combined.',
      'Clones & Implants: Check where your jump clones are parked, what implants are installed, and your jump clone timers.',
      'All Pilots Overview: View all registered pilots grouped by account with their system, ship, ISK balance, and top 5 queued skills.'
    ]
  },
  mail: {
    title: 'EVE Mail',
    steps: [
      'Reading Mail: Choose one pilot or view All Registered Characters in a single inbox.',
      'Sending & Replying: Write new EVE Mail to pilots, corporations, alliances, or mailing lists, or reply directly.',
      'Managing Inbox: Mark messages read or unread, filter by labels, and delete old mails.'
    ]
  },
  calendar: {
    title: 'Calendar',
    steps: [
      'View Upcoming Events: Sync your character calendar to see scheduled fleet ops, alliance meetings, and official EVE Online events in EVE Time (UTC).',
      'Event Details: Click any event to read its full description and start time.'
    ]
  },
  'assets-browser': {
    title: 'Assets Browser',
    steps: [
      'Sync All Characters: Sync assets for one pilot or toggle All Characters to search across every alt at once.',
      'Search Everything: Type any item, station, or system name to locate items, including fitted modules inside ships and items in containers.',
      'Routing: Click Set Dest next to any location to set your in-game autopilot destination.'
    ]
  },
  'structure-timers': {
    title: 'Structures',
    steps: [
      'Corp Structure Sync: Sync owned Upwell structures to see remaining fuel days, vulnerability windows, and state.',
      'Manual Timers: Add hostile or target structure timers manually so your fleet never misses a timer.',
      'Quick Routing: Click Set Dest next to any structure to set your in-game destination.'
    ]
  },
  'ship-fitter': {
    title: 'Ship Fitter',
    steps: [
      'Import or Sync Fits: Paste any EFT fit from your clipboard, or sync saved fittings from EVE.',
      'Hardware Browser & Hull Restrictions: Browse the Hardware tree, filter by slot or Hull Restrictions, and use the Cargo Search bar for boosters, implants, and deployables.',
      'Active vs Passive States: Click a module or its Power button to turn it On, Overheated, or Off. Turned-off active modules keep their CPU/PG load, while turned-off passive modules remove their bonuses so you can compare stats.',
      'Ship Comparison & Drones: Use the comparison tool to see minor changes between fits, and adjust drone counts with the up/down buttons.'
    ]
  },
  'fleet-planner': {
    title: 'Fleet Composer',
    steps: [
      'Create a Doctrine: Give your fleet composition a name and short description.',
      'Assign Roles: Add saved ship fits from Ship Fitter and tag each one with a role like FC, Mainline DPS, Logistics, Tackle, EWAR, or Boosts.'
    ]
  },
  'industry-calculator': {
    title: 'Industry Calculator',
    steps: [
      'Pick a Blueprint: Search for any ship, module, structure, or component to load its bill of materials.',
      'Set Facility & Skills: Enter blueprint ME/TE, structure type, rigs, system cost index, facility tax, and implants.',
      'Craft vs Buy & Multibuy: Customize sub-components (Craft vs Buy, Mine vs Buy), deduct owned materials, and copy Multibuy lists into EVE.'
    ]
  },
  'planetary-interaction': {
    title: 'Planetary Interactions',
    steps: [
      'Sync Colonies: Load your Planetary Interaction colonies across all registered pilots.',
      'Check Timers & Storage: Monitor extractor head expiry times, storage fill levels, and factory production so your planets never sit idle.'
    ]
  },
  'farming-tracker': {
    title: 'Farming Tracker',
    steps: [
      'Pick a Mode: Choose Ratting, Missions, Abyssals, or Incursions from the dropdown before starting.',
      'Loot Box & Top 5 Items: Copy cargo from EVE (Ctrl+C), paste into the Loot Box, and click Add to Totals. Clicking any saved run shows its Top 5 Loot Items.',
      'Hours to 500 PLEX: Watch your live ISK/hour, Hours to 500 PLEX estimate, and income chart, then click Stop & Save.'
    ]
  },
  'mining-tracker': {
    title: 'Mining',
    steps: [
      'Sync Mining Ledger: Pull your recent mining history from EVE to see every ore type and quantity mined.',
      'Compare Value Options: Compare raw ore value vs compressed vs reprocessed mineral values.',
      'Fleet Payout Splitter: Enter fleet members and shares to split a shared mining haul fairly.'
    ]
  }
};

const HELP_MODULES = MODULE_LABELS.filter((m) => m.id !== 'general');

export function HelpPage() {
  const [selectedId, setSelectedId] = useState<string>(HELP_MODULES[0]!.id);
  const current = HELP_GUIDES[selectedId] ?? { title: selectedId, steps: [] };

  return (
    <div className="space-y-6">
      <div className="nel-glass-neon rounded-2xl p-6">
        <div className="text-[11px] font-bold uppercase tracking-widest text-sky-300">
          Plain-English Guides
        </div>
        <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">Help &amp; Tutorials</h1>
        <p className="mt-2 text-sm text-slate-300">
          Step-by-step walkthroughs for every module inside New Eden Lens.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="lg:col-span-4">
          <div className="nel-glass rounded-2xl p-4">
            <div className="mb-3 text-[11px] font-bold uppercase tracking-widest text-purple-300">
              Select a Module
            </div>
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 lg:grid-cols-1">
              {HELP_MODULES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSelectedId(m.id)}
                  className={`rounded-lg px-3 py-2 text-left text-xs font-semibold transition ${
                    selectedId === m.id
                      ? 'bg-sky-500/20 text-white ring-1 ring-sky-400/50'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>
        </aside>

        <section className="lg:col-span-8">
          <div className="nel-glass rounded-2xl p-6 sm:p-8">
            <h2 className="text-xl font-bold text-white">{current.title}</h2>
            <ol className="mt-5 space-y-4">
              {current.steps.map((step, idx) => (
                <li
                  key={idx}
                  className="flex gap-3 rounded-xl border border-slate-800 bg-[#070b1a] p-4 text-sm leading-relaxed text-slate-200"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/15 font-mono text-xs font-bold text-sky-300">
                    {idx + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </div>
    </div>
  );
}
