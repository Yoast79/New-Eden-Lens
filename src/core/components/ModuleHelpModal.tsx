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
      'Your all-in-one navigation command center for New Eden: switch between 3D, 2.5D, and 2D maps, inspect live PvP/PvE activity, track your alts and fleetmates, plan safe or fast routes with live GPS, browse Thera/Turnur wormholes, map J-space chains, plan cyno jumps, and search NPC mission agents.',
    steps: [
      'Map Modes (3D Map, 2.5D Map, 2D Map): Use the top-left toggle in the Tactical Map toolbar to switch views. 3D Map gives a rotatable galaxy view; 2.5D Map is ideal for multi-region overviews, overlays, and cyno range circles; 2D Map renders a crisp, flat schematic layout per region (including the Pochven triangle).',
      'Show/Hide Overlays & Security Filters (2D & 2.5D): Toggle Incursions (red pulse on active incursion constellations), Ice Belts (crystalline markers on ice systems), Chatlog Alerts (blinks systems called in tracked intel channels within the last 2 hours), Fleet Members (displays fleetmate names directly on map nodes), My Characters (shows your alts on the map, listing up to 3 names or 2 + "+X more" per system), and Thera / Turnur (glowing purple nodes for live EVE-Scout wormhole exits). Filter by High, Low, or NULL security, and toggle True Sec to switch between rounded (0.1) and exact (0.12) security status.',
      'My Characters & Fleet List Panels: Click My Characters (x) in the top-left of the map to expand your alt list, and click any pilot to center and zoom the map to their system (highlighted with a lime-green glow). When your selected pilot is in a fleet, Fleet List (x) appears beside it; click to view each fleetmate, ship, and current system.',
      'System Info Panel & Autopilot: Click any system to inspect 1h Ship Kills, Pod Kills, NPC Kills, Ship Jumps, Factional Warfare control/contested state, Active Incursions, Thera/Turnur wormhole links (destination, IN/OUT signatures, TTL, and max ship size), and any of your characters or fleet members in that system (with ship type and Docked / In Space status). Right-click any system to Set Destination, Add Waypoint, or save personal notes.',
      'Route Planner Tab: Enter Origin and Destination (or Swap), choose Shortest, Safest, Avoid Low/Null, or Most Dangerous, and click Calculate Route. Drag waypoints to reorder, add extra stops mid-route, or configure the Avoid System Manager and Jump Gate Manager. Configure ETA Settings (align time, warp speed, manual vs autopilot) and toggle GPS ON to automatically clear systems as you jump.',
      'Cyno Jump Planner Tab: Select a character in the dropdown next to Use Pilot Location to automatically sync Jump Drive Calibration, Jump Fuel Conservation, and Jump Freighters skills from ESI. Pick your jump ship, set your origin, and click any reachable system (highsec is excluded automatically) to open the 2.5D Cyno Range Map with fuel costs and jump range circles.',
      'Thera / Turnur & Wormhole Mapper Tabs: Browse live EVE-Scout shortcuts through Thera and Turnur filtered by ship size, security class, and remaining TTL. In Wormhole Mapper, pick which character to track in the toolbar dropdown to auto-build your J-space chain as you jump, and paste Probe Scanner signatures onto any system.',
      'Agent Finder & Sightseeing Tour Tabs: Search 10,800+ NPC mission agents by level (L1–L5), faction, corporation, division, Locator, or Special Missions (Epic Arc, Storyline, Cosmos, Data Center) with jump distances from your selected character, or plan multi-stop Sightseeing Tours.'
    ]
  },
  'intel-hub': {
    title: 'Intel',
    summary:
      'Combined intelligence suite housing Local & D-Scan Intel, Live Chatlog Intel, Killboard Tracker, Standings, and the Multibox Monitor in one unified workspace.',
    steps: [
      'Local & D-Scan Tab: Paste Local pilot lists (Ctrl+A, Ctrl+C in EVE) to instantly see corporations, alliances, personal/corp/alliance standings, and zKillboard threat levels. Paste D-Scan results to group ships into Capitals, Recon/Cyno, Logistics, Tackle, Subcaps, Mining, and Haulers.',
      'Live Chatlog Intel Tab: Point New Eden Lens at your EVE Documents Chatlogs folder, create channel trackers (e.g., alliance intel channels), and configure keywords, system names, and custom audio alerts. Any system mentioned within the last 2 hours automatically blinks on the Tactical Map and warns you in the Route Planner.',
      'Killboard Tab: Watch the live New Eden killstream or filter by your saved Tracker Groups. Search any Pilot, Corporation, Alliance, Ship, or System with fuzzy matching, filter by All / Kills / Losses, and click any killmail to open it on zKillboard.',
      'Standings Tab: View, search, and annotate all personal, corporation, alliance, and custom in-app standings in one place (cached 5 minutes for fast switching). Push or pull contact updates when write scopes are authorized; changes sync immediately with Local & D-Scan Intel.',
      'Multibox Monitor Tab: Add your EVE clients, toggle active pilots ON/OFF, and click Start Detecting to monitor incoming combat damage in real time. Cards flash red with an optional audio alert on hit and revert to Watching after 5 seconds. Enable Full or Crop live previews (up to 4 at ~24 FPS), Pin priority pilots, and turn on Auto-Promote on Hit to spotlight whoever is taking damage.'
    ]
  },
  'local-intel': {
    title: 'Local & D-Scan Intel',
    summary:
      'Rapidly evaluate who is in Local with you or what ships are on your Directional Scan, complete with ship classes, killboard danger, and personal/corp/alliance standings.',
    steps: [
      'Checking Local Chat: Click inside the Local pilot list in EVE Online, press Ctrl+A then Ctrl+C, and paste here (Ctrl+V). Each pilot is resolved with their corporation, alliance, and effective standing from your pilot, corporation, or alliance.',
      'Killboard Threat & Custom Notes: Click any pilot row to inspect their recent zKillboard activity, danger ratio, and top ships, or assign an in-app standing and custom note.',
      'Checking D-Scan: Copy your Directional Scan window in EVE (Ctrl+A, Ctrl+C) and paste here. Ships are automatically categorized into Capitals, Recon / Cyno, Logistics, Tackle, Frigates through Battleships, Mining, and Haulers with total hull counts.'
    ]
  },
  'intel-tracker': {
    title: 'Live Chatlog Intel',
    summary:
      'Monitors your EVE Online chat log folder in real time and triggers visual and audio alerts when hostiles, keywords, or solar systems are reported.',
    steps: [
      'Select Chatlog Folder: Uses your default EVE Documents Chatlogs directory automatically, or lets you browse to a custom folder if your logs live elsewhere.',
      'Configure Trackers: Create separate trackers for each intel channel or private conversation alert, toggle them ON/OFF independently, and assign distinct alert sounds.',
      'Keywords & Map Integration: Add pilot names, ship types, or custom keywords. Any solar system mentioned in an active tracker within the last 2 hours blinks on the Tactical Map and raises a threat banner in the Route Planner.'
    ]
  },
  killboard: {
    title: 'Killboard',
    summary:
      'Stream live zKillboard kills across New Eden and look up detailed combat history for any pilot, corporation, alliance, ship, or solar system.',
    steps: [
      'Live Killstream: Monitor real-time kills across New Eden or filter the feed using your custom Tracker Groups and global audio alert toggles.',
      'Entity Lookup: Search any Pilot, Corporation, Alliance, Ship, or System with partial/fuzzy matching and filter results by All, Kills, or Losses.',
      'Inspect & Track: Click any kill row to open the full killmail on zKillboard, or click Add to Tracker to receive live notifications whenever that entity scores or suffers a kill.'
    ]
  },
  standings: {
    title: 'Standings',
    summary:
      'Centralized manager for personal, corporation, alliance, and custom in-app standings, synced across Intel and Tactical tools.',
    steps: [
      'Browse All Standings: View standings for a single pilot or across all registered characters, corporations, and alliances (cached for 5 minutes).',
      'Source Clarity & Notes: Each entry shows whether the standing comes from your Pilot, Corporation, Alliance, or local New Eden Lens override, along with your custom notes.',
      'Two-Way Sync: Pull fresh contacts from EVE or push standing updates back to the game when character contact-write permissions are enabled.'
    ]
  },
  'skill-planner': {
    title: 'Skills & Training',
    summary:
      'Monitor active training queues, plan future ship/module unlocks with exact Skill Injector math, and manage SP farming alts in one place.',
    steps: [
      'Active Skill Monitor: Select any pilot to inspect their currently training skill, live countdown timer, exact completion date, neural attributes, and plugged-in implants.',
      'Training & Injector Calculator: Search for any ship, module, or skill (or paste an EFT fit) to list missing prerequisites, natural training time, and the exact number of Large or Small Skill Injectors needed (accounting for SP diminishing returns).',
      'Skill Farming Tab: Add your SP farmer pilots and click Sync Skills to pull their live queues and SP totals (a spinning indicator displays while ESI loads). Spot <24h idle or training-clone warnings, track weekly free NES SP claims per account, sync Omega expiry with Statistics, and compare PLEX/MPTC costs against Skill Injector profit.'
    ]
  },
  'market-tracker': {
    title: 'Finance',
    summary:
      'Complete ISK toolkit: clipboard item appraisals, 60-day market price & volume charts, personal investment P&L tracking, active orders, contracts, wallet journal, LP store conversions, and hauling calculator.',
    steps: [
      'Market & Investments Tab: Search any market-sellable item (non-market/account-bound items are filtered automatically) to view its 60-day price history, Best Buy/Sell orders, Spread / Margin (Sell − Buy), 7d / 30d Avg Vol, and 60d Low / High across Jita, Amarr, Dodixie, Rens, and Hek. Click Bookmark Item to pin favorites, or log a personal investment (Quantity, Buy Price, Broker Fee %, Sales Tax %) to track live net profit.',
      'Item Appraisal Tab: Copy items from your EVE Hangar, Cargo, Contract, or Assets window (Ctrl+C) and paste to calculate Buy, Sell, and Split totals plus total m³ volume across major trade hubs.',
      'Orders, Contracts & Wallet Tabs: Sync your character market orders (undercut orders are flagged in red, top orders in green), inspect active/finished contracts with item breakdowns, and review wallet transactions and journal entries.',
      'LP Conversion & Hauling Calculator Tabs: Compare ISK-per-LP payouts for any NPC corporation factoring in ISK fees and trade-in items, or use the Hauling Calculator for courier collateral, reward, and ship class guidance.'
    ]
  },
  'pilot-analytics': {
    title: 'Statistics',
    summary:
      'Track net worth and ISK/hour trends, inspect jump clones and implants, review Corporation/Alliance details, and monitor all pilots in one overview.',
    steps: [
      'Net Worth & Wealth History: View combined wallet and asset value history for a single pilot or across all registered characters.',
      'Clones & Implants: Inspect every jump clone location, installed implant set, home station, and jump clone cooldown readiness.',
      'Corporation & Alliance Tabs: Review member counts, tax rates, CEO, home station, and accessible corporation wallet balances.',
      'All Pilots Overview: View every registered pilot grouped by account with their current solar system, Docked / In Space status, active ship type, ISK balance, top 5 queued skills, and manual Omega expiry reminders.'
    ]
  },
  mail: {
    title: 'EVE Mail',
    summary:
      'Read, compose, reply to, and organize your in-game EVE Mail across individual pilots or all registered characters at once.',
    steps: [
      'Unified or Per-Pilot Inbox: Switch between a single character or All Registered Characters to read every inbox in one view; an unread badge appears on the sidebar icon when new mail arrives.',
      'Compose & Reply: Send new EVE Mail to pilots, corporations, alliances, or mailing lists, or reply directly with full thread context.',
      'Organize & Clean Up: Filter by mail labels or mailing lists, mark messages read/unread, and delete old mails.'
    ]
  },
  calendar: {
    title: 'Calendar',
    summary:
      'Stay on top of personal, corporation, alliance, and official EVE Online events with EVE Time scheduling and one-click RSVP.',
    steps: [
      'Sync Upcoming Events: Fetch your character calendar to view scheduled fleet ops, structure timers, alliance meetings, and official CCP events.',
      'Inspect & RSVP: Click any event to read its full description and start time in EVE Time (UTC), and respond directly with Accept, Tentative, or Decline.'
    ]
  },
  'assets-browser': {
    title: 'Assets Browser',
    summary:
      'Search every ship, module, blueprint, and item stack across all stations, Upwell structures, and containers for one or all characters.',
    steps: [
      'Single or All-Character Sync: Sync assets for your active pilot or toggle All Characters to index your entire account network.',
      'Deep Search: Filter by item name, station, structure, or solar system, including items nested inside ship hangars and secure containers.',
      'Valuation & Routing: View estimated market values per location and click Set Dest to plot your in-game EVE Autopilot route straight to any asset location.'
    ]
  },
  'structure-timers': {
    title: 'Structures',
    summary:
      'Monitor corporation Upwell structure fuel levels and reinforcement windows alongside manual war-target timers.',
    steps: [
      'Corporation Structure Sync: Pull owned structures from EVE to track fuel days remaining (structures under 7 days are highlighted), reinforcement windows, and operational state.',
      'Manual Target Timers: Add hostile or third-party timers for Shield, Armor, Hull, or Anchoring events with live countdowns.',
      'One-Click Routing: Click Set Dest next to any structure to set your in-game destination to its solar system.'
    ]
  },
  'ship-fitter': {
    title: 'Ship Fitter',
    summary:
      'Import, build, and simulate EVE ship fittings with accurate DPS, EHP/tank, capacitor stability, speed, and slot/skill calculations.',
    steps: [
      'Import & ESI Sync: Paste any EFT fit from your clipboard or sync saved fittings directly from your EVE character.',
      'Hardware Browser & Cargo Search: Navigate the EVE-accurate Hardware tree (Category -> Group -> Size -> Meta Tier), filter by slot or Hull Restrictions, and search boosters, implants, and deployables in the bottom Cargo bar.',
      'Drag, Drop & Module States: Drag modules between slots to move or swap without shifting other slots, drop charges onto modules or the ship wheel, and click modules to toggle On, Overheated, or Off.',
      'Drones & Skill Simulation: Adjust drone counts within bandwidth limits and simulate performance using your active pilot skills or All Level 0–5 presets with implants.'
    ]
  },
  'fleet-planner': {
    title: 'Fleet Composer',
    summary:
      'Design fleet doctrines and compositions, assign multiple roles per hull, import your live in-game fleet, and export EVE chat links.',
    steps: [
      'Manage Fleet Doctrines: Create, rename, duplicate, or delete fleet compositions with optional fleet notes.',
      'Add Ships & Import Live Fleet: Add hulls from your saved Ship Fitter fits, paste EFT text directly, or click Import Current Fleet (requires Fleet Boss).',
      'Assign Roles & Export: Tag ships with multiple roles (Logistics, Tackle, Bridger, Links, etc.), click any hull to inspect its fit, and copy formatted ship lists or EVE chatlinks for fleet MOTDs.'
    ]
  },
  'industry-calculator': {
    title: 'Industry',
    summary:
      'Plan manufacturing, reactions, and invention runs with recursive material trees, facility/rig/implant bonuses, owned-asset deduction, and craft-vs-buy optimization.',
    steps: [
      'Blueprint & Run Setup: Search any blueprint or load from your synced Blueprint Browser (sortable by Name, ME, TE, and Runs) and configure Runs, ME (0–10%), and TE (0–20%).',
      'Facility & Cost Inputs: Select your structure (Station, Raitaru, Azbel, Sotiyo, Athanor, Tatara), rig bonus, system cost index, facility tax %, market hub, and manufacturing implants.',
      'Cheapest / Fastest / Custom Optimization: Cheapest recursively compares Buy vs Craft ISK for every sub-component; Fastest buys all sub-components; Custom lets you toggle Craft vs Buy or Mine vs Buy per node.',
      'Own Materials & Output Queues: Pick a pilot or All Characters and enable Use Own Materials to deduct hangar/container assets from buy quantities, then export Shopping Lists (with Copy Multibuy), Gathering targets, and step-by-step Crafting Queues.'
    ]
  },
  'farming-tracker': {
    title: 'Farming Tracker',
    summary:
      'Track Ratting, Missions, Incursions, and Abyssal Deadspace sessions with automatic bounty/LP pulls, loot appraisal, live ISK/hour, and Hours to 500 PLEX.',
    steps: [
      'Select Activity Mode: Choose Ratting, Missions, Abyssals, or Incursions in the main view or overlay before starting.',
      'Run & Auto-Pull Sessions: Click Start Session, name your run, and let New Eden Lens pull bounty ticks/LP or deduct filament costs automatically.',
      'Loot Box & Top 5 Drops: Copy loot from your EVE cargo (Ctrl+C), paste into the Loot Box, and click Add to Totals to include Jita value in your ISK/hour. Saved runs display their Top 5 Loot Items.',
      'PLEX Progress & History: Monitor live Hours to 500 PLEX and income progression charts, and click Stop & Save to archive the session.'
    ]
  },
  'mining-tracker': {
    title: 'Mining',
    summary:
      'Sync your ESI mining ledger, run live Gamelog mining sessions with m³/h and ISK/h readouts, and calculate fleet payout splits.',
    steps: [
      'ESI Mining Ledger: Sync your character mining ledger to compare raw, compressed, and reprocessed ISK values.',
      'Live Gamelog Session: Select your EVE Gamelogs folder, pick your ship preset, and click Start Session to track live m³/h, ISK/h, and ore/gas/ice totals (also available in the Overlay Mine tab).',
      'Fleet Payout Splits: Enter the total Fleet ISK Pool, import your fleet or add pilots with ship roles and share weights, and track payouts with Paid checkboxes.'
    ]
  },
  'planetary-interaction': {
    title: 'Planetary Interaction',
    summary:
      'Monitor PI extractor timers, launchpad fill levels, hourly output, and P1–P4 colony profitability across all your characters.',
    steps: [
      'Sync Colonies & Timers: Pull PI colonies for one or all registered characters to spot expiring extractors, full launchpads, and production bottlenecks.',
      'Quick Routing: Click Set Dest on any colony row to plot your EVE Autopilot directly to that planet system.',
      'Profit & Planet Reference: Compare daily ISK profit across P1–P4 products (after customs office tax) and check raw resource yields for all 8 planet types.'
    ]
  },
  'route-planner': {
    title: 'Route Planner',
    summary:
      'Calculate Shortest, Highsec, Avoid Low/Null, or Most Dangerous routes with live zKillboard threat warnings, travel ETA, and GPS auto-tracking.',
    steps: [
      'Plan a Route: Enter Origin and Destination, choose your routing preference, and click Calculate Route.',
      'Waypoints & Avoid Lists: Drag waypoints to reorder stops, add mid-route waypoints, and manage your Avoid List and Jump Gates.',
      'ETA & Live GPS: Configure ship align time and warp speed once (saved automatically), and enable GPS to automatically clear visited systems as you jump.'
    ]
  },
  'thera-turnur': {
    title: 'Thera / Turnur Connections',
    summary: 'Browse live EVE-Scout wormhole shortcuts through Thera and Turnur with jump distance sorting and one-click routing.',
    steps: [
      'Filter Wormholes: Filter active connections by max ship size (Frigate through Freighter), security class, and remaining wormhole lifetime (TTL).',
      'Sort & Route: Set your origin system to sort exits by fewest jumps and click Dest to set your in-game EVE Autopilot destination.'
    ]
  },
  'wormhole-mapper': {
    title: 'Wormhole Mapper',
    summary: 'Automatically map your J-space wormhole chain as you jump between systems, with per-character tracking and signature parsing.',
    steps: [
      'Select Tracked Pilot: Use the character dropdown in the Wormhole Mapper toolbar to choose which pilot is tracked as you jump through wormholes.',
      'Auto-Mapping & Signatures: Leave the mapper running while jumping to build your visual chain with K-space exits, and paste Probe Scanner Cosmic Signatures (Ctrl+C) onto any node to record connections and anomalies.'
    ]
  },
  'killboard-lookup': {
    title: 'Killboard Lookup',
    summary: 'Search any Pilot, Corporation, Alliance, Ship, or Solar System on zKillboard with fuzzy matching.',
    steps: [
      'Search Entities: Type any partial name into the search box and select a match to load recent combat activity.',
      'Filter & Inspect: Switch between All, Kills, and Losses, and click any killmail row to open it on zKillboard.'
    ]
  },
  'item-evaluator': {
    title: 'Item Evaluator',
    summary: 'Instant clipboard appraisal for EVE items across major trade hubs.',
    steps: [
      'Paste Items: Copy items from your EVE Hangar, Cargo, Contract, or Assets window (Ctrl+C) and paste here (Ctrl+V).',
      'Compare Hubs: Switch between Jita, Amarr, Dodixie, Rens, and Hek to compare Buy, Sell, and Split totals plus total m³ volume.'
    ]
  },
  'lp-conversion': {
    title: 'LP Conversion',
    summary: 'Calculate the highest ISK-per-LP offers in any NPC Loyalty Point store.',
    steps: [
      'Pick an NPC Corp: Search for any NPC corporation or select from popular LP stores.',
      'Compare Payouts: Evaluate Instant Buy vs Sell Order ISK/LP after deducting ISK fees and required trade-in items.'
    ]
  },
  'skill-monitor': {
    title: 'Skill Monitor',
    summary: 'Track your active skill training queue, SP/hour rate, attributes, implants, and exact completion timers.',
    steps: [
      'Inspect Queue: Select any registered pilot to view their currently training skill, live countdown, attributes, implants, and full queue timeline.'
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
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
