import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  KILLBOARD_DISMISS_EVENT,
  clearAllKillboardKills,
  dismissSingleKillboardKill,
  filterVisibleKills,
  loadKillboardDismissed,
  type KillboardDismissState
} from './killboardDismiss';
import {
  Crosshair,
  ExternalLink,
  History,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  Volume2,
  X
} from 'lucide-react';
import { useAccounts } from '@/core/contexts/AccountContext';
import { sortCharactersByName } from '@/core/hooks/useSyncedPilot';
import { ALERT_SOUND_OPTIONS, playAlertSound } from '@/core/utils/alertSounds';
import type { InvTypeRow, SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import type {
  AlertSoundId,
  HistoricalKillEntityKind,
  KillClassification,
  KillEntityKind,
  KillTrackerGroupDto,
  KillTrackerRuleDto,
  KillmailRow
} from '@shared/types/modules-data';
import { EveIcon } from '@/core/components/EveIcon';
import { SortableHeader, type SortDirection } from '@/core/components/SortableHeader';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { formatIsk, getSecurityColorClass } from '@/core/utils/format';

const CLASS_BADGE_STYLES: Record<KillClassification, string> = {
  GANK: 'border-red-500/60 bg-red-500/15 text-red-300',
  'PVE LOSS': 'border-amber-500/60 bg-amber-500/15 text-amber-300',
  SOLO: 'border-sky-500/60 bg-sky-500/15 text-sky-300',
  'SMALL GANG': 'border-purple-500/60 bg-purple-500/15 text-purple-300',
  'FLEET/WAR': 'border-rose-500/60 bg-rose-500/15 text-rose-300'
};

const ENTITY_KIND_LABELS: Record<KillEntityKind, string> = {
  ship_type: 'Ship Type',
  ship_group: 'Ship Group',
  structure: 'Structure / MTU',
  character: 'Player',
  corporation: 'Corporation',
  alliance: 'Alliance',
  special_npc: 'Special NPC / Officer',
  solar_system: 'System',
  region: 'Region'
};

const SHIP_GROUP_PRESETS = [
  { id: 0, name: 'All of them' },
  { id: 29, name: 'Capsule' },
  { id: 31, name: 'Shuttle' },
  { id: 237, name: 'Corvette' },
  { id: 25, name: 'Frigate' },
  { id: 324, name: 'Assault Frigate' },
  { id: 830, name: 'Covert Ops' },
  { id: 893, name: 'Electronic Attack Ship' },
  { id: 1283, name: 'Expedition Frigate' },
  { id: 831, name: 'Interceptor' },
  { id: 1527, name: 'Logistics Frigate' },
  { id: 1001, name: 'Mining Frigate' },
  { id: 420, name: 'Destroyer' },
  { id: 1534, name: 'Command Destroyer' },
  { id: 541, name: 'Interdictor' },
  { id: 1002, name: 'Mining Destroyer' },
  { id: 1305, name: 'Tactical Destroyer' },
  { id: 26, name: 'Cruiser' },
  { id: 1972, name: 'Flag Cruiser' },
  { id: 358, name: 'Heavy Assault Cruiser' },
  { id: 894, name: 'Heavy Interdiction Cruiser' },
  { id: 832, name: 'Logistics Cruiser' },
  { id: 833, name: 'Recon Ship' },
  { id: 963, name: 'Strategic Cruiser' },
  { id: 419, name: 'Battlecruiser' },
  { id: 1201, name: 'Attack Battlecruiser' },
  { id: 540, name: 'Command Ship' },
  { id: 27, name: 'Battleship' },
  { id: 898, name: 'Black Ops' },
  { id: 900, name: 'Marauder' },
  { id: 28, name: 'Hauler' },
  { id: 1202, name: 'Blockade Runner' },
  { id: 380, name: 'Deep Space Transport' },
  { id: 463, name: 'Mining Barge' },
  { id: 543, name: 'Exhumer' },
  { id: 941, name: 'Industrial Command Ship' },
  { id: 513, name: 'Freighter' },
  { id: 902, name: 'Jump Freighter' },
  { id: 485, name: 'Dreadnought' },
  { id: 4594, name: 'Lancer Dreadnought' },
  { id: 547, name: 'Carrier' },
  { id: 1538, name: 'Force Auxiliary' },
  { id: 883, name: 'Capital Industrial Ship' },
  { id: 659, name: 'Supercarrier' },
  { id: 30, name: 'Titan' },
  { id: 9001, name: 'AT ships' }
];

type OfficerSecTag = 'hisec' | 'lowsec' | 'nullsec' | 'pochven';

interface OfficerPreset {
  name: string;
  faction: string;
  sec: OfficerSecTag;
  note: string;
}

const OFFICER_SEC_BADGE: Record<OfficerSecTag, { label: string; cls: string }> = {
  hisec: { label: 'HISEC', cls: 'border-emerald-500/60 bg-emerald-500/20 text-emerald-300' },
  lowsec: { label: 'LOWSEC', cls: 'border-amber-500/60 bg-amber-500/20 text-amber-300' },
  nullsec: { label: 'NULLSEC', cls: 'border-rose-500/60 bg-rose-500/20 text-rose-300' },
  pochven: { label: 'POCHVEN', cls: 'border-purple-500/60 bg-purple-500/20 text-purple-300' }
};

const OFFICER_PRESETS: OfficerPreset[] = [
  // Angel Cartel
  { name: 'Tobias Kruzhor', faction: 'Angel Cartel', sec: 'nullsec', note: 'Any nullsec in Curse' },
  { name: 'Gotan Kreiss', faction: 'Angel Cartel', sec: 'nullsec', note: 'Any nullsec in Curse' },
  { name: 'Hakim Stormare', faction: 'Angel Cartel', sec: 'nullsec', note: '-0.7 or lower Angel nullsec / Curse' },
  { name: 'Mizuro Cybon', faction: 'Angel Cartel', sec: 'nullsec', note: '-0.7 or lower Angel nullsec / Curse' },
  { name: 'Ramaku Basta', faction: 'Angel Cartel', sec: 'hisec', note: '0.5 hisec belts (Angel regions)' },
  { name: 'Sila Aajai', faction: 'Angel Cartel', sec: 'lowsec', note: '0.1-0.2 lowsec belts (Angel regions)' },
  { name: 'Rafik Zohar', faction: 'Angel Cartel', sec: 'lowsec', note: 'Lowsec Pirate Insurgency / LP' },
  // Guristas Pirates
  { name: 'Estamel Tharchon', faction: 'Guristas', sec: 'nullsec', note: 'Any nullsec in Venal' },
  { name: 'Vepas Minimala', faction: 'Guristas', sec: 'nullsec', note: 'Any nullsec in Venal' },
  { name: 'Thon Eney', faction: 'Guristas', sec: 'nullsec', note: '-0.7 or lower Guristas nullsec / Venal' },
  { name: 'Kaikka Peunato', faction: 'Guristas', sec: 'nullsec', note: '-0.7 or lower Guristas nullsec / Venal' },
  { name: 'Panola Paatama', faction: 'Guristas', sec: 'hisec', note: '0.5 hisec belts (Guristas regions)' },
  { name: 'Hanaruwa Oittenen', faction: 'Guristas', sec: 'lowsec', note: '0.1-0.2 lowsec belts (Guristas regions)' },
  { name: 'Hakuzosu', faction: 'Guristas', sec: 'lowsec', note: 'Lowsec Pirate Insurgency / LP' },
  // Blood Raiders
  { name: 'Draclira Merlonne', faction: 'Blood Raiders', sec: 'nullsec', note: 'Any nullsec in Delve' },
  { name: 'Ahremen Arkah', faction: 'Blood Raiders', sec: 'nullsec', note: 'Any nullsec in Delve' },
  { name: 'Raysere Giant', faction: 'Blood Raiders', sec: 'nullsec', note: '-0.7 or lower Blood nullsec / Delve' },
  { name: 'Tairei Namazoth', faction: 'Blood Raiders', sec: 'nullsec', note: '-0.7 or lower Blood nullsec / Delve' },
  { name: 'Makra Ozman', faction: 'Blood Raiders', sec: 'hisec', note: '0.5 hisec belts (Blood regions)' },
  { name: 'Ryhad Sethrim', faction: 'Blood Raiders', sec: 'lowsec', note: '0.1-0.2 lowsec belts (Blood regions)' },
  { name: 'Kalorr Makur', faction: 'Blood Raiders', sec: 'lowsec', note: 'Non-belt / special spawn' },
  // Sansha's Nation
  { name: 'Chelm Soran', faction: "Sansha's Nation", sec: 'nullsec', note: 'Any nullsec in Stain' },
  { name: 'Vizan Ankonin', faction: "Sansha's Nation", sec: 'nullsec', note: 'Any nullsec in Stain' },
  { name: 'Selynne Mardakar', faction: "Sansha's Nation", sec: 'nullsec', note: '-0.7 or lower Sansha nullsec / Stain' },
  { name: 'Brokara Ryver', faction: "Sansha's Nation", sec: 'nullsec', note: '-0.7 or lower Sansha nullsec / Stain' },
  { name: 'Usaras Koirola', faction: "Sansha's Nation", sec: 'hisec', note: '0.5 hisec belts (Sansha regions)' },
  { name: 'Nija Zufa', faction: "Sansha's Nation", sec: 'lowsec', note: '0.1-0.2 lowsec belts (Sansha regions)' },
  // Serpentis
  { name: 'Cormack Vaaja', faction: 'Serpentis', sec: 'nullsec', note: 'Any nullsec in Fountain' },
  { name: 'Setele Schellan', faction: 'Serpentis', sec: 'nullsec', note: 'Any nullsec in Fountain' },
  { name: 'Tuvan Orth', faction: 'Serpentis', sec: 'nullsec', note: '-0.7 or lower Serpentis nullsec / Fountain' },
  { name: 'Brynn Jerdola', faction: 'Serpentis', sec: 'nullsec', note: '-0.7 or lower Serpentis nullsec / Fountain' },
  { name: 'Asine Hitama', faction: 'Serpentis', sec: 'hisec', note: '0.5 hisec belts (Serpentis regions)' },
  { name: 'Gara Minsk', faction: 'Serpentis', sec: 'lowsec', note: '0.1-0.2 lowsec belts (Serpentis regions)' },
  // Rogue Drones, Triglavian, EDENCOM & Drifters
  { name: 'Unit W-634', faction: 'Rogue Drones', sec: 'nullsec', note: '-0.7 or lower Drone Regions' },
  { name: 'Unit P-343554', faction: 'Rogue Drones', sec: 'nullsec', note: '-0.7 or lower Drone Regions' },
  { name: 'Unit F-435454', faction: 'Rogue Drones', sec: 'nullsec', note: '-0.7 or lower Drone Regions' },
  { name: 'Unit D-34343', faction: 'Rogue Drones', sec: 'nullsec', note: '-0.7 or lower Drone Regions' },
  { name: 'Zorya Triglav', faction: 'Triglavian', sec: 'pochven', note: '-1.0 (Pochven)' },
  { name: 'Kasiha Valkanir', faction: 'EDENCOM', sec: 'lowsec', note: 'Lowsec / LP store (non-belt)' },
  { name: 'Allecto Tyrannos', faction: 'Drifters', sec: 'pochven', note: '-1.0 (Siege of Zarzakh)' },
  { name: 'Magaera Tyrannos', faction: 'Drifters', sec: 'pochven', note: '-1.0 (Siege of Zarzakh)' },
  { name: 'Tisphone Tyrannos', faction: 'Drifters', sec: 'pochven', note: '-1.0 (Siege of Zarzakh)' },
  { name: 'Tyrannos Strategos', faction: 'Drifters', sec: 'pochven', note: '-1.0 (Siege of Zarzakh)' }
];

const SEC_SORT_ORDER: Record<OfficerSecTag, number> = {
  hisec: 0,
  lowsec: 1,
  nullsec: 2,
  pochven: 3
};

const SORTED_OFFICER_PRESETS = [...OFFICER_PRESETS].sort(
  (a, b) => SEC_SORT_ORDER[a.sec] - SEC_SORT_ORDER[b.sec] || a.name.localeCompare(b.name)
);

type StructureCategory = 'upwell' | 'sov_planetary' | 'deployables';

interface StructurePreset {
  label: string;
  searchName: string;
  category: StructureCategory;
}

const STRUCTURE_CATEGORY_LABELS: Record<StructureCategory, string> = {
  upwell: 'Upwell Structures',
  sov_planetary: 'Sov & Planetary',
  deployables: 'Deployables & Mobile'
};

const STRUCTURE_PRESETS: StructurePreset[] = [
  // Upwell Structures
  { label: 'Astrahus', searchName: 'Astrahus', category: 'upwell' },
  { label: 'Fortizar', searchName: 'Fortizar', category: 'upwell' },
  { label: 'Keepstar', searchName: 'Keepstar', category: 'upwell' },
  { label: "'Draccous' Fortizar", searchName: "'Draccous' Fortizar", category: 'upwell' },
  { label: "'Horizon' Fortizar", searchName: "'Horizon' Fortizar", category: 'upwell' },
  { label: "'Marginis' Fortizar", searchName: "'Marginis' Fortizar", category: 'upwell' },
  { label: "'Moreau' Fortizar", searchName: "'Moreau' Fortizar", category: 'upwell' },
  { label: "'Prometheus' Fortizar", searchName: "'Prometheus' Fortizar", category: 'upwell' },
  { label: 'Raitaru', searchName: 'Raitaru', category: 'upwell' },
  { label: 'Azbel', searchName: 'Azbel', category: 'upwell' },
  { label: 'Sotiyo', searchName: 'Sotiyo', category: 'upwell' },
  { label: 'Athanor', searchName: 'Athanor', category: 'upwell' },
  { label: 'Tatara', searchName: 'Tatara', category: 'upwell' },
  { label: 'Metenox Moon Drill', searchName: 'Metenox Moon Drill', category: 'upwell' },
  { label: 'Ansiblex Jump Gate', searchName: 'Ansiblex Jump Gate', category: 'upwell' },
  { label: 'Pharolynx Cyno Beacon', searchName: 'Pharolynx Cyno Beacon', category: 'upwell' },
  { label: 'Tenebrex Cyno Jammer', searchName: 'Tenebrex Cyno Jammer', category: 'upwell' },
  // Sovereignty & Planetary Structures
  { label: 'Sovereignty Hub', searchName: 'Sovereignty Hub', category: 'sov_planetary' },
  { label: 'Orbital Skyhook', searchName: 'Orbital Skyhook', category: 'sov_planetary' },
  { label: 'Customs Office (POCO)', searchName: 'Customs Office', category: 'sov_planetary' },
  { label: 'Territorial Claim Unit (Legacy)', searchName: 'Territorial Claim Unit', category: 'sov_planetary' },
  { label: 'Infrastructure Hub (Legacy)', searchName: 'Infrastructure Hub', category: 'sov_planetary' },
  // Personal Deployables & Mobile Structures
  { label: 'Mobile Tractor Unit', searchName: 'Mobile Tractor Unit', category: 'deployables' },
  { label: "'Packrat' Mobile Tractor Unit", searchName: "'Packrat' Mobile Tractor Unit", category: 'deployables' },
  { label: "'Magpie' Mobile Tractor Unit", searchName: "'Magpie' Mobile Tractor Unit", category: 'deployables' },
  { label: 'Consortium Mobile Tractor Unit', searchName: 'Consortium Mobile Tractor Unit', category: 'deployables' },
  { label: 'Mobile Sanguine Harvester', searchName: 'Mobile Sanguine Harvester', category: 'deployables' },
  { label: 'Mobile Depot', searchName: 'Mobile Depot', category: 'deployables' },
  { label: "'Wetu' Mobile Depot", searchName: "'Wetu' Mobile Depot", category: 'deployables' },
  { label: "'Yurt' Mobile Depot", searchName: "'Yurt' Mobile Depot", category: 'deployables' },
  { label: 'Mobile Cynosural Inhibitor', searchName: 'Mobile Cynosural Inhibitor', category: 'deployables' },
  { label: 'Mobile Scan Inhibitor', searchName: 'Mobile Scan Inhibitor', category: 'deployables' },
  { label: 'Mobile Micro Jump Unit', searchName: 'Mobile Micro Jump Unit', category: 'deployables' },
  { label: 'Mobile Small Warp Disruptor I', searchName: 'Mobile Small Warp Disruptor I', category: 'deployables' },
  { label: 'Mobile Small Warp Disruptor II', searchName: 'Mobile Small Warp Disruptor II', category: 'deployables' },
  { label: 'Mobile Medium Warp Disruptor I', searchName: 'Mobile Medium Warp Disruptor I', category: 'deployables' },
  { label: 'Mobile Medium Warp Disruptor II', searchName: 'Mobile Medium Warp Disruptor II', category: 'deployables' },
  { label: 'Mobile Large Warp Disruptor I', searchName: 'Mobile Large Warp Disruptor I', category: 'deployables' },
  { label: 'Mobile Large Warp Disruptor II', searchName: 'Mobile Large Warp Disruptor II', category: 'deployables' },
  { label: "'Encounter' Surveillance System", searchName: 'Encounter Surveillance System', category: 'deployables' },
  { label: 'Mobile Siphon Unit', searchName: 'Mobile Siphon Unit', category: 'deployables' },
  { label: 'CONCORD Rogue Analysis Beacon (CRAB)', searchName: 'CONCORD Rogue Analysis Beacon', category: 'deployables' }
];

interface KillboardModuleProps extends ModuleProps {
  onJumpToLookup?: (target: { kind: HistoricalKillEntityKind; id: number; name?: string }) => void;
}

export function KillboardModule({ onJumpToLookup }: KillboardModuleProps) {
  const { characters, accounts } = useAccounts();
  const [search, setSearch] = useState('');
  const [quickAccountId, setQuickAccountId] = useState<string>('');
  const [quickCharId, setQuickCharId] = useState<string>('');
  const [officerSecFilter, setOfficerSecFilter] = useState<'all' | OfficerSecTag>('all');
  const [structureCatFilter, setStructureCatFilter] = useState<'all' | StructureCategory>('all');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<number | null>(null);
  const [kills, setKills] = useState<KillmailRow[]>([]);
  const [groups, setGroups] = useState<KillTrackerGroupDto[]>([]);
  const [allRegions, setAllRegions] = useState<Array<{ regionId: number; regionName: string }>>([]);
  const [confirmDeleteGroupId, setConfirmDeleteGroupId] = useState<number | null>(null);
  const [confirmClearKillsOpen, setConfirmClearKillsOpen] = useState(false);

  // Setup Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<number | undefined>(undefined);
  const [gName, setGName] = useState('');
  const [gDesc, setGDesc] = useState('');
  const [gOriginQuery, setGOriginQuery] = useState('');
  const [gOriginHits, setGOriginHits] = useState<SolarSystemRow[]>([]);
  const [gOriginId, setGOriginId] = useState<number | null>(null);
  const [gOriginName, setGOriginName] = useState<string | null>(null);
  const [gMaxJumps, setGMaxJumps] = useState('5');
  const [gRole, setGRole] = useState<KillTrackerGroupDto['roleFilter']>('both');
  const [gSec, setGSec] = useState<KillTrackerGroupDto['secFilter']>('all');
  const [gActivity, setGActivity] = useState<KillTrackerGroupDto['activityFilter']>('all');
  const [gEntityMatchMode, setGEntityMatchMode] = useState<'any' | 'all'>('any');
  const [gMinIskM, setGMinIskM] = useState('');
  const [gNotify, setGNotify] = useState(true);
  const [gSound, setGSound] = useState<AlertSoundId>('ping');
  const [gShowInOverlay, setGShowInOverlay] = useState(true);
  const [gRules, setGRules] = useState<KillTrackerRuleDto[]>([]);

  // Location picker inside Setup Modal
  const [locKind, setLocKind] = useState<'solar_system' | 'region'>('solar_system');
  const [locQuery, setLocQuery] = useState('');
  const [locSysHits, setLocSysHits] = useState<SolarSystemRow[]>([]);
  const [locPasteText, setLocPasteText] = useState('');

  useEffect(() => {
    if (locKind !== 'solar_system' || locQuery.length < 2) {
      setLocSysHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(async () => {
      const hits = await window.eveLens.sde.searchSystems(locQuery, 8);
      if (!cancelled) setLocSysHits(hits);
    }, 180);
  return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [locKind, locQuery]);

  // Entity picker inside Setup Modal
  const [ruleKind, setRuleKind] = useState<KillEntityKind | 'own_pilots'>('ship_type');
  const [ruleQuery, setRuleQuery] = useState('');
  const [sdeRuleHits, setSdeRuleHits] = useState<InvTypeRow[]>([]);
  const [esiRuleHits, setEsiRuleHits] = useState<Array<{ id: number; name: string }>>([]);
  const [resolvingEsi, setResolvingEsi] = useState(false);

  useEffect(() => {
    if (
      ruleKind !== 'character' &&
      ruleKind !== 'corporation' &&
      ruleKind !== 'alliance'
    ) {
      return;
    }
    const q = ruleQuery.trim();
    if (q.length < 3) {
      setEsiRuleHits([]);
      return;
    }
    const timer = window.setTimeout(() => {
      setResolvingEsi(true);
      void window.eveLens.killboard
        .resolveEntityNames(ruleKind, q)
        .then((hits) => setEsiRuleHits(hits.slice(0, 12)))
        .catch(() => {})
        .finally(() => setResolvingEsi(false));
    }, 280);
  return () => window.clearTimeout(timer);
  }, [ruleKind, ruleQuery]);

  const refresh = useCallback(async () => {
    const [recent, groupList] = await Promise.all([
      window.eveLens.killboard.getRecent(100, search, selectedGroupFilter),
      window.eveLens.killboard.listGroups()
    ]);
    setKills(recent);
    setGroups(groupList);
  }, [search, selectedGroupFilter]);

  useEffect(() => {
    void refresh();
    void window.eveLens.nav.listRegions().then(setAllRegions);
    const unsubKill = window.eveLens.killboard.onNewKill((kill) => {
      if (
        selectedGroupFilter === null ||
        kill.matchedGroupIds?.includes(selectedGroupFilter)
      ) {
        setKills((prev) => [kill, ...prev].slice(0, 120));
      }
    });
    const unsubPop = window.eveLens.killboard.onPopoutGroupChanged(() => {
      void window.eveLens.killboard.listGroups().then(setGroups);
    });
  return () => {
      unsubKill();
      unsubPop();
    };
  }, [refresh, selectedGroupFilter]);

  const openAddModal = () => {
    setEditingGroupId(undefined);
    setGName('');
    setGDesc('');
    setGOriginQuery('');
    setGOriginHits([]);
    setGOriginId(null);
    setGOriginName(null);
    setGMaxJumps('5');
    setGRole('both');
    setGSec('all');
    setGActivity('all');
    setGEntityMatchMode('any');
    setGMinIskM('');
    setGNotify(true);
    setGShowInOverlay(true);
    setGSound('ping');
    setGRules([]);
    setLocQuery('');
    setLocSysHits([]);
    setLocPasteText('');
    setRuleQuery('');
    setSdeRuleHits([]);
    setEsiRuleHits([]);
    setModalOpen(true);
  };

  const openEditModal = (g: KillTrackerGroupDto) => {
    setEditingGroupId(g.id);
    setGName(g.name);
    setGDesc(g.description);
    setGOriginQuery(g.originSystemName ?? '');
    setGOriginHits([]);
    setGOriginId(g.originSystemId);
    setGOriginName(g.originSystemName);
    setGMaxJumps(g.maxJumps !== null ? String(g.maxJumps) : '5');
    setGRole(g.roleFilter);
    setGSec(g.secFilter);
    setGActivity(g.activityFilter);
    setGEntityMatchMode(g.entityMatchMode ?? 'any');
    setGMinIskM(g.minIsk > 0 ? String(Math.round(g.minIsk / 1_000_000)) : '');
    setGNotify(g.desktopNotify);
    setGShowInOverlay(Boolean(g.isPopoutActive));
    try {
      const map = JSON.parse(localStorage.getItem('eveLens:kbTrackerSounds') || '{}') as Record<string, AlertSoundId>;
      setGSound(map[String(g.id)] ?? (g.audioAlert ? 'ping' : 'none'));
    } catch {
      setGSound(g.audioAlert ? 'ping' : 'none');
    }
    setGRules(g.rules);
    setLocQuery('');
    setLocSysHits([]);
    setLocPasteText('');
    setRuleQuery('');
    setSdeRuleHits([]);
    setEsiRuleHits([]);
    setModalOpen(true);
  };

  const addRule = (rule: KillTrackerRuleDto) => {
    setGRules((prev) =>
      prev.some((r) => r.matchKind === rule.matchKind && r.targetId === rule.targetId)
        ? prev
        : [...prev, rule]
    );
  };

  const handlePasteSystems = async () => {
    const names = locPasteText
      .split(/[\r\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const name of names) {
      const hits = await window.eveLens.sde.searchSystems(name, 5);
      const exact = hits.find((h) => h.solarSystemName.toLowerCase() === name.toLowerCase()) ?? hits[0];
      if (exact) {
        addRule({
          matchKind: 'solar_system',
          targetId: exact.solarSystemId,
          targetName: exact.solarSystemName
        });
      }
    }
    setLocPasteText('');
  };

  const handleRuleSearchChange = async (q: string) => {
    setRuleQuery(q);
    setEsiRuleHits([]);
    if (q.trim().length < 2) {
      setSdeRuleHits([]);
      return;
    }
    if (ruleKind === 'ship_type' || ruleKind === 'structure' || ruleKind === 'special_npc') {
      const hits = await window.eveLens.sde.searchTypes(q, 35);
      const filtered = hits.filter((t) => {
        if (ruleKind === 'ship_type') return t.categoryId === 6;
        if (ruleKind === 'structure') {
  return (
            t.categoryId === 65 ||
            t.categoryId === 22 ||
            t.categoryId === 23 ||
            t.categoryId === 40 ||
            /mobile tractor|depot|citadel|azbel|athanor|tatara|raitaru|fortizar|keepstar|astrahus/i.test(
              t.typeName
            )
          );
        }
        return t.categoryId === 11;
      });
      setSdeRuleHits(filtered.slice(0, 12));
    } else {
      setSdeRuleHits([]);
    }
  };

  const handleResolveEsiEntity = async () => {
    if (ruleKind !== 'character' && ruleKind !== 'corporation' && ruleKind !== 'alliance') return;
    if (!ruleQuery.trim()) return;
    setResolvingEsi(true);
    try {
      const hits = await window.eveLens.killboard.resolveEntityNames(ruleKind, ruleQuery.trim());
      setEsiRuleHits(hits);
    } finally {
      setResolvingEsi(false);
    }
  };

  const handleSaveGroup = async () => {
    const parsedIskM = Number(gMinIskM.trim());
    const minIsk = gMinIskM.trim() && Number.isFinite(parsedIskM) && parsedIskM > 0 ? parsedIskM * 1_000_000 : 0;
    const updated = await window.eveLens.killboard.saveGroup({
      id: editingGroupId,
      name: gName.trim() || 'Tracked Group',
      description: gDesc.trim(),
      originSystemId: gOriginId,
      originSystemName: gOriginName,
      maxJumps: gOriginId !== null ? Math.max(0, Number(gMaxJumps) || 0) : null,
      roleFilter: gRole,
      secFilter: gSec,
      activityFilter: gActivity,
      entityMatchMode: gEntityMatchMode,
      minIsk,
      audioAlert: gSound !== 'none',
      desktopNotify: gNotify,
      enabled: true,
      rules: gRules
    });
    let finalGroups = updated;
    const targetId =
      editingGroupId ??
      (updated.length > 0 ? updated[updated.length - 1].id : null);
    if (targetId !== null) {
      finalGroups = await window.eveLens.killboard.setPopoutGroup(targetId, gShowInOverlay);
    }
    try {
      const map = JSON.parse(localStorage.getItem('eveLens:kbTrackerSounds') || '{}') as Record<string, AlertSoundId>;
      if (targetId !== null) {
        map[String(targetId)] = gSound;
        localStorage.setItem('eveLens:kbTrackerSounds', JSON.stringify(map));
      }
    } catch {
      // ignore
    }
    setGroups(finalGroups);
    setModalOpen(false);
  };

  const locationRules = gRules.filter((r) => r.matchKind === 'solar_system' || r.matchKind === 'region');
  const entityRules = gRules.filter((r) => r.matchKind !== 'solar_system' && r.matchKind !== 'region');
  const regionHits =
    locKind === 'region' && locQuery.trim().length >= 2
      ? allRegions
          .filter((r) => r.regionName.toLowerCase().includes(locQuery.trim().toLowerCase()))
          .slice(0, 8)
      : [];

  const [dismissedState, setDismissedState] = useState<KillboardDismissState>(() =>
    loadKillboardDismissed()
  );

  useEffect(() => {
    const sync = () => setDismissedState(loadKillboardDismissed());
    const onStorage = (e: StorageEvent) => {
      if (e.key === 'eveLens:killboardDismissed') sync();
    };
    window.addEventListener(KILLBOARD_DISMISS_EVENT, sync);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(KILLBOARD_DISMISS_EVENT, sync);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const visibleKills = useMemo(
    () => filterVisibleKills(kills, dismissedState),
    [kills, dismissedState]
  );

  type KillSortField = 'victimShipName' | 'solarSystemName' | 'classification' | 'attackerCount' | 'totalValue' | 'killmailTime';
  const [sortField, setSortField] = useState<KillSortField>('killmailTime');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');

  const handleSort = (field: KillSortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir(field === 'victimShipName' || field === 'solarSystemName' || field === 'classification' ? 'asc' : 'desc');
    }
  };

  const sortedVisibleKills = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...visibleKills].sort((a, b) => {
      switch (sortField) {
        case 'victimShipName':
          return a.victimShipName.localeCompare(b.victimShipName) * dir;
        case 'solarSystemName':
          return a.solarSystemName.localeCompare(b.solarSystemName) * dir;
        case 'classification':
          return (a.classification ?? 'SMALL GANG').localeCompare(b.classification ?? 'SMALL GANG') * dir;
        case 'attackerCount':
          return (a.attackerCount - b.attackerCount) * dir;
        case 'totalValue':
          return (a.totalValue - b.totalValue) * dir;
        case 'killmailTime':
        default:
          return (a.killmailTime - b.killmailTime) * dir;
      }
    });
  }, [visibleKills, sortField, sortDir]);

  return (
    <div className="flex h-full flex-col gap-3 p-4 overflow-hidden">
      {/* Top Bar */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <Crosshair className="h-4 w-4 text-eve-accent" />
          <span className="text-xs font-semibold uppercase tracking-wider">
            Live Kill Tracker (Tracked Entities Only)
          </span>
        </div>

        <div className="flex items-center gap-2">
          <select
            value={selectedGroupFilter ?? ''}
            onChange={(e) => setSelectedGroupFilter(e.target.value ? Number(e.target.value) : null)}
            className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text"
          >
            <option value="">All Tracked Groups</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-eve-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter system or ship..."
              className="border border-eve-border bg-eve-bg py-1 pl-8 pr-3 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            <Plus className="h-3.5 w-3.5" />
            Add New
          </button>
        </div>
      </div>

      {/* Main Split: Matched Kills + Tracker Groups */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Matched Killmail Feed */}
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-8">
          <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
            <span>Matched Killmails ({visibleKills.length})</span>
            <div className="flex items-center gap-3">
              <span className="text-[10px] font-normal text-eve-muted">Click any kill to open on zKillboard</span>
              {visibleKills.length > 0 && (
                <button
                  type="button"
                  onClick={() => setConfirmClearKillsOpen(true)}
                  className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[10px] font-semibold normal-case text-eve-muted hover:border-eve-danger/60 hover:text-eve-danger"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
          <div className="flex-1 overflow-auto">
            {visibleKills.length === 0 ? (
              <div className="flex h-full items-center justify-center p-8 text-center text-xs text-eve-muted">
                {groups.length === 0
                  ? 'Click "Add New" to create a Tracker Group (systems, regions, ships, structures/MTUs, pilots, corps, alliances, or officers).'
                  : 'Listening live for killmails matching your active Tracker Groups...'}
              </div>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                  <tr className="border-b border-eve-border">
                    <SortableHeader label="Ship / Loss" field="victimShipName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="System" field="solarSystemName" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="Type" field="classification" activeField={sortField} direction={sortDir} onSort={handleSort} />
                    <SortableHeader label="Pilots" field="attackerCount" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                    <SortableHeader label="Est. Value" field="totalValue" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                    <SortableHeader label="Time" field="killmailTime" activeField={sortField} direction={sortDir} onSort={handleSort} align="right" />
                    <th className="w-8 px-2 py-2 text-center"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-eve-border/50">
                  {sortedVisibleKills.map((k) => {
                    const cls = k.classification ?? 'SMALL GANG';
  return (
                      <tr
                        key={k.killmailId}
                        onClick={() =>
                          void window.eveLens.app.openExternal(`https://zkillboard.com/kill/${k.killmailId}/`)
                        }
                        className="cursor-pointer hover:bg-eve-elevated/60"
                      >
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-2">
                            <EveIcon path={`types/${k.victimShipTypeId}/icon?size=64`} size={24} alt={k.victimShipName} />
                            <span className="font-medium text-eve-text">{k.victimShipName}</span>
                            {onJumpToLookup && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onJumpToLookup({
                                      kind: 'ship_type',
                                      id: k.victimShipTypeId,
                                      name: k.victimShipName
                                    });
                                  }}
                                  className="p-0.5 text-eve-muted hover:bg-eve-panel hover:text-eve-accent"
                                  title={`Lookup ${k.victimShipName} in Killboard Lookup`}
                                >
                                  <History className="h-3 w-3" />
                                </button>
                                {k.victimCharacterId && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onJumpToLookup({
                                        kind: 'character',
                                        id: k.victimCharacterId!
                                      });
                                    }}
                                    className="p-0.5 text-eve-muted hover:bg-eve-panel hover:text-eve-accent"
                                    title="Lookup victim pilot in Killboard Lookup"
                                  >
                                    <User className="h-3 w-3" />
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-eve-text">{k.solarSystemName}</span>
                            <span className={`num-mono text-[11px] ${getSecurityColorClass(k.security)}`}>
                              {k.security.toFixed(1)}
                            </span>
                            {onJumpToLookup && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onJumpToLookup({
                                    kind: 'solar_system',
                                    id: k.solarSystemId,
                                    name: k.solarSystemName
                                  });
                                }}
                                className="p-0.5 text-eve-muted hover:bg-eve-panel hover:text-eve-accent"
                                title={`Lookup ${k.solarSystemName} in Killboard Lookup`}
                              >
                                <History className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          <span className={`border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${CLASS_BADGE_STYLES[cls]}`}>
                            {cls}
                          </span>
                        </td>
                        <td className="num-mono px-3 py-2 text-right text-eve-muted">
                          {k.attackerCount}
                        </td>
                        <td className="num-mono px-3 py-2 text-right font-semibold text-eve-accent">
                          {formatIsk(k.totalValue, true)}
                        </td>
                        <td className="num-mono px-3 py-2 text-right text-[11px] text-eve-muted">
                          <div className="inline-flex items-center gap-1.5">
                            <span>{new Date(k.killmailTime).toLocaleTimeString()}</span>
                            <ExternalLink className="h-3 w-3 text-eve-muted/70" />
                          </div>
                        </td>
                        <td className="px-2 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => dismissSingleKillboardKill(k.killmailId)}
                            title="Clear this kill"
                            className="px-1 text-xs font-bold text-eve-muted hover:text-eve-danger"
                          >
                            ×
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Tracker Groups */}
        <div className="photon-panel flex min-h-0 flex-col lg:col-span-4">
          <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
            <span>Tracker Groups ({groups.length})</span>
          </div>
          <div className="flex-1 space-y-2 overflow-y-auto p-3 text-xs">
            {groups.length === 0 ? (
              <div className="text-eve-muted">No tracker groups configured yet.</div>
            ) : (
              groups.map((g) => (
                <div
                  key={g.id}
                  className={`space-y-2 border p-2.5 ${
                    g.isPopoutActive
                      ? 'border-eve-accent/70 bg-eve-accent-muted/15'
                      : 'border-eve-border bg-eve-bg/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-eve-text">{g.name}</span>
                        {!g.enabled && (
                          <span className="border border-eve-border px-1 text-[9px] uppercase text-eve-muted">
                            Paused
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] text-eve-muted">
                        {g.originSystemName ? `Within ${g.maxJumps ?? 0}j of ${g.originSystemName}` : 'All New Eden'}
                        {' · '}
                        {g.secFilter.toUpperCase()}
                        {' · '}
                        {g.activityFilter.replace('_', ' ').toUpperCase()}
                        {g.minIsk > 0 ? ` · ≥${formatIsk(g.minIsk, true)}` : ''}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(g)}
                        title="Edit Group"
                        className="p-1 text-eve-muted hover:text-eve-accent"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteGroupId(g.id)}
                        title="Delete Group"
                        className="p-1 text-eve-muted hover:text-eve-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  {g.rules.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {g.rules.map((r, idx) => (
                        <span
                          key={`${r.matchKind}-${r.targetId}-${idx}`}
                          className={`border px-1.5 py-0.5 text-[10px] ${
                            r.matchKind === 'solar_system' || r.matchKind === 'region'
                              ? 'border-sky-500/40 bg-sky-500/10 text-sky-200'
                              : 'border-eve-border bg-eve-panel text-eve-text'
                          }`}
                        >
                          <span className="opacity-70">{ENTITY_KIND_LABELS[r.matchKind]}:</span>{' '}
                          {r.targetName}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t border-eve-border/60 pt-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-eve-muted">
                      <input
                        type="checkbox"
                        checked={g.enabled}
                        onChange={async (e) => {
                          setGroups(
                            await window.eveLens.killboard.saveGroup({
                              ...g,
                              enabled: e.target.checked
                            })
                          );
                        }}
                        className="accent-[var(--eve-accent)]"
                      />
                      Active
                    </label>

                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-eve-text">
                      <input
                        type="checkbox"
                        checked={g.isPopoutActive}
                        onChange={async (e) => {
                          const updated = await window.eveLens.killboard.setPopoutGroup(
                            g.id,
                            e.target.checked
                          );
                          setGroups(updated);
                        }}
                        className="accent-[var(--eve-accent)]"
                      />
                      Show in Overlay
                    </label>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Add / Edit Tracker Group Setup Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="photon-panel flex max-h-[92vh] w-full max-w-3xl flex-col shadow-2xl">
            <div className="photon-header flex items-center justify-between px-4 py-2.5">
              <span className="text-xs font-semibold uppercase tracking-wider">
                {editingGroupId ? 'Edit Tracker Group' : 'New Kill Tracker Group'}
              </span>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto p-4 text-xs">
              {/* 1. Basics */}
              <div className="space-y-1">
                <label className="block space-y-1">
                  <span className="text-[10px] uppercase text-eve-muted">Group Name</span>
                  <input
                    type="text"
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="e.g. Jita & Amarr High-Value Kills"
                    className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                  />
                </label>
              </div>

              {/* 2. Locations Scope */}
              <div className="space-y-2 border border-eve-border bg-eve-bg/60 p-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                    <MapPin className="h-3.5 w-3.5" />
                    Locations (Systems, Regions, or Jump Radius - Leave Empty for All New Eden)
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <select
                    value={locKind}
                    onChange={(e) => {
                      setLocKind(e.target.value as 'solar_system' | 'region');
                      setLocQuery('');
                      setLocSysHits([]);
                    }}
                    className="border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  >
                    <option value="solar_system">Solar System</option>
                    <option value="region">Region</option>
                  </select>

                  <div className="relative sm:col-span-2">
                    <input
                      type="text"
                      value={locQuery}
                      onChange={(e) => setLocQuery(e.target.value)}
                      placeholder={
                        locKind === 'solar_system'
                          ? 'Add system (e.g. Jita, Amarr)...'
                          : 'Add region (e.g. The Forge, Domain)...'
                      }
                      className="w-full border border-eve-border bg-eve-panel px-2.5 py-1 text-xs text-eve-text"
                    />
                    {(locSysHits.length > 0 || regionHits.length > 0) && (
                      <div className="photon-panel absolute left-0 right-0 top-full z-30 max-h-40 overflow-y-auto shadow-xl">
                        {locSysHits.map((s) => (
                          <button
                            key={s.solarSystemId}
                            type="button"
                            onClick={() => {
                              addRule({
                                matchKind: 'solar_system',
                                targetId: s.solarSystemId,
                                targetName: s.solarSystemName
                              });
                              setLocQuery('');
                              setLocSysHits([]);
                            }}
                            className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                          >
                            {s.solarSystemName} ({s.security.toFixed(1)})
                          </button>
                        ))}
                        {regionHits.map((r) => (
                          <button
                            key={r.regionId}
                            type="button"
                            onClick={() => {
                              addRule({
                                matchKind: 'region',
                                targetId: r.regionId,
                                targetName: r.regionName
                              });
                              setLocQuery('');
                            }}
                            className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                          >
                            {r.regionName}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <select
                    value={gSec}
                    onChange={(e) => setGSec(e.target.value as KillTrackerGroupDto['secFilter'])}
                    className="w-full border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  >
                    <option value="all">All Security</option>
                    <option value="highsec">Hisec</option>
                    <option value="lowsec">Lowsec</option>
                    <option value="nullsec">Nullsec</option>
                    <option value="jspace">J-Space</option>
                    <option value="highsec_lowsec">Hisec &amp; Lowsec</option>
                    <option value="lowsec_nullsec">Lowsec &amp; Nullsec</option>
                  </select>
                </div>

                {locationRules.filter((r) => r.matchKind === 'solar_system').length === 1 && (
                  <div className="flex flex-wrap items-center gap-2 border border-eve-border/60 bg-eve-panel/50 px-2.5 py-1.5 text-xs">
                    <label className="flex items-center gap-2 text-eve-text">
                      <input
                        type="checkbox"
                        checked={gOriginId !== null}
                        onChange={(e) => {
                          const firstSys = locationRules.find((r) => r.matchKind === 'solar_system');
                          if (e.target.checked && firstSys) {
                            setGOriginId(firstSys.targetId);
                            setGOriginName(firstSys.targetName);
                          } else {
                            setGOriginId(null);
                            setGOriginName(null);
                          }
                        }}
                      />
                      <span>
                        Within{' '}
                        <input
                          type="number"
                          min={1}
                          max={25}
                          value={gMaxJumps}
                          onChange={(e) => setGMaxJumps(e.target.value)}
                          className="num-mono mx-1 w-12 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-center text-xs text-eve-text"
                        />{' '}
                        jumps from {locationRules.find((r) => r.matchKind === 'solar_system')?.targetName}
                      </span>
                    </label>
                  </div>
                )}

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={locPasteText}
                    onChange={(e) => setLocPasteText(e.target.value)}
                    placeholder="Paste system list (e.g. Jita, Amarr, Perimeter)..."
                    className="flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePasteSystems()}
                    className="border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
                  >
                    Add List
                  </button>
                </div>

                {locationRules.length > 0 && null}
              </div>

              {/* 3. Entities & Tactical Filters */}
              <div className="space-y-2 border border-eve-border bg-eve-bg/60 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                    Tracked Entities (Leave Empty to List All Kills in Selected Locations)
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="w-28 shrink-0 text-[10px] uppercase text-eve-muted">Type of alert</span>
                    <select
                      value={gRole}
                      onChange={(e) => setGRole(e.target.value as KillTrackerGroupDto['roleFilter'])}
                      className="flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                    >
                      <option value="both">Kills &amp; Losses</option>
                      <option value="losses_only">Losses Only</option>
                      <option value="kills_only">Kills Only</option>
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-28 shrink-0 text-[10px] uppercase text-eve-muted">Min Loss (M ISK)</span>
                    <input
                      type="number"
                      min={0}
                      value={gMinIskM}
                      onChange={(e) => setGMinIskM(e.target.value)}
                      placeholder="Leave empty for all values"
                      className="num-mono flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="w-28 shrink-0 text-[10px] uppercase text-eve-muted">Alert Sound</span>
                    <select
                      value={gSound}
                      onChange={(e) => setGSound(e.target.value as AlertSoundId)}
                      className="flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                    >
                      {ALERT_SOUND_OPTIONS.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => playAlertSound(gSound, 75)}
                      disabled={gSound === 'none'}
                      title="Test sound"
                      className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent disabled:opacity-40"
                    >
                      <Volume2 className="h-3 w-3" />
                      Test
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                    Entity
                  </span>
                  <select
                    value={ruleKind}
                    onChange={(e) => {
                      setRuleKind(e.target.value as KillEntityKind);
                      setRuleQuery('');
                      setSdeRuleHits([]);
                      setEsiRuleHits([]);
                    }}
                    className="border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text"
                  >
                    <option value="ship_type">Ship Type</option>
                    <option value="ship_group">Ship Group</option>
                    <option value="structure">Structure / MTU</option>
                    <option value="character">Player Name</option>
                    <option value="corporation">Corporation</option>
                    <option value="alliance">Alliance</option>
                    <option value="special_npc">Special NPC / Officer</option>
                    <option value="own_pilots">My Registered Characters</option>
                  </select>

                  {ruleKind !== 'own_pilots' && (
                    <div className="relative flex flex-1 gap-1.5">
                      <input
                        type="text"
                        value={ruleQuery}
                        onChange={(e) => void handleRuleSearchChange(e.target.value)}
                        placeholder={`Search ${ENTITY_KIND_LABELS[ruleKind]}...`}
                        className="flex-1 border border-eve-border bg-eve-panel px-2.5 py-1 text-xs text-eve-text"
                      />
                    {(ruleKind === 'character' || ruleKind === 'corporation' || ruleKind === 'alliance') && (
                      <button
                        type="button"
                        disabled={resolvingEsi}
                        onClick={() => void handleResolveEsiEntity()}
                        className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs text-eve-accent"
                      >
                        {resolvingEsi ? '...' : 'Lookup'}
                      </button>
                    )}

                    {(sdeRuleHits.length > 0 || esiRuleHits.length > 0) && (
                      <div className="photon-panel absolute left-0 right-0 top-full z-30 max-h-44 overflow-y-auto shadow-2xl">
                        {sdeRuleHits.map((t) => (
                          <button
                            key={t.typeId}
                            type="button"
                            onClick={() => {
                              addRule({
                                matchKind: ruleKind,
                                targetId: t.typeId,
                                targetName: t.typeName
                              });
                              setRuleQuery('');
                              setSdeRuleHits([]);
                            }}
                            className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                          >
                            <EveIcon path={`types/${t.typeId}/icon?size=64`} size={18} alt={t.typeName} />
                            <span className="truncate">{t.typeName}</span>
                          </button>
                        ))}
                        {esiRuleHits.map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => {
                              addRule({
                                matchKind: ruleKind,
                                targetId: e.id,
                                targetName: e.name
                              });
                              setRuleQuery('');
                              setEsiRuleHits([]);
                            }}
                            className="block w-full px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                          >
                            {e.name} <span className="num-mono text-[10px] text-eve-muted">#{e.id}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    </div>
                  )}
                </div>

                {ruleKind === 'own_pilots' && (
                  <div className="flex flex-wrap items-center gap-1.5 border border-eve-border/70 bg-eve-panel/60 p-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                      My Registered Characters:
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        for (const ch of characters) {
                          addRule({ matchKind: 'character', targetId: ch.characterId, targetName: ch.characterName });
                        }
                      }}
                      className="border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                    >
                      + All of them
                    </button>
                    {sortCharactersByName(characters).map((ch) => (
                      <button
                        key={ch.characterId}
                        type="button"
                        onClick={() =>
                          addRule({ matchKind: 'character', targetId: ch.characterId, targetName: ch.characterName })
                        }
                        className="border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-text hover:border-eve-accent"
                      >
                        + {ch.characterName}
                      </button>
                    ))}
                  </div>
                )}

                {ruleKind === 'ship_group' && (
                  <div className="flex flex-wrap items-center gap-1.5 border border-eve-border/70 bg-eve-panel/60 p-2">
                    {SHIP_GROUP_PRESETS.map((sg) => (
                      <button
                        key={sg.id}
                        type="button"
                        onClick={() => addRule({ matchKind: 'ship_group', targetId: sg.id, targetName: sg.name })}
                        className={`border px-2 py-0.5 text-[11px] hover:border-eve-accent ${
                          sg.id === 0
                            ? 'border-eve-accent/60 bg-eve-accent-muted font-semibold text-eve-accent'
                            : 'border-eve-border bg-eve-bg text-eve-text'
                        }`}
                      >
                        + {sg.name}
                      </button>
                    ))}
                  </div>
                )}

                {ruleKind === 'special_npc' && (
                  <div className="space-y-1.5 border border-eve-border/70 bg-eve-panel/40 p-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {(['all', 'hisec', 'lowsec', 'nullsec', 'pochven'] as const).map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setOfficerSecFilter(sec)}
                          className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            officerSecFilter === sec
                              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                          }`}
                        >
                          {sec === 'all' ? 'All' : OFFICER_SEC_BADGE[sec].label}
                        </button>
                      ))}
                    </div>
                    <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto pt-0.5">
                      {SORTED_OFFICER_PRESETS.filter(
                        (off) => officerSecFilter === 'all' || off.sec === officerSecFilter
                      ).map((off) => {
                        const secBadge = OFFICER_SEC_BADGE[off.sec];
  return (
                          <button
                            key={off.name}
                            type="button"
                            onClick={() => void handleRuleSearchChange(off.name)}
                            title={`${off.faction} - ${off.note}`}
                            className="inline-flex items-center gap-1 border border-eve-border bg-eve-panel px-1.5 py-0.5 text-[10px] text-eve-text hover:border-eve-accent hover:text-eve-accent"
                          >
                            <span className={`border px-1 py-0 text-[8px] font-bold ${secBadge.cls}`}>
                              {secBadge.label}
                            </span>
                            <span>+ {off.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {ruleKind === 'structure' && (
                  <div className="space-y-1.5 border border-eve-border/70 bg-eve-panel/40 p-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {(['all', 'upwell', 'sov_planetary', 'deployables'] as const).map((cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setStructureCatFilter(cat)}
                          className={`border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            structureCatFilter === cat
                              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                          }`}
                        >
                          {cat === 'all' ? 'All' : STRUCTURE_CATEGORY_LABELS[cat]}
                        </button>
                      ))}
                    </div>
                    <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto pt-0.5">
                      <button
                        type="button"
                        onClick={() => addRule({ matchKind: 'structure', targetId: 0, targetName: 'All of them' })}
                        className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-semibold text-eve-accent hover:border-eve-accent"
                      >
                        + All of them
                      </button>
                      {STRUCTURE_PRESETS.filter(
                        (st) => structureCatFilter === 'all' || st.category === structureCatFilter
                      ).map((st, idx) => (
                        <button
                          key={st.label}
                          type="button"
                          onClick={() => addRule({ matchKind: 'structure', targetId: idx + 1, targetName: st.label })}
                          className="border border-eve-border bg-eve-panel px-1.5 py-0.5 text-[10px] text-eve-text hover:border-eve-accent hover:text-eve-accent"
                        >
                          + {st.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Tracker Summary */}
              <div className="space-y-1 border border-eve-border bg-eve-bg/60 p-3 text-[11px]">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                  Tracker Summary
                </div>
                <div className="text-eve-text">
                  <strong>Locations:</strong>{' '}
                  {locationRules.length > 0 ? (
                    <span className="inline-flex flex-wrap gap-1.5">
                      {locationRules.map((r, idx) => (
                        <span key={`${r.matchKind}-${r.targetId}-${idx}`} className="inline-flex items-center gap-1 text-sky-300">
                          {r.targetName}
                          <button
                            type="button"
                            onClick={() =>
                              setGRules((prev) =>
                                prev.filter((x) => !(x.matchKind === r.matchKind && x.targetId === r.targetId))
                              )
                            }
                            className="text-eve-muted hover:text-eve-danger"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </span>
                  ) : (
                    'All New Eden'
                  )}
                  {gOriginId !== null && gOriginName ? ` (within ${gMaxJumps} jumps of ${gOriginName})` : ''}
                </div>
                <div className="text-eve-text">
                  <strong>Security:</strong> {gSec}
                </div>
                <div className="text-eve-text">
                  <strong>Type of alert:</strong> {gRole}
                </div>
                <div className="text-eve-text">
                  <strong>Min Loss:</strong>{' '}
                  {(() => {
                    const m = Number(gMinIskM);
                    if (!gMinIskM || !Number.isFinite(m) || m <= 0) return 'All values';
                    if (m >= 1_000_000) return `${(m / 1_000_000).toFixed(2).replace(/\.00$/, '')}T ISK`;
                    if (m >= 1_000) return `${(m / 1_000).toFixed(2).replace(/\.00$/, '')}B ISK`;
                    return `${m}M ISK`;
                  })()}
                </div>
                <div className="text-eve-text">
                  <strong>Entities:</strong>{' '}
                  {entityRules.length > 0 ? (
                    <span className="inline-flex flex-wrap gap-1.5">
                      {entityRules.map((r, idx) => (
                        <span key={`${r.matchKind}-${r.targetId}-${idx}`} className="inline-flex items-center gap-1 text-emerald-300">
                          {ENTITY_KIND_LABELS[r.matchKind]}: {r.targetName}
                          <button
                            type="button"
                            onClick={() =>
                              setGRules((prev) =>
                                prev.filter((x) => !(x.matchKind === r.matchKind && x.targetId === r.targetId))
                              )
                            }
                            className="text-eve-muted hover:text-eve-danger"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </span>
                  ) : (
                    'All Kills'
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-eve-text">
                  <input
                    type="checkbox"
                    checked={gNotify}
                    onChange={(e) => setGNotify(e.target.checked)}
                    className="accent-[var(--eve-accent)]"
                  />
                  Show Desktop Notification
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-eve-text">
                  <input
                    type="checkbox"
                    checked={gShowInOverlay}
                    onChange={(e) => setGShowInOverlay(e.target.checked)}
                    className="accent-[var(--eve-accent)]"
                  />
                  Show in overlay
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-eve-border px-4 py-2.5">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="border border-eve-border bg-eve-panel px-3 py-1 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleSaveGroup()}
                className="border border-eve-accent/60 bg-eve-accent-muted px-4 py-1 text-xs font-semibold text-eve-accent"
              >
                Save Tracker Group
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDeleteGroupId !== null}
        title="Delete Tracker Group"
        onCancel={() => setConfirmDeleteGroupId(null)}
        onConfirm={async () => {
          if (confirmDeleteGroupId !== null) {
            setGroups(await window.eveLens.killboard.deleteGroup(confirmDeleteGroupId));
            if (selectedGroupFilter === confirmDeleteGroupId) setSelectedGroupFilter(null);
          }
          setConfirmDeleteGroupId(null);
        }}
      />

      <ConfirmModal
        open={confirmClearKillsOpen}
        title="Clear Killboard Feed"
        message={`Dismiss all ${visibleKills.length} visible killmail(s) from the Killboard feed?`}
        confirmLabel="Clear Feed"
        variant="danger"
        onConfirm={() => {
          clearAllKillboardKills();
          setConfirmClearKillsOpen(false);
        }}
        onCancel={() => setConfirmClearKillsOpen(false)}
      />
    </div>
  );
}
