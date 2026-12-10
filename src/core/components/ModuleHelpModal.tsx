import { X, HelpCircle } from 'lucide-react';

export interface ModuleHelpEntry {
  title: string;
  summary: string;
  steps: string[];
}

export const MODULE_HELP: Record<string, ModuleHelpEntry> = {
  'tactical-map': {
    title: 'Navigation & Maps',
    summary:
      'Your all-in-one navigation hub for exploring New Eden, checking live danger, planning safe or fast routes, tracking wormholes, and planning cyno jumps.',
    steps: [
      'Switching Map Views (2.5D Map vs Flat Map): Choose 2.5D Map in the toolbar when you want to view all of New Eden, see multiple regions for cyno jumps, or use the full galaxy overview. Switch to Flat Map when inspecting a single region for a clean, easy-to-read layout (including the special Pochven triangle).',
      'Using Map Overlays: Open the Overlay dropdown in the toolbar to switch what colors the systems. You can check Security Status, Ship Kills, Pod Kills, NPC Kills, Ship Jumps, Sovereignty, Factional Warfare, Active Incursions, or EDENCOM / Triglavian systems (Red for Triglavian/Pochven, Blue for EDENCOM).',
      'Inspecting Systems & Factional Warfare: Click any system node on the map to open its details on the right panel. For Factional Warfare systems, you will also see which faction controls it and whether it is contested. Right-click any system to set your in-game EVE Autopilot destination or save a note.',
      'Tracking Fleet Members: Turn on Fleet Members to display your fleetmates by name directly on the map. Click Fleet List to open a movable list showing each pilot, their ship, their current system name, and how many jumps away they are from your location. Click any pilot in the list to jump the map straight to them.',
      'Chatlog Alerts & Ice Belts: Turn on Chatlog Alerts to make systems blink on the map whenever they are mentioned in a tracked intel chatlog within the last 2 hours. Toggle Ice Belts to highlight systems with ice anomalies.',
      'Route Planner Tab: Pick your Origin and Destination (or click Swap between them), choose Shortest, Safest, Avoid Low/Null, or Most Dangerous, and click Calculate Route. Drag waypoints in the list to reorder them, add extra waypoints on the fly, or open the Avoid System Manager and Jump Gate Manager.',
      'Route ETA & Live GPS: Open ETA Settings to enter your ship align time, warp speed, and whether you warp manually or autopilot. Your settings are remembered automatically. The route bar shows your total travel time, and the table shows each jump time plus the running total. Toggle GPS On to automatically remove systems from the route as you enter them (if you take a detour, it waits and picks back up when you rejoin the route).',
      'zKill & Threat Warnings: Systems with recent PvP activity show Low, Medium, High, or Ganker threat warnings, or "Mentioned in Live Chatlog!". Click the zKill button on any warned system to open its zKillboard page in your browser.',
      'Cyno Jump Planner Tab: Pick your jump ship, set your Jump Drive Calibration and Fuel Conservation skills (or sync them from your active pilot), and set your starting system (remembered for next time). Highsec systems are hidden automatically since jump drives cannot cyno into highsec. Click any reachable system to open the dedicated 2.5D Cyno Range Map showing only the reachable regions with your jump circle and system names.',
      'Thera / Turnur & Wormhole Mapper Tabs: Check live EVE-Scout wormhole connections into Thera and Turnur, or auto-track your J-space wormhole chain as you jump between systems.',
      'Agent Finder Tab: Search all 10,800+ reachable NPC mission agents by level (L1-L5), faction, corporation, division, Locator, or Special Missions (Epic Arc, Story Line, Cosmos, Data Center). Select a character in "Show jumps from" to check jump distances, see eligible characters for Epic Arcs and Locator agents, and click Set Destination.'
    ]
  },
  'intel-hub': {
    title: 'Intel',
    summary:
      'Combined intelligence hub housing Local & D-Scan Intel, Live Chatlog Intel, Killboard Tracker, and Multibox Hit Detector in one sidebar item.',
    steps: [
      'Local & D-Scan Tab: Paste Local or D-Scan results to see ship classes, killboard danger, and personal/corp standings.',
      'Live Chatlog Intel Tab: Monitor EVE chatlogs in real time for hostile system mentions and private conversation invites, and trigger map/audio alerts.',
      'Killboard Tab: Track live zKillboard feeds with custom alert groups, global audio alerts, and per-entry or full clear buttons.',
      'Hit Detector Tab: Monitor multiple EVE clients at once for incoming combat damage. Add your pilots, toggle each pilot ON or OFF for your current fleet, and click Start Detecting. When a pilot takes damage, their card flashes red and plays an optional alert sound; after 5 seconds without a hit, it reverts to Watching. Click any card or overlay tile to switch directly to that EVE client.',
      'Live Previews & Smart Spotlight: Set each pilot preview to Off, Full, or Crop (click Set Area and drag over your Drone box or desired UI region). Up to 4 live previews run at ~24 FPS in the overlay - Pin up to 4 priority pilots, and enable Auto-Promote on Hit to automatically swap any non-previewed pilot taking damage into an unpinned preview slot. All other ON pilots appear as compact click-to-focus tiles.'
    ]
  },
  'local-intel': {
    title: 'Local & D-Scan Intel',
    summary:
      'Quickly check who is in Local with you or what ships are on your Directional Scan, complete with ship classes, killboard danger, and your personal or corp standings.',
    steps: [
      'Checking Local Chat: In EVE Online, click inside the Local pilot list, press Ctrl+A then Ctrl+C to copy everyone, and paste it here (Ctrl+V). You will immediately see each pilot, their corporation, alliance, and any standing set by you, your corp, or your alliance.',
      'Standings & Notes: Standings are pulled automatically from EVE and cached for 5 minutes so loading stays fast. Click a pilot to inspect their public killboard stats, or add your own in-app standing and custom note.',
      'Checking D-Scan: Click inside your D-Scan window in EVE, press Ctrl+A then Ctrl+C, and paste here. Ships are grouped into clear categories like Capitals, Recon / Cyno, Logistics, Tackle, Frigates to Battleships, Mining, and Haulers so you can spot threats in seconds.'
    ]
  },
  'intel-tracker': {
    title: 'Live Chatlog Intel',
    summary:
      'Watches your EVE Online chat log folder in the background and alerts you right away when hostiles or systems are called out in your intel channels.',
    steps: [
      'Set Your Chatlog Folder: By default, New Eden Lens looks in your standard EVE Documents Chatlogs folder. If you keep logs somewhere else, select your custom folder at the top.',
      'Create Trackers: Add one or more trackers and pick which chat channel names to watch (for example, your alliance intel channels).',
      'Set Keywords & Alerts: Add keywords, system names, or pilot names to watch for, and choose a custom sound alert for each tracker. Trackers you turn off minimize cleanly to the bottom so you can turn them back on anytime.',
      'Map & Route Integration: Any system mentioned in a tracked chatlog within the last 2 hours automatically triggers a warning in the Route Planner and blinks on the Tactical Map.'
    ]
  },
  killboard: {
    title: 'Killboard',
    summary:
      'Watch a live stream of zKillboard kills and search for any pilot, corporation, alliance, ship, or solar system.',
    steps: [
      'Live Killstream: Watch kills happen across New Eden in real time, or filter the feed using your saved Tracker Groups.',
      'Quick Lookup: Use the search bar to find any Pilot, Corporation, Alliance, Ship, or System with fuzzy matching (partial names work fine).',
      'Inspect Kills & Add to Tracker: Filter results by All, Kills, or Losses, click any row to open the full killmail on zKillboard, or click Add to Tracker to keep watching that target live.'
    ]
  },
  standings: {
    title: 'Standings',
    summary:
      'View, search, note, and manage all your personal, corporation, and alliance standings from EVE Online alongside your own custom in-app standings.',
    steps: [
      'Viewing Game Standings: Pick a single character or view all registered characters, corporations, and alliances together. Standings from EVE are cached for 5 minutes to avoid slow reloads.',
      'Who Set the Standing: Every entry clearly shows whether it was set by your Pilot, your Corporation, your Alliance, or inside New Eden Lens.',
      'Notes & Updating EVE: Add notes to remind yourself why someone is blue or red, and pull or push standing updates back to EVE when your character has the contacts write permission.',
      'Synced Everywhere: Any standings you view or set here automatically show up in the Local & D-Scan Intel tool.'
    ]
  },
  'skill-planner': {
    title: 'Skills & Training',
    summary:
      'Keep an eye on your active training queue, plan future ship or module unlocks, and calculate how many Skill Injectors you need.',
    steps: [
      'Active Skill Queue: Select a pilot to see what skill is training right now, live countdown timers, exact completion dates, your character attributes, and plugged-in implants.',
      'Training & Injector Calculator: Search for any ship, module, or skill (or paste an EFT ship fit) to see which skills you are missing, how long they take to train naturally, and how many Large or Small Skill Injectors it would take to fly it today.',
      'Skill Farming: Add your SP farmer alts, track their active queue progress, get <24h idle and training-clone warnings, sync Omega expiry with Statistics, and compare PLEX and MPTC profitability against Skill Injector prices.'
    ]
  },
  'market-tracker': {
    title: 'Finance',
    summary:
      'Everything related to your ISK: item appraisals, 60-day market price charts, active market orders, contracts, and NPC Loyalty Point (LP) store conversions.',
    steps: [
      'Item Appraisal: Copy items from your EVE Hangar, Cargo, Contract, or Assets window (Ctrl+C) and paste them here to see total Jita, Amarr, Dodixie, Rens, or Hek Buy, Sell, and Split prices plus total volume in m3.',
      'Market History & Trade Volume: Search any item to view its 60-day price trend and how many units sell per day before placing orders.',
      'Active Orders & Contracts: Sync your character orders and contracts from EVE. Undercut buy or sell orders are flagged in red, while top orders stay green.',
      'LP Conversion: Pick an NPC corporation to compare ISK-per-LP payouts across trade hubs, factoring in ISK fees and required trade-in items.',
      'Hauling Calculator: Fill out the courier contract questionnaire to get recommended ship class, reward, and contract setup advice.'
    ]
  },
  'pilot-analytics': {
    title: 'Statistics',
    summary:
      'Track your wealth over time, check active jump clones and implants, and inspect your Corporation and Alliance details.',
    steps: [
      'Net Worth & ISK/hr: View your wallet and asset value history for one pilot or across all your registered characters combined.',
      'Clones & Implants: Check where your jump clones are parked, what implants are installed in each body, and whether your jump clone or home station timers are ready.',
      'Corp & Alliance Overview: Switch to the Corporation or Alliance tabs to view member counts, tax rates, CEO, home station, and accessible corp wallets.',
      'All Pilots Overview: View all registered pilots grouped by account with their current system, docked/in-space status, ship, ISK balance, top 5 queued skills, and manual Omega expiry warnings.'
    ]
  },
  mail: {
    title: 'EVE Mail',
    summary:
      'Read, reply to, compose, and organize your in-game EVE Mail across one or all of your characters.',
    steps: [
      'Reading Mail: Choose a single pilot or switch to All Registered Characters to read all your inboxes in one place. A red dot on the sidebar icon lets you know when unread mail is waiting.',
      'Sending & Replying: Write new EVE Mail to pilots, corporations, alliances, or mailing lists, or reply directly to any message.',
      'Managing Inbox: Mark messages as read or unread, filter by labels or mailing lists, and delete old mails cleanly.'
    ]
  },
  calendar: {
    title: 'Calendar',
    summary:
      'Keep track of upcoming personal, corporation, alliance, and official EVE Online events.',
    steps: [
      'View Upcoming Events: Sync your character calendar to see scheduled fleet ops, alliance meetings, and in-game events.',
      'Event Details & RSVP: Click any event to read the full description, start time in EVE Time (UTC), and respond (Accept, Tentative, or Decline).'
    ]
  },
  'assets-browser': {
    title: 'Assets Browser',
    summary:
      'Find any ship, module, blueprint, or stack of items across all your stations, Upwell structures, and containers anywhere in New Eden.',
    steps: [
      'Sync All Characters: Sync assets for your active pilot or toggle All Characters to search across every alt at once.',
      'Search & Filter: Type any item name, station name, or system name to locate where your stuff is hiding, including items inside ships or secure containers.',
      'Estimated Value & Routing: See estimated market values for each location and click Set Dest to plot your EVE Autopilot straight to that station.'
    ]
  },
  'structure-timers': {
    title: 'Structures',
    summary:
      'Monitor your corporation Upwell structures for low fuel and reinforcement timers, plus track manual war-target timers.',
    steps: [
      'Corp Structure Sync: Sync owned structures from EVE to see remaining fuel days (structures with under 7 days of fuel are highlighted), vulnerability windows, and state.',
      'Manual Timers: Add hostile or target structures manually with Shield, Armor, Hull, or Anchoring countdown timers so your fleet never misses a timer.',
      'Quick Routing: Click Set Dest next to any structure to set your in-game destination to its solar system.'
    ]
  },
  'ship-fitter': {
    title: 'Ship Fitter',
    summary:
      'Import, build, and simulate EVE ship fittings with accurate DPS, tank, capacitor, speed, and fitting stats.',
    steps: [
      'Import or Sync Fits: Paste any EFT text fit from your clipboard, or sync your saved fittings straight from EVE.',
      'Hardware Browser & Hull Restrictions: Browse the EVE-accurate Hardware tree (Top Category -> Module Group -> Size Tier -> Meta Tier), filter by slot or Hull Restrictions, and use the bottom Cargo Search bar to fuzzy-search boosters, implants, and deployables.',
      'Drag, Drop & Swap: Drag modules between slots to move or swap them without shifting other slots, drag modules or items to Cargo, and drop ammo onto a slot or the ship wheel to load charges.',
      'Active vs Passive States: Click a module or use its hover Power button to turn it On, Overheated, or Off. Turned-off active modules keep their CPU/PG load, while turned-off passive modules remove their bonuses so you can compare stats.',
      'Drones & Simulation: Adjust drone quantities with the up/down buttons (capped by drone bandwidth), and test your fit using your active pilot skills or All Level 0–5 with implants.'
    ]
  },
  'fleet-planner': {
    title: 'Fleet Composer',
    summary:
      'Build fleet compositions, assign multiple roles per ship, import your live fleet, and copy chat links.',
    steps: [
      'Create a Fleet: Name is optional — you can edit, duplicate, or delete fleets anytime.',
      'Add Ships: Pick from saved fits, paste an EFT fit directly, or click Import current fleet (requires Fleet Boss).',
      'Roles & Links: Assign multiple roles (including Bridger or custom roles), click any ship to view its fit, and use Copy Ships or Copy Chatlinks for EVE chat and MOTD.'
    ]
  },
  'industry-calculator': {
    title: 'Industry',
    summary:
      'Plan manufacturing, reactions, and invention runs with recursive bill-of-materials trees, structure/rig/implant bonuses, owned-asset deduction, and live craft-vs-buy optimization.',
    steps: [
      'Blueprint & Runs: Search for any blueprint or load one directly from the Blueprint Browser (with Name, ME, TE, and Runs sorting). Set Runs, ME (0–10%), and TE (0–20%).',
      'Facility, Taxes & Market Hub: Choose your structure (Station, Raitaru, Azbel, Sotiyo, Athanor, Tatara), rig bonus, system cost index, facility tax %, market hub (e.g. Jita), and manufacturing implants.',
      'Optimization Modes (Cheapest / Fastest / Custom): Cheapest recursively compares Buy ISK vs Craft ISK for every sub-component; Fastest buys all sub-components directly; Custom lets you toggle Craft vs Buy or Mine vs Buy per node.',
      'Collapsible Material Tree & Suggestions: Expand or collapse sub-components with the ▸/▾ buttons (all collapsed by default). The Suggestion column shows Craft Cheaper or Buy Cheaper pills comparing total buy vs craft cost.',
      'Character Selector & Own Materials: Pick a specific pilot or All Characters and enable Use Own Materials to deduct hangar/container assets from your required buy quantities and see Owned savings.',
      'Shopping, Gathering & Crafting Queue: Switch tabs on the right to view aggregated Shopping Lists (with Copy Multibuy), Gathering/Mining targets, and step-by-step Crafting Queues.'
    ]
  },
  'farming-tracker': {
    title: 'Farming Tracker',
    summary:
      'Track your Ratting, Mission, Incursion, and Abyssal Deadspace sessions with live ISK/hour, loot appraisal, and Hours to 500 PLEX.',
    steps: [
      'Pick a Mode: Choose Ratting, Missions, Abyssals, or Incursions from the dropdown (in the main view or overlay) before starting.',
      'Start & Name Your Session: Click Start Session, give it a name and optional note, and add bounties or deduct filament costs.',
      'Loot Box & Top 5 Items: Copy your cargo contents from EVE (Ctrl+C), paste them into the Loot Box, and click Add to Totals to include the Jita value in your ISK/hour. Clicking any saved run shows its Top 5 Loot Items.',
      'Hours to 500 PLEX & History: Watch your live Hours to 500 PLEX estimate, income progression chart, and click Stop & Save to keep the session in your history.'
    ]
  },
  'mining-tracker': {
    title: 'Mining',
    summary:
      'Track your ESI mining ledger, run live Gamelog mining sessions, and split fleet payouts.',
    steps: [
      'Ledger & Reprocessing: Sync your ESI mining ledger to compare compressed vs. reprocessed ISK values.',
      'Mining Tracker: Click Select Folder to pick your EVE Gamelogs folder, choose your ship preset, and click Start Session to track live m³/h, ISK/h, and mined ore/gas/ice (also in the Overlay Mine tab).',
      'Fleet Payout Splits: Enter the Fleet ISK Pool, import your fleet or add pilots with roles, ships, and share weights, then record payouts with Paid checkboxes.'
    ]
  },
  'planetary-interaction': {
    title: 'Planetary Interaction',
    summary:
      'Keep your PI colonies running smoothly with live extractor countdowns, storage fill bars, and P1-to-P4 profit charts.',
    steps: [
      'Colonies & Timers: Sync colonies across one or all registered characters to see which extractors are about to expire, how full your launchpads are, and hourly output rates.',
      'Quick Navigation: Click Set Dest on any planet system to route there when it is time to haul or reset heads.',
      'Profit & Planet Guide: Compare daily profit across P1 through P4 products (including customs office tax), and check which raw resources each of the 8 planet types provides.'
    ]
  },
  'route-planner': {
    title: 'Route Planner',
    summary:
      'Plan safe or fast travel across New Eden with live danger warnings, zKillboard links, travel time estimates, and automatic GPS tracking.',
    steps: [
      'Calculate a Route: Enter Origin and Destination, choose Shortest, Highsec, Avoid Low/Null, or Most Dangerous, and click Calculate Route.',
      'Waypoints & Managers: Drag waypoints to reorder them, add stops mid-route, or manage your Avoid List and Jump Gates.',
      'ETA & GPS: Your align and warp speed settings are saved automatically. Turn GPS On to automatically clear visited systems as you travel, or Off to keep the full planned route.'
    ]
  },
  'thera-turnur': {
    title: 'Thera / Turnur Connections',
    summary: 'Browse live EVE-Scout wormhole shortcuts through Thera and Turnur.',
    steps: [
      'Filter Connections: Filter by ship size (Frigate through Freighter), space security class, and remaining wormhole lifetime (TTL).',
      'Check Distance: Set your origin system to sort shortcuts by fewest jumps and click Dest to route directly in EVE.'
    ]
  },
  'wormhole-mapper': {
    title: 'Wormhole Mapper',
    summary: 'Automatically build and share a visual map of your J-space wormhole chain as you fly.',
    steps: [
      'Auto-Tracking: Leave this open while jumping through wormholes and new connections appear automatically with K-space exits.',
      'Paste Signatures: Copy Cosmic Signatures from your Probe Scanner window (Ctrl+C) and paste them onto a system to track exits and anomalies.'
    ]
  },
  'killboard-lookup': {
    title: 'Killboard Lookup',
    summary: 'Search any Pilot, Corporation, Alliance, Ship, or System on zKillboard.',
    steps: [
      'Type any partial name into the search box and select a match.',
      'Filter between All, Kills, or Losses and click any entry to open the killmail in your browser.'
    ]
  },
  'item-evaluator': {
    title: 'Item Evaluator',
    summary: 'Fast clipboard appraisal for EVE items across major trade hubs.',
    steps: [
      'Copy items from your EVE Hangar, Cargo, or Contract (Ctrl+C) and paste them here (Ctrl+V).',
      'Switch between Jita, Amarr, Dodixie, Rens, and Hek to compare Buy, Sell, and Split totals.'
    ]
  },
  'lp-conversion': {
    title: 'LP Conversion',
    summary: 'Find the best ISK-per-LP items in any NPC Loyalty Point store.',
    steps: [
      'Search for an NPC corporation or pick one from the popular list.',
      'Compare Instant Buy vs Sell Order ISK/LP after deducting ISK fees and required trade-in items.'
    ]
  },
  'skill-monitor': {
    title: 'Skill Monitor',
    summary: 'Watch your active skill queue, training speed, and completion timers.',
    steps: [
      'Select any registered pilot to check what skill is currently training and when the queue finishes.'
    ]
  }
};

export function ModuleHelpModal({
  moduleId,
  moduleName,
  onClose
}: {
  moduleId: string;
  moduleName: string;
  onClose: () => void;
}) {
  const entry = MODULE_HELP[moduleId] ?? {
    title: moduleName,
    summary: `Help and tips for ${moduleName}.`,
    steps: ['Use the toolbar controls at the top of this module to filter, search, and sync your EVE data.']
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="photon-panel flex max-h-[85vh] w-full max-w-2xl flex-col shadow-2xl">
        <div className="flex items-center justify-between border-b border-eve-border px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-eve-accent">
            <HelpCircle className="h-4 w-4" />
            <span>{entry.title} : Help &amp; Tutorial</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-eve-muted hover:text-eve-text"
            aria-label="Close help"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="space-y-3 overflow-y-auto p-4">
          <p className="text-xs leading-relaxed text-eve-text">{entry.summary}</p>
          <ol className="list-decimal space-y-2 pl-4 text-xs text-eve-muted">
            {entry.steps.map((step, i) => (
              <li key={i} className="leading-relaxed text-eve-text">
                {step}
              </li>
            ))}
          </ol>
        </div>
        <div className="flex justify-end border-t border-eve-border px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}
