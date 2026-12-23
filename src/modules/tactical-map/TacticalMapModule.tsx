import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  LocateFixed,
  MapPin,
  Navigation,
  RefreshCw,
  RotateCcw,
  Search,
  Snowflake,
  Users
} from 'lucide-react';
import { KNOWN_ICE_SYSTEMS } from '@shared/constants/ice-systems';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import type {
  FleetMemberLocationDto,
  MapDataDto,
  MapSystemDto,
  IntelTrackerAlertEvent
} from '@shared/types/modules-data';
import { useNavigationState } from '@/core/contexts/NavigationStateContext';
import { TacticalMap3D } from './TacticalMap3D';
import { TacticalMapEve2D, type Eve2DStatToggles } from './TacticalMapEve2D';
import { useAccounts } from '@/core/contexts/AccountContext';
import { sortCharactersByName, useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import { getSecurityColorClass } from '@/core/utils/format';
import { computeSystemJumps, sortStationsByJumps } from './mapJumpUtils';
import {
  formatAutopilotStatus,
  getPilotName,
  resolveTargetPilotId
} from '@/core/utils/targetPilot';

function readMapPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`eveLens:map:${key}`);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeMapPref(key: string, value: unknown): void {
  try {
    localStorage.setItem(`eveLens:map:${key}`, JSON.stringify(value));
  } catch {
    // ignore
  }
}

function fuzzyScore(query: string, target: string): number {
  const q = query.trim().toLowerCase();
  const t = target.toLowerCase();
  if (!q) return 0;
  if (t === q) return 1000;
  if (t.startsWith(q)) return 800 - (t.length - q.length);
  const idx = t.indexOf(q);
  if (idx !== -1) return 600 - idx * 4 - (t.length - q.length);
  let qi = 0;
  let gaps = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      qi++;
    } else if (qi > 0) {
      gaps++;
    }
  }
  if (qi === q.length) return Math.max(10, 400 - gaps * 10 - (t.length - q.length));
  return 0;
}

type OverlayMode =
  | 'security'
  | 'shipKills'
  | 'podKills'
  | 'npcKills'
  | 'shipJumps'
  | 'sov'
  | 'fw'
  | 'incursions'
  | 'edencomTrig';
type MapStyle = 'cluster' | 'schematic' | 'eve2d' | '3d';

function secHex(sec: number): string {
  if (sec >= 0.9) return '#2FEFEF';
  if (sec >= 0.7) return '#48F078';
  if (sec >= 0.5) return '#E3F545';
  if (sec > 0.0) return '#F58E26';
  return '#EF4444';
}

function heatHex(val: number, maxVal: number): string {
  if (val <= 0 || maxVal <= 0) return '#334155';
  const ratio = Math.min(1, Math.log10(val + 1) / Math.log10(maxVal + 1));
  if (ratio > 0.75) return '#EF4444';
  if (ratio > 0.45) return '#F59E0B';
  if (ratio > 0.2) return '#00F0FF';
  return '#38BDF8';
}

function sovHex(allianceId: number | null): string {
  if (!allianceId) return '#334155';
  const hue = (allianceId * 137) % 360;
  return `hsl(${hue}, 70%, 55%)`;
}

function convexHull(points: Array<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  if (points.length <= 2) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Array<{ x: number; y: number }> = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Array<{ x: number; y: number }> = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function clampViewOffsets(
  offsetX: number,
  offsetY: number,
  zoom: number,
  w: number,
  h: number
): { offsetX: number; offsetY: number } {
  const pad = 48;
  const size = Math.max(100, Math.min(w, h) - pad * 2);
  // Allow generous pan margin (covers schematic 2.8x region layout and deep zoom on outer systems)
  const maxPanX = size * zoom * 1.65 + w * 0.6;
  const maxPanY = size * zoom * 1.65 + h * 0.6;
  return {
    offsetX: Math.max(-maxPanX, Math.min(maxPanX, offsetX)),
    offsetY: Math.max(-maxPanY, Math.min(maxPanY, offsetY))
  };
}

export function TacticalMapModule({ activeCharacterId }: ModuleProps) {
  const { characters } = useAccounts();
  const [mapCharId, setMapCharId] = useSyncedPilot();
  useEffect(() => {
    if (mapCharId === null && characters.length > 0) {
      setMapCharId(activeCharacterId ?? characters[0].characterId);
    }
  }, [mapCharId, characters, activeCharacterId]);

  const effectiveMapCharId = resolveTargetPilotId(mapCharId, activeCharacterId, characters);
  const effectiveMapPilotName = getPilotName(effectiveMapCharId, characters);

  const [lpFilter, setLpFilter] = useState<{ corpIds: number[]; itemName: string } | null>(() => {
    try {
      const raw = window.localStorage.getItem('nel:structuresLpFilter');
      return raw ? (JSON.parse(raw) as { corpIds: number[]; itemName: string }) : null;
    } catch {
      return null;
    }
  });
  const [lpStations, setLpStations] = useState<
    Array<{
      stationId: number;
      stationName: string;
      solarSystemId: number;
      solarSystemName: string;
      security: number;
      corporationId: number;
    }>
  >([]);
  const [lpSortByDist, setLpSortByDist] = useState(false);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<{ corpIds: number[]; itemName: string }>).detail;
      if (detail?.corpIds?.length) setLpFilter(detail);
    };
    window.addEventListener('eveLens:openStructuresForLp', onOpen);
    return () => window.removeEventListener('eveLens:openStructuresForLp', onOpen);
  }, []);

  useEffect(() => {
    if (!lpFilter?.corpIds?.length) {
      setLpStations([]);
      return;
    }
    void window.eveLens.sde
      .getStationsByCorps(lpFilter.corpIds)
      .then((rows) => setLpStations(rows))
      .catch(() => setLpStations([]));
  }, [lpFilter]);

  const { activeRoute, pendingMapTarget, clearPendingMapTarget, cynoRangeOverlay } = useNavigationState();
  const [showCynoRange, setShowCynoRange] = useState(true);
  const [focus3dTarget, setFocus3dTarget] = useState<{ id: number; nonce: number }>({ id: 0, nonce: 0 });
  const [reverseMapZoom, setReverseMapZoom] = useState(
    () => localStorage.getItem('eveLens:reverseMapZoom') === 'true'
  );
  useEffect(() => {
    const sync = () => setReverseMapZoom(localStorage.getItem('eveLens:reverseMapZoom') === 'true');
    window.addEventListener('nel:reverse-map-zoom', sync);
    return () => window.removeEventListener('nel:reverse-map-zoom', sync);
  }, []);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [regions, setRegions] = useState<Array<{ regionId: number; regionName: string }>>([]);
  const [selectedRegionId, setSelectedRegionId] = useState<number | null>(() => {
    try {
      const saved = localStorage.getItem('eveLens:mapRegionId');
      return saved && saved !== 'null' ? Number(saved) : null;
    } catch {
      return null;
    }
  });
  const [mapData, setMapData] = useState<MapDataDto>({ systems: [], edges: [] });
  const [mapStyle, setMapStyle] = useState<MapStyle>(() => {
    try {
      const saved = localStorage.getItem('eveLens:mapStyle');
      if (saved === '3d' || saved === 'cluster' || saved === 'eve2d') return saved;
      if (saved === 'schematic') return 'eve2d';
      return 'cluster';
    } catch {
      return 'cluster';
    }
  });
  const [overlay, setOverlay] = useState<OverlayMode>(() =>
    readMapPref<OverlayMode>('overlay', 'security')
  );

  // Security band filters (persisted)
  const [showHighsec, setShowHighsec] = useState<boolean>(() => readMapPref('showHighsec', true));
  const [showLowsec, setShowLowsec] = useState<boolean>(() => readMapPref('showLowsec', true));
  const [showNullsec, setShowNullsec] = useState<boolean>(() => readMapPref('showNullsec', true));

  const [showIceBelts, setShowIceBelts] = useState<boolean>(() => readMapPref('showIceBelts', true));
  const [showChatlogAlerts, setShowChatlogAlerts] = useState<boolean>(() =>
    readMapPref('showChatlogAlerts', true)
  );
  const [showFleetMembers, setShowFleetMembers] = useState<boolean>(() =>
    readMapPref('showFleetMembers', false)
  );
  const [fleetPanelOpen, setFleetPanelOpen] = useState(false);
  const [myCharsPanelOpen, setMyCharsPanelOpen] = useState(false);
  const [highlightedCharSystemId, setHighlightedCharSystemId] = useState<number | null>(null);
  const [showMyCharLabels, setShowMyCharLabels] = useState<boolean>(() =>
    readMapPref('showMyCharLabels', false)
  );
  useEffect(() => writeMapPref('showMyCharLabels', showMyCharLabels), [showMyCharLabels]);
  const [myCharLocations, setMyCharLocations] = useState<
    Array<{
      characterId: number;
      characterName: string;
      systemId: number | null;
      systemName: string;
      shipName?: string;
      docked?: boolean;
    }>
  >([]);
  const [myCharsLoading, setMyCharsLoading] = useState(false);

  const loadMyCharLocations = useCallback(async () => {
    if (characters.length === 0) {
      setMyCharLocations([]);
      return;
    }
    setMyCharsLoading(true);
    try {
      const allData = await window.eveLens.nav.getMapData(null);
      const sysMap = new Map(allData.systems.map((s) => [s.solarSystemId, s.solarSystemName]));
      const rows = await Promise.all(
        characters.map(async (c) => {
          try {
            const [loc, ship] = await Promise.all([
              window.eveLens.esi.request<{ solar_system_id: number; station_id?: number; structure_id?: number }>(
                `/characters/${c.characterId}/location`,
                { characterId: c.characterId }
              ),
              window.eveLens.esi
                .request<{ ship_type_id?: number; ship_name?: string }>(
                  `/characters/${c.characterId}/ship`,
                  { characterId: c.characterId }
                )
                .catch(() => null)
            ]);
            const sid = loc?.solar_system_id ?? null;
            const docked = Boolean(loc?.station_id || loc?.structure_id);
            let shipTypeName: string | undefined;
            if (ship?.ship_type_id) {
              try {
                const info = await window.eveLens.esi.request<{ name?: string }>(
                  `/universe/types/${ship.ship_type_id}/`
                );
                shipTypeName = info?.name;
              } catch {
                // ignore
              }
            }
            let sysName = sid ? sysMap.get(sid) : undefined;
            if (sid && !sysName) {
              try {
                const sysInfo = await window.eveLens.esi.request<{ name?: string }>(`/universe/systems/${sid}/`);
                sysName = sysInfo?.name ?? `System ${sid}`;
              } catch {
                sysName = `System ${sid}`;
              }
            }
            return {
              characterId: c.characterId,
              characterName: c.characterName,
              systemId: sid,
              systemName: sysName ?? 'Unknown',
              shipName: shipTypeName ?? 'Unknown Ship',
              docked
            };
          } catch {
            return {
              characterId: c.characterId,
              characterName: c.characterName,
              systemId: null,
              systemName: 'Unavailable'
            };
          }
        })
      );
      setMyCharLocations(rows);
    } finally {
      setMyCharsLoading(false);
    }
  }, [characters]);

  useEffect(() => {
    if (myCharsPanelOpen || showMyCharLabels) void loadMyCharLocations();
  }, [myCharsPanelOpen, showMyCharLabels, loadMyCharLocations]);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchHits, setSearchHits] = useState<SolarSystemRow[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [selectedSystem, setSelectedSystem] = useState<MapSystemDto | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    system: MapSystemDto;
  } | null>(null);
  const [noteInput, setNoteInput] = useState('');
  const [iceBeltInput, setIceBeltInput] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [currentSystemId, setCurrentSystemId] = useState<number | null>(null);
  const [mapResetNonce, setMapResetNonce] = useState(0);

  const lpOriginSystemId = currentSystemId ?? 30000142;
  const lpJumpMap = useMemo(() => {
    if (!lpFilter || lpStations.length === 0) return new Map<number, number>();
    return computeSystemJumps(lpOriginSystemId, mapData.edges);
  }, [lpFilter, lpStations.length, lpOriginSystemId, mapData.edges]);

  const displayedLpStations = useMemo(
    () => sortStationsByJumps(lpStations, lpJumpMap, lpSortByDist),
    [lpStations, lpJumpMap, lpSortByDist]
  );
  const [gpsFollow, setGpsFollow] = useState<boolean>(() => readMapPref('gpsFollow', false));
  const [hoveredSystem, setHoveredSystem] = useState<{
    sys: MapSystemDto;
    x: number;
    y: number;
  } | null>(null);
  const [chatAlerts, setChatAlerts] = useState<IntelTrackerAlertEvent[]>([]);
  const [fleetMembers, setFleetMembers] = useState<FleetMemberLocationDto[]>([]);
  const [fwSystems, setFwSystems] = useState<Map<number, { ownerFactionId: number; contested: string }>>(new Map());
  const [eve2dStats, setEve2dStats] = useState<Eve2DStatToggles>({
    jumps: false,
    shipKills: false,
    podKills: false,
    npcKills: false
  });
  const [eve2dLabelZoom, setEve2dLabelZoom] = useState(4.0);
  const [eve2dFocusRequest, setEve2dFocusRequest] = useState<{ systemId: number; nonce: number } | null>(null);
  const [showIncursionsOverlay, setShowIncursionsOverlay] = useState(false);
  const [showTrueSec, setShowTrueSec] = useState<boolean>(() => readMapPref('showTrueSec', false));
  useEffect(() => writeMapPref('showTrueSec', showTrueSec), [showTrueSec]);
  const [showThera, setShowThera] = useState<boolean>(() => readMapPref('showThera', false));
  const [showTurnur, setShowTurnur] = useState<boolean>(() => readMapPref('showTurnur', false));
  useEffect(() => writeMapPref('showThera', showThera), [showThera]);
  useEffect(() => writeMapPref('showTurnur', showTurnur), [showTurnur]);
  const [theraConnections, setTheraConnections] = useState<
    Array<{
      id: number;
      inSystemId: number;
      inSystemName: string;
      inSystemSecurity?: number;
      inSignature: string;
      outSignature: string;
      remainingHours?: number;
      maxShipSize?: string;
      outSystemId?: number;
      outSystemName?: string;
    }>
  >([]);
  const [turnurConnections, setTurnurConnections] = useState<
    Array<{
      id: number;
      inSystemId: number;
      inSystemName: string;
      inSystemSecurity?: number;
      inSignature: string;
      outSignature: string;
      remainingHours?: number;
      maxShipSize?: string;
      outSystemId?: number;
      outSystemName?: string;
    }>
  >([]);

  const [incursionSystems, setIncursionSystems] = useState<Map<number, string>>(new Map());
  const [allSystemNames, setAllSystemNames] = useState<Map<number, string>>(new Map());
  const [fleetJumpCounts, setFleetJumpCounts] = useState<Map<number, number>>(new Map());
  const [sysStations, setSysStations] = useState<
    Array<{ id: number; name: string; services: string[]; ownerName?: string }>
  >([]);
  const [stationsLoading, setStationsLoading] = useState(false);

  // Pan & Zoom state
  const [view, setView] = useState({ offsetX: 0, offsetY: 0, zoom: 1 });
  const dragRef = useRef<{ active: boolean; moved: boolean; lastX: number; lastY: number }>({
    active: false,
    moved: false,
    lastX: 0,
    lastY: 0
  });

  const settingsHydratedRef = useRef(false);
  const pendingCenterSystemIdRef = useRef<number | null>(null);

  useEffect(() => {
    void window.eveLens.nav.listRegions().then(setRegions);
    void window.eveLens.app.getSettings().then((s) => {
      const localStyle = localStorage.getItem('eveLens:mapStyle');
      if (!localStyle && (s.tacticalMapStyle === 'schematic' || s.tacticalMapStyle === 'cluster')) {
        setMapStyle(s.tacticalMapStyle === 'schematic' ? 'eve2d' : s.tacticalMapStyle);
      }
      if (s.tacticalMapRegionId !== undefined) {
        setSelectedRegionId(s.tacticalMapRegionId);
      }
      settingsHydratedRef.current = true;
    });
  }, []);

  const loadMap = useCallback(async (regionId: number | null) => {
    const data = await window.eveLens.nav.getMapData(regionId);
    if (regionId === null && cynoRangeOverlay?.regionIds?.length && showCynoRange) {
      const allowedRegions = new Set(cynoRangeOverlay.regionIds);
      const filteredSystems = data.systems.filter((s) => s.regionId && allowedRegions.has(s.regionId));
      const allowedSysIds = new Set(filteredSystems.map((s) => s.solarSystemId));
      const filteredEdges = data.edges.filter(([a, b]) => allowedSysIds.has(a) && allowedSysIds.has(b));
      setMapData({ systems: filteredSystems, edges: filteredEdges });
    } else {
      setMapData(data);
    }
    setView({ offsetX: 0, offsetY: 0, zoom: 1 });
  }, [cynoRangeOverlay, showCynoRange]);

  useEffect(() => {
    void loadMap(selectedRegionId);
  }, [selectedRegionId, loadMap]);

  // Poll active character location
  const refreshMyLocation = useCallback(async (): Promise<number | null> => {
    if (!mapCharId) {
      setCurrentSystemId(null);
      return null;
    }
    try {
      const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
        `/characters/${mapCharId}/location`,
        { characterId: mapCharId }
      );
      if (loc?.solar_system_id) {
        setCurrentSystemId(loc.solar_system_id);
        return loc.solar_system_id;
      }
    } catch {
      // ignore transient location errors
    }
    return null;
  }, [mapCharId]);

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:mapStyle', mapStyle);
    } catch {
      // ignore storage errors
    }
    if (settingsHydratedRef.current) {
      void window.eveLens.app.updateSettings({
        tacticalMapStyle: mapStyle === '3d' || mapStyle === 'eve2d' ? 'cluster' : mapStyle
      });
    }
  }, [mapStyle]);

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:mapRegionId', selectedRegionId === null ? 'null' : String(selectedRegionId));
    } catch {
      // ignore storage errors
    }
    if (settingsHydratedRef.current) {
      void window.eveLens.app.updateSettings({ tacticalMapRegionId: selectedRegionId });
    }
  }, [selectedRegionId]);

  // Persist map filter & overlay preferences
  useEffect(() => writeMapPref('overlay', overlay), [overlay]);
  useEffect(() => writeMapPref('showHighsec', showHighsec), [showHighsec]);
  useEffect(() => writeMapPref('showLowsec', showLowsec), [showLowsec]);
  useEffect(() => writeMapPref('showNullsec', showNullsec), [showNullsec]);
  useEffect(() => writeMapPref('showIceBelts', showIceBelts), [showIceBelts]);
  useEffect(() => writeMapPref('showChatlogAlerts', showChatlogAlerts), [showChatlogAlerts]);
  useEffect(() => writeMapPref('showFleetMembers', showFleetMembers), [showFleetMembers]);
  useEffect(() => writeMapPref('gpsFollow', gpsFollow), [gpsFollow]);

  const lastGpsSystemRef = useRef<number | null>(null);
  useEffect(() => {
    if (!gpsFollow || !currentSystemId) return;
    if (lastGpsSystemRef.current === currentSystemId) return;
    const hit = mapData.systems.find((s) => s.solarSystemId === currentSystemId && !s.isExternalGateway);
    if (hit) {
      lastGpsSystemRef.current = currentSystemId;
      selectSystemObj(hit);
      if (mapStyle === 'eve2d') {
        setEve2dFocusRequest({ systemId: currentSystemId, nonce: Date.now() });
      } else {
        centerOnSystem(hit, Math.max(view.zoom, 3.2));
      }
      return;
    }
    if (selectedRegionId !== null) {
      lastGpsSystemRef.current = currentSystemId;
      void window.eveLens.nav.getMapData(null).then((allData) => {
        const sysInfo = allData.systems.find((s) => s.solarSystemId === currentSystemId);
        if (sysInfo?.regionId) {
          pendingCenterSystemIdRef.current = currentSystemId;
          setSelectedRegionId(sysInfo.regionId);
        }
      });
    }
  }, [gpsFollow, currentSystemId, mapData.systems, mapStyle, selectedRegionId]);

  useEffect(() => {
    void refreshMyLocation();
    if (!mapCharId) return;
    const t = window.setInterval(() => void refreshMyLocation(), gpsFollow ? 15_000 : 60_000);
    return () => window.clearInterval(t);
  }, [mapCharId, gpsFollow, refreshMyLocation]);

  // Subscribe to Live Chatlog Intel alerts (with sync on dismiss)
  useEffect(() => {
    void window.eveLens.intelTracker.getRecentEvents().then(setChatAlerts).catch(() => {});
    const unsubEvent = window.eveLens.intelTracker.onEvent((ev) => {
      setChatAlerts((prev) => [ev, ...prev].slice(0, 60));
    });
    const unsubSync = window.eveLens.intelTracker.onEventsSync((synced) => {
      setChatAlerts(synced);
    });
    return () => {
      unsubEvent();
      unsubSync();
    };
  }, []);

  useEffect(() => {
    if ((overlay === 'fw' || mapStyle === 'eve2d') && fwSystems.size === 0) {
      void window.eveLens.esi
        .request<Array<{ solar_system_id: number; owner_faction_id: number; contested: string }>>('/fw/systems/')
        .then((rows) => {
          if (!Array.isArray(rows)) return;
          const m = new Map<number, { ownerFactionId: number; contested: string }>();
          for (const r of rows) {
            m.set(r.solar_system_id, { ownerFactionId: r.owner_faction_id, contested: r.contested });
          }
          setFwSystems(m);
        })
        .catch(() => {});
    }
    if ((showIncursionsOverlay || overlay === 'incursions' || mapStyle === 'eve2d') && incursionSystems.size === 0) {
      void window.eveLens.esi
        .request<Array<{ infested_solar_systems: number[]; state?: string }>>('/incursions/')
        .then((rows) => {
          if (!Array.isArray(rows)) return;
          const m = new Map<number, string>();
          for (const inc of rows) {
            const st = inc.state ?? 'active';
            for (const id of inc.infested_solar_systems ?? []) m.set(id, st);
          }
          setIncursionSystems(m);
        })
        .catch(() => {});
    }
  }, [showIncursionsOverlay, overlay, mapStyle, fwSystems.size, incursionSystems.size]);

  // Resolve system names & jump counts for Fleet List panel
  useEffect(() => {
    if (!fleetPanelOpen || !showFleetMembers || fleetMembers.length === 0) return;
    let cancelled = false;
    void (async () => {
      if (allSystemNames.size === 0) {
        const all = await window.eveLens.nav.getMapData(null);
        if (cancelled) return;
        const m = new Map<number, string>();
        for (const s of all.systems) m.set(s.solarSystemId, s.solarSystemName);
        setAllSystemNames(m);
      }
      if (currentSystemId) {
        const uniqueSysIds = Array.from(new Set(fleetMembers.map((m) => m.solarSystemId)));
        const counts = new Map<number, number>();
        await Promise.all(
          uniqueSysIds.map(async (targetId) => {
            if (targetId === currentSystemId) {
              counts.set(targetId, 0);
              return;
            }
            try {
              const res = await window.eveLens.nav.findRoute({
                originSystemId: currentSystemId,
                destinationSystemId: targetId,
                securityMode: 'shortest',
                avoidSystemIds: [],
                useTheraTurnur: false,
                useJumpGates: false
              });
              if (res?.totalJumps !== undefined) counts.set(targetId, res.totalJumps);
            } catch {
              // ignore
            }
          })
        );
        if (!cancelled) setFleetJumpCounts(counts);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fleetPanelOpen, showFleetMembers, fleetMembers, currentSystemId, allSystemNames.size]);

  useEffect(() => {
    if (!showThera && selectedSystem?.solarSystemId !== 31000005) return;
    let cancelled = false;
    window.eveLens.wh
      .fetchTheraTurnur(31000005)
      .then((data) => {
        if (!cancelled) {
          setTheraConnections(
            data.filter((c) => c.sourceSystem === 'Thera')
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showThera, selectedSystem?.solarSystemId]);

  useEffect(() => {
    if (!showTurnur && selectedSystem?.solarSystemId !== 30002086) return;
    let cancelled = false;
    window.eveLens.wh
      .fetchTheraTurnur(30002086)
      .then((data) => {
        if (!cancelled) {
          setTurnurConnections(
            data.filter((c) => c.sourceSystem === 'Turnur')
          );
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showTurnur, selectedSystem?.solarSystemId]);

  const theraTurnurSystemIds = useMemo(() => {
    const ids = new Set<number>();
    if (showThera) {
      for (const c of theraConnections) ids.add(c.inSystemId);
    }
    if (showTurnur) {
      for (const c of turnurConnections) ids.add(c.inSystemId);
    }
    return ids;
  }, [showThera, showTurnur, theraConnections, turnurConnections]);

  // Poll fleet members when toggled on
  const refreshFleet = useCallback(async () => {
    if (!mapCharId || !showFleetMembers) {
      setFleetMembers([]);
      return;
    }
    const res = await window.eveLens.nav.getFleetLocations(mapCharId);
    setFleetMembers(res.members);
    if (res.error && !res.error.includes('ESI 500')) {
      setStatusMsg(res.error);
    }
  }, [mapCharId, showFleetMembers]);

  useEffect(() => {
    void refreshFleet();
    if (!mapCharId) return;
    const t = window.setInterval(() => void refreshFleet(), 30_000);
    return () => window.clearInterval(t);
  }, [showFleetMembers, mapCharId, refreshFleet]);

  const alertBySystem = useMemo(() => {
    const map = new Map<number, IntelTrackerAlertEvent>();
    if (!showChatlogAlerts) return map;
    const cutoff = Date.now() - 10 * 60 * 1000;
    for (const ev of chatAlerts) {
      if (ev.solarSystemId && ev.timestamp >= cutoff && !map.has(ev.solarSystemId)) {
        map.set(ev.solarSystemId, ev);
      }
    }
    return map;
  }, [chatAlerts, showChatlogAlerts]);

  const fleetBySystem = useMemo(() => {
    const map = new Map<number, FleetMemberLocationDto[]>();
    if (!showFleetMembers) return map;
    for (const m of fleetMembers) {
      const arr = map.get(m.solarSystemId) ?? [];
      arr.push(m);
      map.set(m.solarSystemId, arr);
    }
    return map;
  }, [fleetMembers, showFleetMembers]);

  const visibleSystems = useMemo(() => {
    return mapData.systems.filter((s) => {
      if (s.security >= 0.45) return showHighsec;
      if (s.security > 0.0) return showLowsec;
      return showNullsec;
    });
  }, [mapData.systems, showHighsec, showLowsec, showNullsec]);

  const visibleIdSet = useMemo(
    () => new Set(visibleSystems.map((s) => s.solarSystemId)),
    [visibleSystems]
  );

  // Project coordinates into normalized 0..1 space (Cluster 2.5D or 2D Schematic)
  const projected = useMemo(() => {
    if (mapData.systems.length === 0) {
      return {
        coords: new Map<number, { nx: number; ny: number }>(),
        maxHeat: 1
      };
    }

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let maxHeat = 1;

    // Normalize using internal region systems first (so external gateways don't distort bounds)
    const internalSystems = mapData.systems.filter((s) => !s.isExternalGateway);
    const boundPool = internalSystems.length > 0 ? internalSystems : mapData.systems;

    for (const s of boundPool) {
      const px = s.x;
      const py = -s.z;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }

    for (const s of mapData.systems) {
      if (overlay === 'shipKills') maxHeat = Math.max(maxHeat, s.shipKills);
      else if (overlay === 'podKills') maxHeat = Math.max(maxHeat, s.podKills);
      else if (overlay === 'npcKills') maxHeat = Math.max(maxHeat, s.npcKills);
      else if (overlay === 'shipJumps') maxHeat = Math.max(maxHeat, s.shipJumps);
    }

    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const span = Math.max(spanX, spanY);
    const padX = (span - spanX) / 2;
    const padY = (span - spanY) / 2;

    const coords = new Map<number, { nx: number; ny: number }>();
    for (const s of mapData.systems) {
      coords.set(s.solarSystemId, {
        nx: (s.x - minX + padX) / span,
        ny: (-s.z - minY + padY) / span
      });
    }

    // In Flat Map mode for Pochven (10000070): exact geometric triangle matching EVE Pochven topology
    if (mapStyle === 'schematic' && selectedRegionId === 10000070 && mapData.systems.length <= 280) {
      const top = { x: 0.5, y: 0.06 };
      const left = { x: 0.06, y: 0.9 };
      const right = { x: 0.94, y: 0.9 };
      const cx = 0.5;
      const cy = 0.6;

      // Exact ordered edges from Kino -> Niarja -> Archee -> Kino
      const leftSide = ['Kino', 'Nalvula', 'Konola', 'Krirald', 'Otanuomi', 'Urhinichi', 'Nani', 'Skarkon', 'Raravoss', 'Niarja'];
      const bottomSide = ['Niarja', 'Harva', 'Tunudan', 'Kuharah', 'Ahtila', 'Senda', 'Wirashoda', 'Ala', 'Vale', 'Archee'];
      const rightSide = ['Kino', 'Otela', 'Ignebaener', 'Komo', 'Sakenta', 'Arvasaras', 'Kaunokka', 'Ichoriya', 'Angymonne', 'Archee'];

      const posByName = new Map<string, { nx: number; ny: number }>();
      const placeEdge = (names: string[], a: { x: number; y: number }, b: { x: number; y: number }) => {
        names.forEach((name, idx) => {
          const t = idx / (names.length - 1);
          posByName.set(name.toLowerCase(), {
            nx: a.x + (b.x - a.x) * t,
            ny: a.y + (b.y - a.y) * t
          });
        });
      };
      placeEdge(leftSide, top, left);
      placeEdge(bottomSide, left, right);
      placeEdge(rightSide, top, right);

      const adj = new Map<number, number[]>();
      for (const [a, b] of mapData.edges) {
        adj.set(a, [...(adj.get(a) ?? []), b]);
        adj.set(b, [...(adj.get(b) ?? []), a]);
      }

      const internal = mapData.systems.filter((s) => !s.isExternalGateway);
      const ext = mapData.systems.filter((s) => s.isExternalGateway);

      internal.forEach((sys, i) => {
        const p = posByName.get(sys.solarSystemName.toLowerCase());
        if (p) {
          coords.set(sys.solarSystemId, p);
        } else {
          coords.set(sys.solarSystemId, { nx: 0.4 + (i % 5) * 0.05, ny: 0.5 });
        }
      });

      ext.forEach((sys, i) => {
        const nbs = adj.get(sys.solarSystemId) ?? [];
        const anchorId = nbs.find((id) => coords.has(id));
        const anchor = anchorId ? coords.get(anchorId) : undefined;
        if (anchor) {
          const dx = anchor.nx - cx;
          const dy = anchor.ny - cy;
          const len = Math.hypot(dx, dy) || 1;
          coords.set(sys.solarSystemId, {
            nx: Math.max(0.04, Math.min(0.96, anchor.nx + (dx / len) * 0.1)),
            ny: Math.max(0.04, Math.min(0.96, anchor.ny + (dy / len) * 0.08))
          });
        } else {
          coords.set(sys.solarSystemId, { nx: 0.06 + (i % 4) * 0.08, ny: 0.1 });
        }
      });

      return { coords, maxHeat };
    }

    // In Flat Map mode for a single region: planar force-directed layout + crossing minimization + exact box non-overlap
    if (mapStyle === 'schematic' && selectedRegionId !== null && mapData.systems.length <= 280) {
      const idxById = new Map<number, number>();
      const pts = mapData.systems.map((s, idx) => {
        idxById.set(s.solarSystemId, idx);
        const subText = s.isExternalGateway ? s.regionName : (s.constellationName ?? '');
        const topW = s.solarSystemName.length * 5.9 + 24 + 22;
        const boxW = Math.max(84, Math.max(topW, subText.length * 5.4 + 18));
        return {
          id: s.solarSystemId,
          constId: s.constellationId ?? 0,
          isExt: Boolean(s.isExternalGateway),
          halfW: (boxW + 18) / 2 / 1450,
          halfH: (27 + 16) / 2 / 1450,
          ...coords.get(s.solarSystemId)!
        };
      });

      const adj = new Map<number, number[]>();
      const localEdges: Array<[number, number]> = [];
      for (const [a, b] of mapData.edges) {
        const ia = idxById.get(a);
        const ib = idxById.get(b);
        if (ia === undefined || ib === undefined) continue;
        adj.set(ia, [...(adj.get(ia) ?? []), ib]);
        adj.set(ib, [...(adj.get(ib) ?? []), ia]);
        if (!pts[ia].isExt && !pts[ib].isExt) {
          localEdges.push([ia, ib]);
        }
      }

      // 1) Balanced Fruchterman-Reingold spring layout (topology-first, untangles clusters)
      const internalIdx = pts.map((_, idx) => idx).filter((idx) => !pts[idx].isExt);
      const idealLen = 0.085;
      for (let iter = 0; iter < 95; iter++) {
        const fx = new Float64Array(pts.length);
        const fy = new Float64Array(pts.length);
        const temp = 0.035 * (1 - iter / 105);

        for (let a = 0; a < internalIdx.length; a++) {
          const i = internalIdx[a];
          for (let b = a + 1; b < internalIdx.length; b++) {
            const j = internalIdx[b];
            const dx = pts[j].nx - pts[i].nx;
            const dy = pts[j].ny - pts[i].ny;
            const d2 = dx * dx + dy * dy + 0.00015;
            const d = Math.sqrt(d2);
            const rep = 0.00018 / d2;
            const rx = (dx / d) * rep;
            const ry = (dy / d) * rep;
            fx[i] -= rx;
            fy[i] -= ry;
            fx[j] += rx;
            fy[j] += ry;
          }
        }

        for (const [ia, ib] of localEdges) {
          const dx = pts[ib].nx - pts[ia].nx;
          const dy = pts[ib].ny - pts[ia].ny;
          const d = Math.sqrt(dx * dx + dy * dy) || 0.001;
          const sameConst = pts[ia].constId === pts[ib].constId;
          const pull = ((d - idealLen) * (sameConst ? 0.35 : 0.16));
          const ax = (dx / d) * pull;
          const ay = (dy / d) * pull;
          fx[ia] += ax;
          fy[ia] += ay;
          fx[ib] -= ax;
          fy[ib] -= ay;
        }

        for (const i of internalIdx) {
          // Slight gentle gravity toward center to prevent drifting
          fx[i] += (0.5 - pts[i].nx) * 0.012;
          fy[i] += (0.5 - pts[i].ny) * 0.012;
          const mag = Math.hypot(fx[i], fy[i]) || 1;
          const step = Math.min(temp, mag);
          pts[i].nx = Math.max(0.05, Math.min(0.95, pts[i].nx + (fx[i] / mag) * step));
          pts[i].ny = Math.max(0.05, Math.min(0.95, pts[i].ny + (fy[i] / mag) * step));
        }
      }

      // 2) Edge-crossing minimization: swap nearby nodes if doing so strictly reduces crossings
      const segsCross = (
        ax: number, ay: number, bx: number, by: number,
        cx: number, cy: number, dx: number, dy: number
      ): boolean => {
        const ccw = (p1x: number, p1y: number, p2x: number, p2y: number, p3x: number, p3y: number) =>
          (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x);
        return ccw(ax, ay, cx, cy, dx, dy) !== ccw(bx, by, cx, cy, dx, dy) &&
          ccw(ax, ay, bx, by, cx, cy) !== ccw(ax, ay, bx, by, dx, dy);
      };

      const countNodeCrossings = (nodeIdx: number): number => {
        const nbs = (adj.get(nodeIdx) ?? []).filter((n) => !pts[n].isExt);
        let c = 0;
        for (const nb of nbs) {
          for (const [ea, eb] of localEdges) {
            if (ea === nodeIdx || eb === nodeIdx || ea === nb || eb === nb) continue;
            if (
              segsCross(
                pts[nodeIdx].nx, pts[nodeIdx].ny, pts[nb].nx, pts[nb].ny,
                pts[ea].nx, pts[ea].ny, pts[eb].nx, pts[eb].ny
              )
            ) {
              c++;
            }
          }
        }
        return c;
      };

      for (let pass = 0; pass < 4; pass++) {
        for (let a = 0; a < internalIdx.length; a++) {
          const i = internalIdx[a];
          if (countNodeCrossings(i) === 0) continue;
          // Try swapping with nearest 8 neighbors if it reduces crossings
          const nearest = internalIdx
            .filter((j) => j !== i)
            .sort(
              (j1, j2) =>
                Math.hypot(pts[j1].nx - pts[i].nx, pts[j1].ny - pts[i].ny) -
                Math.hypot(pts[j2].nx - pts[i].nx, pts[j2].ny - pts[i].ny)
            )
            .slice(0, 6);
          for (const j of nearest) {
            const before = countNodeCrossings(i) + countNodeCrossings(j);
            const tx = pts[i].nx;
            const ty = pts[i].ny;
            pts[i].nx = pts[j].nx;
            pts[i].ny = pts[j].ny;
            pts[j].nx = tx;
            pts[j].ny = ty;
            const after = countNodeCrossings(i) + countNodeCrossings(j);
            if (after >= before) {
              // Revert
              pts[j].nx = pts[i].nx;
              pts[j].ny = pts[i].ny;
              pts[i].nx = tx;
              pts[i].ny = ty;
            }
          }
        }
      }

      // 3) Place external gateway pills directly beside their connected border gate (outward from centroid)
      for (let i = 0; i < pts.length; i++) {
        if (!pts[i].isExt) continue;
        const nbs = (adj.get(i) ?? []).filter((ni) => !pts[ni].isExt);
        if (nbs.length === 0) continue;
        const anchor = pts[nbs[0]];
        const dx = anchor.nx - 0.5;
        const dy = anchor.ny - 0.5;
        const len = Math.hypot(dx, dy) || 1;
        pts[i].nx = Math.max(0.03, Math.min(0.97, anchor.nx + (dx / len) * 0.08));
        pts[i].ny = Math.max(0.03, Math.min(0.97, anchor.ny + (dy / len) * 0.05));
      }

      // 4) Exact box-size AABB non-overlapping pass (guarantees zero overlap)
      for (let iter = 0; iter < 65; iter++) {
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            const minDx = pts[i].halfW + pts[j].halfW;
            const minDy = pts[i].halfH + pts[j].halfH;
            const dx = pts[j].nx - pts[i].nx;
            const dy = pts[j].ny - pts[i].ny;
            if (Math.abs(dx) < minDx && Math.abs(dy) < minDy) {
              const overlapX = minDx - Math.abs(dx);
              const overlapY = minDy - Math.abs(dy);
              if (overlapX < overlapY) {
                const push = overlapX * 0.52 * (dx >= 0 ? 1 : -1);
                pts[i].nx = Math.max(0.02, Math.min(0.98, pts[i].nx - push));
                pts[j].nx = Math.max(0.02, Math.min(0.98, pts[j].nx + push));
              } else {
                const push = overlapY * 0.52 * (dy >= 0 ? 1 : -1);
                pts[i].ny = Math.max(0.02, Math.min(0.98, pts[i].ny - push));
                pts[j].ny = Math.max(0.02, Math.min(0.98, pts[j].ny + push));
              }
            }
          }
        }
      }
      for (const p of pts) coords.set(p.id, { nx: p.nx, ny: p.ny });
    }

    return { coords, maxHeat };
  }, [mapData.systems, overlay, mapStyle, selectedRegionId]);

  const toScreen = useCallback(
    (nx: number, ny: number, w: number, h: number) => {
      const pad = 48;
      const baseSize = Math.min(w, h) - pad * 2;
      const size = mapStyle === 'schematic' && selectedRegionId !== null ? baseSize * 2.8 : baseSize;
      const baseX = (w - size) / 2 + nx * size;
      const baseY = (h - size) / 2 + ny * size;
      return {
        sx: (baseX - w / 2) * view.zoom + w / 2 + view.offsetX,
        sy: (baseY - h / 2) * view.zoom + h / 2 + view.offsetY
      };
    },
    [view, mapStyle, selectedRegionId]
  );

  const sysLookup = useMemo(
    () => new Map(mapData.systems.map((s) => [s.solarSystemId, s])),
    [mapData.systems]
  );

  // Draw Canvas (throttled RAF only when pilot location pulse or active route animation is needed)
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = window.devicePixelRatio || 1;
    const hasRouteAnim = Boolean(activeRoute && activeRoute.jumps.length >= 2);
    const needsAnim = Boolean(currentSystemId) || hasRouteAnim;

    const drawCanvas = () => {
      const rect = container.getBoundingClientRect();
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const now = Date.now();
      const pulsePhase = (Math.sin(now / 360) + 1) / 2;
      const routeDashOffset = (now / 40) % 28;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const w = rect.width;
      const h = rect.height;

      ctx.clearRect(0, 0, w, h);

    // Subtle schematic grid in 2D Schematic mode
    if (mapStyle === 'schematic') {
      ctx.strokeStyle = 'rgba(51, 65, 85, 0.2)';
      ctx.lineWidth = 1;
      const step = 40;
      for (let gx = 0; gx < w; gx += step) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = 0; gy < h; gy += step) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }
    }

    // Draw Region Borders & Labels when viewing All New Eden
    if (selectedRegionId === null) {
      const byRegion = new Map<number, { name: string; pts: Array<{ x: number; y: number }> }>();
      for (const s of visibleSystems) {
        const c = projected.coords.get(s.solarSystemId);
        if (!c) continue;
        const sc = toScreen(c.nx, c.ny, w, h);
        let entry = byRegion.get(s.regionId);
        if (!entry) {
          entry = { name: s.regionName, pts: [] };
          byRegion.set(s.regionId, entry);
        }
        entry.pts.push({ x: sc.sx, y: sc.sy });
      }

      for (const [regId, reg] of byRegion.entries()) {
        if (reg.pts.length < 3) continue;
        const hull = convexHull(reg.pts);
        const isPochven = regId === 10000070;

        ctx.beginPath();
        ctx.moveTo(hull[0].x, hull[0].y);
        for (let i = 1; i < hull.length; i++) ctx.lineTo(hull[i].x, hull[i].y);
        ctx.closePath();

        ctx.fillStyle = isPochven ? 'rgba(255, 42, 75, 0.08)' : 'rgba(148, 163, 184, 0.03)';
        ctx.fill();
        ctx.strokeStyle = isPochven ? 'rgba(255, 42, 75, 0.55)' : 'rgba(51, 67, 92, 0.55)';
        ctx.lineWidth = isPochven ? 1.5 : 1;
        ctx.stroke();

        const cx = reg.pts.reduce((s, p) => s + p.x, 0) / reg.pts.length;
        const cy = reg.pts.reduce((s, p) => s + p.y, 0) / reg.pts.length;
        if (cx > -40 && cy > -40 && cx < w + 40 && cy < h + 40) {
          ctx.fillStyle = isPochven ? 'rgba(255, 90, 110, 0.9)' : 'rgba(148, 163, 184, 0.55)';
          ctx.font = isPochven ? 'bold 10px "Segoe UI", sans-serif' : '9px "Segoe UI", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(reg.name.toUpperCase(), cx, cy);
        }
      }
      ctx.textAlign = 'left';
    }

    // Draw Stargate Edges (color-coded in 2D Schematic: intra-constellation slate, inter-constellation red, inter-region purple)
    if (mapStyle === 'schematic' && selectedRegionId !== null) {
      ctx.lineWidth = 1.3;
      for (const [a, b] of mapData.edges) {
        if (!visibleIdSet.has(a) || !visibleIdSet.has(b)) continue;
        const ca = projected.coords.get(a);
        const cb = projected.coords.get(b);
        const saSys = sysLookup.get(a);
        const sbSys = sysLookup.get(b);
        if (!ca || !cb || !saSys || !sbSys) continue;
        const sa = toScreen(ca.nx, ca.ny, w, h);
        const sb = toScreen(cb.nx, cb.ny, w, h);
        const isInterRegion = saSys.regionId !== sbSys.regionId;
        const isInterConst = !isInterRegion && saSys.constellationId !== sbSys.constellationId;
        ctx.strokeStyle = isInterRegion
          ? 'rgba(168, 85, 247, 0.72)'
          : isInterConst
            ? 'rgba(239, 68, 68, 0.65)'
            : 'rgba(148, 163, 184, 0.55)';
        ctx.beginPath();
        ctx.moveTo(sa.sx, sa.sy);
        ctx.lineTo(sb.sx, sb.sy);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const [a, b] of mapData.edges) {
        if (!visibleIdSet.has(a) || !visibleIdSet.has(b)) continue;
        const ca = projected.coords.get(a);
        const cb = projected.coords.get(b);
        if (!ca || !cb) continue;
        const sa = toScreen(ca.nx, ca.ny, w, h);
        const sb = toScreen(cb.nx, cb.ny, w, h);
        ctx.moveTo(sa.sx, sa.sy);
        ctx.lineTo(sb.sx, sb.sy);
      }
      ctx.stroke();
    }

    const useBoxNodes =
      mapStyle === 'schematic' && (selectedRegionId !== null || view.zoom >= 2.8);
    const isCynoMap = selectedRegionId === null && Boolean(cynoRangeOverlay?.regionIds?.length && showCynoRange);
    const showLabels = selectedRegionId !== null || isCynoMap || view.zoom >= 2.2;
    const nodeRadius = selectedRegionId !== null ? 4.2 : Math.min(4.5, 1.8 * view.zoom);

    for (const sys of visibleSystems) {
      const c = projected.coords.get(sys.solarSystemId);
      if (!c) continue;
      const { sx, sy } = toScreen(c.nx, c.ny, w, h);
      if (sx < -60 || sy < -40 || sx > w + 60 || sy > h + 40) continue;

      let color = secHex(sys.security);
      if (overlay === 'shipKills') color = heatHex(sys.shipKills, projected.maxHeat);
      else if (overlay === 'podKills') color = heatHex(sys.podKills, projected.maxHeat);
      else if (overlay === 'npcKills') color = heatHex(sys.npcKills, projected.maxHeat);
      else if (overlay === 'shipJumps') color = heatHex(sys.shipJumps, projected.maxHeat);
      else if (overlay === 'sov') color = sovHex(sys.sovAllianceId);
      else if (overlay === 'fw') {
        const fw = fwSystems.get(sys.solarSystemId);
        if (!fw) color = '#334155';
        else if (fw.contested === 'contested' || fw.contested === 'vulnerable') color = '#fb923c';
        else if (fw.ownerFactionId === 500001) color = '#38bdf8'; // Caldari
        else if (fw.ownerFactionId === 500004) color = '#34d399'; // Gallente
        else if (fw.ownerFactionId === 500003) color = '#facc15'; // Amarr
        else if (fw.ownerFactionId === 500002) color = '#f87171'; // Minmatar
        else color = '#a78bfa';
      } else if ((showThera || showTurnur) && theraTurnurSystemIds.has(sys.solarSystemId)) {
        color = '#a855f7';
      } else if ((showIncursionsOverlay || overlay === 'incursions') && incursionSystems.has(sys.solarSystemId)) {
        color = '#f43f5e';
      } else if (overlay === 'incursions') {
        color = '#334155';
      } else if (overlay === 'edencomTrig') {
        if (sys.regionId === 10000070) {
          color = '#ef4444'; // Triglavian / Pochven (Red)
        } else if (
          [
            'Aikoro', 'Inaya', 'Oisio', 'Poinen', 'Torrinos', 'Efu', 'Gerek', 'Halaima',
            'Kassigainen', 'Malkalen', 'Muvolailen', 'Niyabainen', 'Oicx', 'Onnamon',
            'Osmon', 'Piekura', 'Samanuni', 'Sobaseki', 'Tama', 'Uemon', 'Urlen', 'Vylade'
          ].includes(sys.solarSystemName)
        ) {
          color = '#38bdf8'; // EDENCOM Fortress / Minor Victory (Blue)
        } else {
          color = '#334155';
        }
      }

      const isSelected = selectedSystem?.solarSystemId === sys.solarSystemId;
      const isCurrent = currentSystemId === sys.solarSystemId;
      const hasIce = sys.hasIceBelt || KNOWN_ICE_SYSTEMS.has(sys.solarSystemName);
      const chatAlert = alertBySystem.get(sys.solarSystemId);
      const fleetInSys = fleetBySystem.get(sys.solarSystemId);

      if (useBoxNodes) {
        const isExt = Boolean(sys.isExternalGateway);
        const labelText = sys.solarSystemName;
        const secText = showTrueSec ? sys.security.toFixed(2) : sys.security.toFixed(1);
        const subText = isExt ? sys.regionName : (sys.constellationName ?? '');
        const topWidth = labelText.length * 5.9 + secText.length * 5.5 + 22;
        const boxW = Math.max(84, Math.max(topWidth, subText.length * 5.4 + 18));
        const boxH = 27;
        const bx = sx - boxW / 2;
        const by = sy - boxH / 2;

        // Pulsating glowing background for current location
        if (isCurrent) {
          const glowAlpha = 0.28 + pulsePhase * 0.42;
          ctx.save();
          ctx.shadowColor = '#34D399';
          ctx.shadowBlur = 10 + pulsePhase * 12;
          ctx.fillStyle = `rgba(16, 185, 129, ${glowAlpha})`;
          ctx.beginPath();
          ctx.roundRect(bx - 5, by - 5, boxW + 10, boxH + 10, 14);
          ctx.fill();
          ctx.restore();
        }

        // Glowy ice-crystal border around ice belt nodes
        if (showIceBelts && hasIce && !isExt) {
          ctx.save();
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 10;
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.roundRect(bx - 2, by - 2, boxW + 4, boxH + 4, 12);
          ctx.stroke();
          ctx.restore();
        }

        ctx.fillStyle = isExt
          ? 'rgba(51, 65, 85, 0.9)'
          : isCurrent
            ? `rgba(6, 78, 59, ${0.85 + pulsePhase * 0.15})`
            : '#0f172a';
        ctx.strokeStyle = isSelected
          ? '#FFFFFF'
          : isCurrent
            ? '#34D399'
            : chatAlert
              ? '#F59E0B'
              : isExt
                ? '#A855F7'
                : color;
        ctx.lineWidth = isSelected || isCurrent ? 2 : 1.3;
        if (!isExt && sys.security < 0.45) ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.roundRect(bx, by, boxW, boxH, isExt ? 4 : 11);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);

        // Security strip on left
        ctx.fillStyle = color;
        ctx.fillRect(bx + 4, by + 5, 3, boxH - 10);

        // System Name (left) + Security Status (right)
        ctx.fillStyle = '#F1F5F9';
        ctx.font = 'bold 10px "Segoe UI", sans-serif';
        ctx.fillText(labelText, bx + 11, sy - 1);

        ctx.fillStyle = secHex(sys.security);
        ctx.font = 'bold 9px "Segoe UI", monospace';
        ctx.textAlign = 'right';
        ctx.fillText(secText, bx + boxW - 6, sy - 1);
        ctx.textAlign = 'left';

        ctx.fillStyle = isExt ? '#C084FC' : '#94A3B8';
        ctx.font = '9px "Segoe UI", sans-serif';
        ctx.fillText(subText, bx + 11, sy + 9);
      } else {
        // Pulsating glowing background in 2.5D Cluster mode
        if (isCurrent) {
          ctx.save();
          ctx.shadowColor = '#34D399';
          ctx.shadowBlur = 10 + pulsePhase * 12;
          ctx.fillStyle = `rgba(16, 185, 129, ${0.28 + pulsePhase * 0.42})`;
          ctx.beginPath();
          ctx.arc(sx, sy, nodeRadius + 6 + pulsePhase * 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (highlightedCharSystemId === sys.solarSystemId) {
          ctx.save();
          ctx.shadowColor = '#84cc16';
          ctx.shadowBlur = 10 + pulsePhase * 12;
          ctx.fillStyle = `rgba(132, 204, 22, ${0.28 + pulsePhase * 0.42})`;
          ctx.beginPath();
          ctx.arc(sx, sy, nodeRadius + 6 + pulsePhase * 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Pulsating purple glow for Thera / Turnur connections in 2.5D mode
        if ((showThera || showTurnur) && theraTurnurSystemIds.has(sys.solarSystemId)) {
          ctx.save();
          ctx.shadowColor = '#a855f7';
          ctx.shadowBlur = 12 + pulsePhase * 14;
          ctx.fillStyle = `rgba(168, 85, 247, ${0.32 + pulsePhase * 0.45})`;
          ctx.beginPath();
          ctx.arc(sx, sy, nodeRadius + 6 + pulsePhase * 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        if (showMyCharLabels) {
          const charsHere = myCharLocations.filter((c) => c.systemId === sys.solarSystemId);
          if (charsHere.length > 0) {
            const names =
              charsHere.length <= 3
                ? charsHere.map((c) => c.characterName)
                : [...charsHere.slice(0, 2).map((c) => c.characterName), `+${charsHere.length - 2} more`];
            ctx.save();
            ctx.font = 'bold 9px "Segoe UI", sans-serif';
            const lineH = 11;
            const padX = 5;
            const maxW = Math.max(...names.map((n) => ctx.measureText(n).width));
            const boxW2 = maxW + padX * 2;
            const boxH2 = names.length * lineH + 4;
            const bx2 = sx - boxW2 / 2;
            const by2 = sy - nodeRadius - boxH2 - 6;
            ctx.fillStyle = 'rgba(6, 78, 59, 0.9)';
            ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
            ctx.lineWidth = 1;
            ctx.fillRect(bx2, by2, boxW2, boxH2);
            ctx.strokeRect(bx2, by2, boxW2, boxH2);
            ctx.fillStyle = '#a7f3d0';
            ctx.textAlign = 'center';
            names.forEach((n, idx) => {
              ctx.fillText(n, sx, by2 + 10 + idx * lineH);
            });
            ctx.restore();
          }
        }

        // Glowy ice-crystal border in 2.5D mode
        if (showIceBelts && hasIce) {
          ctx.save();
          ctx.shadowColor = '#38BDF8';
          ctx.shadowBlur = 8;
          ctx.strokeStyle = 'rgba(56, 189, 248, 0.9)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sx, sy, nodeRadius + 3, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }

        ctx.beginPath();
        ctx.arc(sx, sy, isSelected ? nodeRadius + 2 : nodeRadius, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();

        if (isSelected) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }

      // Live Chatlog Intel Alert marker
      if (chatAlert) {
        ctx.beginPath();
        ctx.arc(sx, sy, useBoxNodes ? 18 : nodeRadius + 8, 0, Math.PI * 2);
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = '#F59E0B';
        ctx.font = 'bold 10px "Segoe UI", sans-serif';
        ctx.fillText('!', sx + (useBoxNodes ? 24 : nodeRadius + 5), sy - 4);
      }

      // Fleet Members marker
      if (fleetInSys && fleetInSys.length > 0) {
        ctx.fillStyle = '#A855F7';
        ctx.fillRect(sx + (useBoxNodes ? 18 : nodeRadius + 4), sy + 3, 22, 12);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 9px "Segoe UI", sans-serif';
        const names = fleetInSys.map((m) => m.characterName);
        const label = names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
        ctx.fillText(label, sx + (useBoxNodes ? 20 : nodeRadius + 6), sy + 12);
      }

      if (!useBoxNodes && (showLabels || isSelected)) {
        ctx.fillStyle = '#CBD5E1';
        ctx.font = '10px "Segoe UI", sans-serif';
        ctx.fillText(sys.solarSystemName, sx + nodeRadius + 4, sy + 3);
      }
    }

    // Draw Active Route with animated directional lines & arrowheads on both 2.5D and Flat Map
    if (activeRoute && activeRoute.jumps.length >= 2) {
      ctx.save();
      for (let i = 0; i < activeRoute.jumps.length - 1; i++) {
        const fromId = activeRoute.jumps[i].solarSystemId;
        const toId = activeRoute.jumps[i + 1].solarSystemId;
        const ca = projected.coords.get(fromId);
        const cb = projected.coords.get(toId);
        if (!ca || !cb) continue;
        const sa = toScreen(ca.nx, ca.ny, w, h);
        const sb = toScreen(cb.nx, cb.ny, w, h);

        // Glow under-stroke
        ctx.strokeStyle = 'rgba(0, 240, 255, 0.25)';
        ctx.lineWidth = 4.5;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(sa.sx, sa.sy);
        ctx.lineTo(sb.sx, sb.sy);
        ctx.stroke();

        // Animated directional dashes
        ctx.strokeStyle = '#00F0FF';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -routeDashOffset;
        ctx.beginPath();
        ctx.moveTo(sa.sx, sa.sy);
        ctx.lineTo(sb.sx, sb.sy);
        ctx.stroke();

        // Directional arrowhead at segment midpoint
        const angle = Math.atan2(sb.sy - sa.sy, sb.sx - sa.sx);
        const midX = (sa.sx + sb.sx) / 2;
        const midY = (sa.sy + sb.sy) / 2;
        const headLen = 7;
        ctx.setLineDash([]);
        ctx.fillStyle = '#FACC15';
        ctx.beginPath();
        ctx.moveTo(midX + Math.cos(angle) * headLen, midY + Math.sin(angle) * headLen);
        ctx.lineTo(midX + Math.cos(angle + 2.5) * headLen, midY + Math.sin(angle + 2.5) * headLen);
        ctx.lineTo(midX + Math.cos(angle - 2.5) * headLen, midY + Math.sin(angle - 2.5) * headLen);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    // Draw Cyno Jump Range Circle on 2.5D Cluster Map
    if (mapStyle === 'cluster' && cynoRangeOverlay && showCynoRange) {
      const centerCoord = projected.coords.get(cynoRangeOverlay.centerSystemId);
      const centerSys = sysLookup.get(cynoRangeOverlay.centerSystemId);
      if (centerCoord && centerSys) {
        const sc = toScreen(centerCoord.nx, centerCoord.ny, w, h);
        // Estimate screen radius using systems in mapData within maxRangeLy
        const LY_M = 9_460_730_472_580_800;
        let maxScreenR = 0;
        for (const s of mapData.systems) {
          if (s.solarSystemId === centerSys.solarSystemId) continue;
          const dLy =
            Math.hypot(s.x - centerSys.x, s.y - centerSys.y, s.z - centerSys.z) / LY_M;
          if (dLy <= cynoRangeOverlay.maxRangeLy) {
            const c = projected.coords.get(s.solarSystemId);
            if (c) {
              const p = toScreen(c.nx, c.ny, w, h);
              const sr = Math.hypot(p.sx - sc.sx, p.sy - sc.sy);
              if (sr > maxScreenR) maxScreenR = sr;
            }
          }
        }
        const radiusPx = Math.max(28, maxScreenR);
        ctx.save();
        ctx.beginPath();
        ctx.arc(sc.sx, sc.sy, radiusPx, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.85)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#FCD34D';
        ctx.font = 'bold 11px "Segoe UI", sans-serif';
        ctx.fillText(
          `${cynoRangeOverlay.shipName} (${cynoRangeOverlay.maxRangeLy} LY)`,
          sc.sx - 45,
          sc.sy - radiusPx - 6
        );
        ctx.restore();
      }
    }
    };

    drawCanvas();

    if (!needsAnim) return;
    let rafId = 0;
    let lastDraw = 0;
    const loop = (ts: number) => {
      if (ts - lastDraw >= 42) {
        lastDraw = ts;
        drawCanvas();
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [
    mapData,
    visibleSystems,
    visibleIdSet,
    sysLookup,
    projected,
    view,
    overlay,
    mapStyle,
    showIceBelts,
    selectedSystem,
    selectedRegionId,
    currentSystemId,
    activeRoute,
    cynoRangeOverlay,
    showCynoRange,
    fwSystems,
    incursionSystems,
    showThera,
    showTurnur,
    theraTurnurSystemIds,
    highlightedCharSystemId,
    showMyCharLabels,
    myCharLocations,
    alertBySystem,
    fleetBySystem,
    toScreen
  ]);

  // Keep map centered on current pilot location when GPS Follow is enabled
  useEffect(() => {
    if (!gpsFollow || !currentSystemId) return;
    const hit = mapData.systems.find((s) => s.solarSystemId === currentSystemId && !s.isExternalGateway);
    if (hit) {
      centerOnSystem(hit, Math.max(view.zoom, 1.5));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gpsFollow, currentSystemId, mapData.systems]);

  const findSystemAt = (clientX: number, clientY: number): MapSystemDto | null => {
    const container = containerRef.current;
    if (!container) return null;
    const rect = container.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = rect.width;
    const h = rect.height;

    let closest: MapSystemDto | null = null;
    let bestDist = mapStyle === 'schematic' ? 24 : 14;
    for (const sys of visibleSystems) {
      const c = projected.coords.get(sys.solarSystemId);
      if (!c) continue;
      const { sx, sy } = toScreen(c.nx, c.ny, w, h);
      const d = Math.hypot(mx - sx, my - sy);
      if (d < bestDist) {
        bestDist = d;
        closest = sys;
      }
    }
    return closest;
  };

  const selectSystemObj = (sys: MapSystemDto) => {
    setSelectedSystem(sys);
    setNoteInput(sys.note ?? '');
    setIceBeltInput(sys.hasIceBelt || KNOWN_ICE_SYSTEMS.has(sys.solarSystemName));
    setSysStations([]);
    setStationsLoading(true);
    void window.eveLens.nav
      .getSystemStations(sys.solarSystemId, activeCharacterId)
      .then((list) =>
        setSysStations(
          list.map((s) => ({
            id: s.id,
            name: s.name,
            services: s.services,
            ownerName: s.ownerName
          }))
        )
      )
      .finally(() => setStationsLoading(false));
  };

  const centerOnSystem = useCallback(
    (sys: MapSystemDto, minZoom = 2.6) => {
      const c = projected.coords.get(sys.solarSystemId);
      const rect = containerRef.current?.getBoundingClientRect();
      if (!c || !rect) return;
      const pad = 48;
      const baseSize = Math.min(rect.width, rect.height) - pad * 2;
      const size = mapStyle === 'schematic' && selectedRegionId !== null ? baseSize * 2.8 : baseSize;
      const baseX = (rect.width - size) / 2 + c.nx * size;
      const baseY = (rect.height - size) / 2 + c.ny * size;
      const nextZoom = Math.max(view.zoom, minZoom);
      const clamped = clampViewOffsets(
        -(baseX - rect.width / 2) * nextZoom,
        -(baseY - rect.height / 2) * nextZoom,
        nextZoom,
        rect.width,
        rect.height
      );
      setView({ zoom: nextZoom, ...clamped });
    },
    [projected.coords, view.zoom]
  );

  const handleZoomToMyLocation = async () => {
    const sysId = (await refreshMyLocation()) ?? currentSystemId;
    if (!sysId) {
      setStatusMsg('Select a pilot in the map toolbar to locate your ship.');
      return;
    }
    const hit = mapData.systems.find((s) => s.solarSystemId === sysId);
    if (hit) {
      selectSystemObj(hit);
      if (mapStyle === 'eve2d') {
        setEve2dFocusRequest({ systemId: sysId, nonce: Date.now() });
      } else if (mapStyle === '3d') {
        setFocus3dTarget({ id: sysId, nonce: Date.now() });
      } else {
        centerOnSystem(hit, 3.2);
      }
      setStatusMsg(`Centered on ${hit.solarSystemName}`);
      return;
    }
    if (selectedRegionId !== null) {
      const allData = await window.eveLens.nav.getMapData(null);
      const sysInfo = allData.systems.find((s) => s.solarSystemId === sysId);
      if (sysInfo?.regionId) {
        pendingCenterSystemIdRef.current = sysId;
        setSelectedRegionId(sysInfo.regionId);
        setStatusMsg(`Switched region to ${sysInfo.solarSystemName} (${mapStyle === 'schematic' ? 'Flat Map' : '2.5D map'})`);
        return;
      }
    }
    setStatusMsg('Current system is outside K-space (e.g. J-space wormhole).');
  };

  useEffect(() => {
    const pendingId = pendingCenterSystemIdRef.current;
    if (!pendingId) return;
    const hit = mapData.systems.find((s) => s.solarSystemId === pendingId && !s.isExternalGateway)
      ?? mapData.systems.find((s) => s.solarSystemId === pendingId);
    if (hit) {
      pendingCenterSystemIdRef.current = null;
      selectSystemObj(hit);
      if (mapStyle === 'eve2d') {
        setEve2dFocusRequest({ systemId: hit.solarSystemId, nonce: Date.now() });
      } else if (mapStyle === '3d') {
        setFocus3dTarget({ id: hit.solarSystemId, nonce: Date.now() });
      } else {
        centerOnSystem(hit, 3.2);
      }
    }
  }, [mapData.systems]);

  // Handle cross-module navigation from Route Planner / Cyno Jump Planner -> Tactical Map
  useEffect(() => {
    if (!pendingMapTarget) return;
    const { systemId, regionId, forceCluster } = pendingMapTarget;
    clearPendingMapTarget();
    if (forceCluster) {
      const preferred = localStorage.getItem('eveLens:mapStyle');
      setMapStyle(preferred === '3d' ? '3d' : 'cluster');
      // Always set the pending ref so the mapData effect can center once data loads
      pendingCenterSystemIdRef.current = systemId;
      if (selectedRegionId !== null) {
        setSelectedRegionId(null);
        return; // wait for mapData to reload with cluster data
      }
      // Already in cluster mode – try to center immediately
      const clusterHit = mapData.systems.find((s) => s.solarSystemId === systemId && !s.isExternalGateway)
        ?? mapData.systems.find((s) => s.solarSystemId === systemId);
      if (clusterHit) {
        pendingCenterSystemIdRef.current = null;
        selectSystemObj(clusterHit);
        centerOnSystem(clusterHit, 3.0);
      }
      // If not found yet, the ref stays set and mapData effect will fire when data arrives
      return;
    }
    if (regionId && selectedRegionId !== regionId) {
      pendingCenterSystemIdRef.current = systemId;
      setSelectedRegionId(regionId);
      return;
    }
    const localHit = mapData.systems.find((s) => s.solarSystemId === systemId && !s.isExternalGateway);
    if (localHit) {
      selectSystemObj(localHit);
      centerOnSystem(localHit, 3.0);
    }
  }, [pendingMapTarget, clearPendingMapTarget, mapData.systems, selectedRegionId]);

  const handleSyncActivity = async () => {
    setSyncing(true);
    try {
      const res = await window.eveLens.nav.syncSystemActivity();
      await loadMap(selectedRegionId);
      setStatusMsg(`Synced ESI activity for ${res.updatedSystems.toLocaleString()} systems.`);
    } finally {
      setSyncing(false);
    }
  };

  const handleAutopilot = async (sys: MapSystemDto, clearOthers: boolean) => {
    setContextMenu(null);
    if (effectiveMapCharId === null) {
      setStatusMsg('Select a pilot in the map toolbar to set in-game autopilot.');
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(
        effectiveMapCharId,
        sys.solarSystemId,
        clearOthers,
        false
      );
      setStatusMsg(
        formatAutopilotStatus(
          clearOthers ? 'destination' : 'waypoint',
          sys.solarSystemName,
          effectiveMapPilotName
        )
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Autopilot ESI call failed');
    }
  };

  const handleSetStationDest = async (stationId: number, stationName: string) => {
    if (effectiveMapCharId === null) {
      setStatusMsg('Select a pilot in the map toolbar to set in-game autopilot.');
      return;
    }
    try {
      await window.eveLens.nav.setAutopilotWaypoint(effectiveMapCharId, stationId, true, false);
      setStatusMsg(formatAutopilotStatus('destination', stationName, effectiveMapPilotName));
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to set station destination');
    }
  };

  const handleSaveNote = async () => {
    if (!selectedSystem) return;
    await window.eveLens.nav.saveSystemNote({
      solarSystemId: selectedSystem.solarSystemId,
      hasIceBelt: iceBeltInput,
      note: noteInput
    });
    await loadMap(selectedRegionId);
    setStatusMsg(`Saved notes for ${selectedSystem.solarSystemName}.`);
  };

  const runFuzzySearch = useCallback(
    async (q: string) => {
      const trimmed = q.trim();
      if (trimmed.length < 2) {
        setSearchHits([]);
        return;
      }
      const localMatches = mapData.systems
        .map((s) => ({ sys: s, score: fuzzyScore(trimmed, s.solarSystemName) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((x) => ({
          solarSystemId: x.sys.solarSystemId,
          solarSystemName: x.sys.solarSystemName,
          constellationId: x.sys.constellationId ?? 0,
          regionId: x.sys.regionId,
          security: x.sys.security,
          x: x.sys.x,
          y: x.sys.y,
          z: x.sys.z,
          sunTypeId: null,
          wormholeClass: null,
          wormholeEffect: null
        }));

      let sdeHits = await window.eveLens.sde.searchSystems(trimmed, 12);
      if (sdeHits.length === 0 && trimmed.length >= 2) {
        // Subsequence SQL LIKE fuzzy fallback (e.g. "jta" -> "%j%t%a%")
        sdeHits = await window.eveLens.sde.searchSystems(trimmed.split('').join('%'), 12);
      }

      const merged = new Map<number, SolarSystemRow>();
      for (const h of localMatches) merged.set(h.solarSystemId, h);
      for (const h of sdeHits) {
        if (!merged.has(h.solarSystemId)) merged.set(h.solarSystemId, h);
      }
      const ranked = Array.from(merged.values())
        .sort((a, b) => fuzzyScore(trimmed, b.solarSystemName) - fuzzyScore(trimmed, a.solarSystemName))
        .slice(0, 10);
      setSearchHits(ranked);
    },
    [mapData.systems]
  );

  const jumpToSolarSystem = useCallback(
    (target: { solarSystemId: number; solarSystemName: string; regionId: number }) => {
      setSearchHits([]);
      setSearchQuery(target.solarSystemName);
      const localHit = mapData.systems.find(
        (s) => s.solarSystemId === target.solarSystemId && !s.isExternalGateway
      );
      if (localHit) {
        selectSystemObj(localHit);
        centerOnSystem(localHit, 2.8);
        setStatusMsg(`Centered on ${localHit.solarSystemName}`);
        return;
      }
      if (selectedRegionId !== null && target.regionId !== selectedRegionId) {
        pendingCenterSystemIdRef.current = target.solarSystemId;
        setSelectedRegionId(target.regionId);
        setStatusMsg(`Switched region to ${target.solarSystemName}`);
        return;
      }
      const anyHit = mapData.systems.find((s) => s.solarSystemId === target.solarSystemId);
      if (anyHit) {
        selectSystemObj(anyHit);
        centerOnSystem(anyHit, 2.8);
      }
    },
    [mapData.systems, selectedRegionId, centerOnSystem]
  );

  const handleSearchJump = async () => {
    const q = searchQuery.trim();
    if (!q) return;
    if (searchHits.length > 0) {
      jumpToSolarSystem(searchHits[0]);
      return;
    }
    const localHit = visibleSystems
      .map((s) => ({ sys: s, score: fuzzyScore(q, s.solarSystemName) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)[0]?.sys;
    if (localHit) {
      jumpToSolarSystem(localHit);
      return;
    }
    let sdeHits = await window.eveLens.sde.searchSystems(q, 5);
    if (sdeHits.length === 0) {
      sdeHits = await window.eveLens.sde.searchSystems(q.split('').join('%'), 5);
    }
    if (sdeHits[0]) {
      jumpToSolarSystem(sdeHits[0]);
    } else {
      setStatusMsg(`No system matching "${q}"`);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border bg-eve-panel px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={selectedRegionId ?? 'all'}
            onChange={(e) =>
              setSelectedRegionId(e.target.value === 'all' ? null : Number(e.target.value))
            }
            className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
          >
            {(mapStyle === 'cluster' || mapStyle === '3d' || mapStyle === 'eve2d') && (
              <option value="all">All New Eden</option>
            )}
            {regions.map((r) => (
              <option key={r.regionId} value={r.regionId}>
                {r.regionName}
              </option>
            ))}
          </select>

          {/* 3D Map | 2.5D Map | 2D Map toggle */}
          <div className="flex items-center divide-x divide-eve-border border border-eve-border bg-eve-bg">
            <button
              type="button"
              onClick={() => setMapStyle('3d')}
              className={`px-2 py-1 text-[11px] ${
                mapStyle === '3d'
                  ? 'bg-eve-accent-muted font-semibold text-eve-accent'
                  : 'text-eve-muted hover:text-eve-text'
              }`}
            >
              3D Map
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('cluster')}
              className={`px-2 py-1 text-[11px] ${
                mapStyle === 'cluster'
                  ? 'bg-eve-accent-muted font-semibold text-eve-accent'
                  : 'text-eve-muted hover:text-eve-text'
              }`}
            >
              2.5D Map
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('eve2d')}
              className={`px-2 py-1 text-[11px] ${
                mapStyle === 'eve2d' || mapStyle === 'schematic'
                  ? 'bg-eve-accent-muted font-semibold text-eve-accent'
                  : 'text-eve-muted hover:text-eve-text'
              }`}
            >
              2D Map
            </button>
          </div>

          {cynoRangeOverlay && (
            <button
              type="button"
              onClick={() => setShowCynoRange((v) => !v)}
              title="Show or hide the Cyno Jump Range circle (2.5D Map only)"
              className={`border px-2 py-1 text-[11px] transition-colors ${
                showCynoRange
                  ? 'border-amber-500/60 bg-amber-500/15 text-amber-300 font-semibold'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
            >
              {showCynoRange ? 'Hide Jump Range' : 'Show Jump Range'}
            </button>
          )}

          <div className="relative flex items-center border border-eve-border bg-eve-bg">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                const v = e.target.value;
                setSearchQuery(v);
                void runFuzzySearch(v);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleSearchJump();
                if (e.key === 'Escape') setSearchHits([]);
              }}
              placeholder="Search System or Region..."
              className="w-52 bg-transparent px-2 py-1 text-xs text-eve-text focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleSearchJump()}
              className="px-2 text-eve-muted hover:text-eve-accent"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            {searchHits.length > 0 && (
              <div className="photon-panel absolute left-0 top-full z-40 mt-1 max-h-60 w-56 overflow-y-auto shadow-2xl">
                {searchHits.map((s) => (
                  <button
                    key={s.solarSystemId}
                    type="button"
                    onClick={() => jumpToSolarSystem(s)}
                    className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
                  >
                    <span className="truncate text-eve-text">{s.solarSystemName}</span>
                    <span className={`num-mono ml-2 ${getSecurityColorClass(s.security)}`}>
                      {showTrueSec ? s.security.toFixed(2) : s.security.toFixed(1)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>






        </div>

          <div className="flex items-center gap-1.5">
            <select
              value={mapCharId === null ? '' : String(mapCharId)}
              onChange={(e) => setMapCharId(e.target.value ? Number(e.target.value) : null)}
              className="border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text outline-none focus:border-eve-accent"
              title="Character for GPS, My Location, and Fleet"
            >
              {characters.length === 0 ? (
                <option value="">No Characters</option>
              ) : (
                sortCharactersByName(characters).map((c) => (
                  <option key={c.characterId} value={String(c.characterId)}>
                    {c.characterName}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => setGpsFollow((v) => !v)}
            className={`inline-flex items-center gap-1 border px-2 py-1 text-[11px] font-medium ${
              gpsFollow
                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
            title="Live GPS Follow: keep map centered on your active pilot as you travel"
          >
            <Navigation className="h-3 w-3" />
            GPS {gpsFollow ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={() => void handleZoomToMyLocation()}
            className="inline-flex items-center gap-1 border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-500/25"
            title="Zoom to active pilot's current system"
          >
            <LocateFixed className="h-3.5 w-3.5" />
            My Location
          </button>
          <button
            type="button"
            onClick={() => {
              setView({ offsetX: 0, offsetY: 0, zoom: 1 });
              setMapResetNonce((n) => n + 1);
            }}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-muted hover:text-eve-text"
            title="Reset zoom & pan"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncActivity()}
            className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-medium text-eve-accent hover:bg-eve-accent/25 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
            Sync ESI
          </button>
        </div>

        {/* Second Row: Jumps, Ship Kills, Pod Kills, NPC Kills, Incursions, Labels Zoom */}
        <div className="flex w-full flex-wrap items-center gap-1.5 border-t border-eve-border/60 pt-1.5">
          {mapStyle !== 'eve2d' &&
            (
              [
                ['shipJumps', 'Jumps', 'border-sky-400/70 bg-sky-500/20 text-sky-300'],
                ['shipKills', 'Ship Kills', 'border-red-400/70 bg-red-500/20 text-red-300'],
                ['podKills', 'Pod Kills', 'border-orange-400/70 bg-orange-500/20 text-orange-300'],
                ['npcKills', 'NPC Kills', 'border-yellow-400/70 bg-yellow-500/20 text-yellow-300']
              ] as const
            ).map(([overlayKey, label, activeCls]) => (
              <button
                key={overlayKey}
                type="button"
                onClick={() => setOverlay(overlay === overlayKey ? 'security' : overlayKey)}
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  overlay === overlayKey
                    ? activeCls
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                {label}
              </button>
            ))}
          <span className="text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
            Show/Hide:
          </span>
          {mapStyle !== '3d' && (
            <>
              <button
                type="button"
                onClick={() => setShowIncursionsOverlay((v) => !v)}
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  showIncursionsOverlay
                    ? 'border-rose-400/70 bg-rose-500/20 text-rose-300'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Incursions
              </button>
              <button
                type="button"
                onClick={() => setShowIceBelts((v) => !v)}
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  showIceBelts
                    ? 'border-sky-400/60 bg-sky-500/15 text-sky-300'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Ice Belts
              </button>
              <button
                type="button"
                onClick={() => setShowChatlogAlerts((v) => !v)}
                title="Blinks systems named in a tracked chatlog"
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  showChatlogAlerts
                    ? 'border-amber-400/60 bg-amber-500/15 text-amber-300'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Chatlog Alerts
              </button>
              <button
                type="button"
                onClick={() => setShowFleetMembers((v) => !v)}
                className={`border px-2 py-1 text-[11px] font-semibold ${
                  showFleetMembers
                    ? 'border-purple-400/60 bg-purple-500/15 text-purple-300'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Fleet Members
              </button>
            </>
          )}
          {/* Security Band Filter */}
          <button
            type="button"
            onClick={() => setShowHighsec((v) => !v)}
            className={`border px-2 py-1 text-[11px] font-semibold ${
              showHighsec
                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300'
                : 'border-eve-border bg-eve-bg text-eve-muted opacity-60 hover:text-eve-text'
            }`}
          >
            High
          </button>
          <button
            type="button"
            onClick={() => setShowLowsec((v) => !v)}
            className={`border px-2 py-1 text-[11px] font-semibold ${
              showLowsec
                ? 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                : 'border-eve-border bg-eve-bg text-eve-muted opacity-60 hover:text-eve-text'
            }`}
          >
            Low
          </button>
          <button
            type="button"
            onClick={() => setShowNullsec((v) => !v)}
            className={`border px-2 py-1 text-[11px] font-semibold ${
              showNullsec
                ? 'border-rose-400/60 bg-rose-500/20 text-rose-300'
                : 'border-eve-border bg-eve-bg text-eve-muted opacity-60 hover:text-eve-text'
            }`}
          >
            NULL
          </button>
          {mapStyle !== '3d' && (
            <button
              type="button"
              onClick={() => setShowMyCharLabels((v) => !v)}
              className={`inline-flex cursor-pointer items-center gap-1 border px-2 py-1 text-[11px] font-semibold transition ${
                showMyCharLabels
                  ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
              title="Show or hide your characters' names on the map"
            >
              My Characters
            </button>
          )}
          {mapStyle !== '3d' && (
            <>
              <button
                type="button"
                onClick={() => setShowThera((v) => !v)}
                className={`border px-2 py-1 text-[11px] font-semibold transition ${
                  showThera
                    ? 'animate-pulse border-purple-400 bg-purple-500/25 text-purple-200 shadow-[0_0_10px_rgba(168,85,247,0.6)]'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Thera
              </button>
              <button
                type="button"
                onClick={() => setShowTurnur((v) => !v)}
                className={`border px-2 py-1 text-[11px] font-semibold transition ${
                  showTurnur
                    ? 'animate-pulse border-purple-400 bg-purple-500/25 text-purple-200 shadow-[0_0_10px_rgba(168,85,247,0.6)]'
                    : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                }`}
              >
                Turnur
              </button>
            </>
          )}
          <div className="ml-auto flex items-center gap-1.5 text-[10px] text-eve-muted">
            <button
              type="button"
              onClick={() => setShowTrueSec((v) => !v)}
              className={`border px-2 py-1 text-[11px] font-semibold ${
                showTrueSec
                  ? 'border-sky-400/70 bg-sky-500/20 text-sky-300'
                  : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
              }`}
              title="Toggle between rounded (0.1) and true security (0.12)"
            >
              True Sec
            </button>
            <span>Labels Zoom:</span>
            <input
              type="range"
              min={1.5}
              max={8.0}
              step={0.2}
              value={eve2dLabelZoom}
              onChange={(e) => setEve2dLabelZoom(Number(e.target.value))}
              className="w-20 accent-[var(--eve-accent)]"
            />
            <span className="num-mono w-7 text-eve-accent">{eve2dLabelZoom.toFixed(1)}x</span>
          </div>
        </div>
      </div>

      {/* Main Map Canvas + Right System Inspector */}
      <div className="relative flex min-h-0 flex-1">
        <div
          ref={containerRef}
          className="relative flex-1 overflow-hidden bg-eve-bg"
          onMouseDown={(e) => {
            setContextMenu(null);
            if (e.button === 0) {
              dragRef.current = { active: true, moved: false, lastX: e.clientX, lastY: e.clientY };
            }
          }}
          onMouseMove={(e) => {
            if (!dragRef.current.active) {
              const hit = findSystemAt(e.clientX, e.clientY);
              const rect = containerRef.current?.getBoundingClientRect();
              if (hit && rect) {
                setHoveredSystem({
                  sys: hit,
                  x: e.clientX - rect.left + 14,
                  y: e.clientY - rect.top + 14
                });
              } else {
                setHoveredSystem(null);
              }
              return;
            }
            setHoveredSystem(null);
            const dx = e.clientX - dragRef.current.lastX;
            const dy = e.clientY - dragRef.current.lastY;
            if (Math.abs(dx) > 2 || Math.abs(dy) > 2) dragRef.current.moved = true;
            dragRef.current.lastX = e.clientX;
            dragRef.current.lastY = e.clientY;
            const rect = containerRef.current?.getBoundingClientRect();
            setView((v) => {
              if (!rect) return { ...v, offsetX: v.offsetX + dx, offsetY: v.offsetY + dy };
              const clamped = clampViewOffsets(
                v.offsetX + dx,
                v.offsetY + dy,
                v.zoom,
                rect.width,
                rect.height
              );
              return { ...v, ...clamped };
            });
          }}
          onMouseUp={(e) => {
            const wasDrag = dragRef.current.moved;
            dragRef.current.active = false;
            if (e.button === 0 && !wasDrag) {
              const hit = findSystemAt(e.clientX, e.clientY);
              if (hit) {
                if (
                  selectedRegionId !== null &&
                  (hit.isExternalGateway || hit.regionId !== selectedRegionId)
                ) {
                  pendingCenterSystemIdRef.current = hit.solarSystemId;
                  setSelectedRegionId(hit.regionId);
                  setStatusMsg(`Switched region to ${hit.regionName}`);
                } else {
                  selectSystemObj(hit);
                }
              }
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            const hit = findSystemAt(e.clientX, e.clientY);
            if (hit) {
              selectSystemObj(hit);
              const rect = containerRef.current?.getBoundingClientRect();
              setContextMenu({
                x: e.clientX - (rect?.left ?? 0),
                y: e.clientY - (rect?.top ?? 0),
                system: hit
              });
            }
          }}
          onMouseLeave={() => {
            dragRef.current.active = false;
            setHoveredSystem(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            const rect = containerRef.current?.getBoundingClientRect();
            const zoomIn = reverseMapZoom ? e.deltaY > 0 : e.deltaY < 0;
            const factor = zoomIn ? 1.18 : 0.85;
            setView((v) => {
              const nextZoom = Math.min(18, Math.max(0.65, v.zoom * factor));
              if (!rect) return { ...v, zoom: nextZoom };
              const mx = e.clientX - rect.left;
              const my = e.clientY - rect.top;
              const ratio = nextZoom / v.zoom;
              const rawOx = mx - rect.width / 2 - (mx - rect.width / 2 - v.offsetX) * ratio;
              const rawOy = my - rect.height / 2 - (my - rect.height / 2 - v.offsetY) * ratio;
              const clamped = clampViewOffsets(rawOx, rawOy, nextZoom, rect.width, rect.height);
              return { zoom: nextZoom, ...clamped };
            });
          }}
        >
          {(mapStyle === 'eve2d' || mapStyle === 'schematic') ? (
            <TacticalMapEve2D
              systems={visibleSystems}
              gates={mapData.edges}
              currentSystemId={currentSystemId}
              selectedSystemId={selectedSystem?.solarSystemId ?? null}
              routeSystemIds={activeRoute?.jumps.map((j) => j.solarSystemId) ?? []}
              showIceBelts={showIceBelts}
              showChatlogAlerts={showChatlogAlerts}
              alertSystemIds={new Set(alertBySystem.keys())}
              showIncursions={showIncursionsOverlay}
              incursionSystemIds={new Set(incursionSystems.keys())}
              showTheraTurnur={showThera || showTurnur}
              theraTurnurSystemIds={theraTurnurSystemIds}
              showTrueSec={showTrueSec}
              showMyCharLabels={showMyCharLabels}
              myCharLocations={myCharLocations}
              fwSystems={fwSystems}
              showFleetMembers={showFleetMembers}
              fleetMembers={fleetMembers}
              stats={eve2dStats}
              labelZoomThreshold={eve2dLabelZoom}
              focusRequest={eve2dFocusRequest}
              resetNonce={mapResetNonce}
              onSelectSystem={(sysId) => {
                const found = mapData.systems.find((x) => x.solarSystemId === sysId) ?? null;
                setSelectedSystem(found);
                if (found && selectedRegionId !== null && found.regionId !== selectedRegionId) {
                  setSelectedRegionId(found.regionId);
                }
              }}
              onContextMenuSystem={(sysId, clientX, clientY) => {
                const found = mapData.systems.find((x) => x.solarSystemId === sysId) ?? null;
                if (!found) return;
                selectSystemObj(found);
                setContextMenu({ system: found, x: clientX, y: clientY });
              }}
            />
          ) : mapStyle === '3d' ? (
            <TacticalMap3D
              systems={visibleSystems}
              edges={mapData.edges}
              resetNonce={mapResetNonce}
              getSystemColor={(sys) => {
                if (overlay === 'shipKills') return heatHex(sys.shipKills, projected.maxHeat);
                if (overlay === 'podKills') return heatHex(sys.podKills, projected.maxHeat);
                if (overlay === 'npcKills') return heatHex(sys.npcKills, projected.maxHeat);
                if (overlay === 'shipJumps') return heatHex(sys.shipJumps, projected.maxHeat);
                if (overlay === 'sov') return sovHex(sys.sovAllianceId);
                if (overlay === 'fw') {
                  const fw = fwSystems.get(sys.solarSystemId);
                  if (!fw) return '#334155';
                  if (fw.contested === 'contested' || fw.contested === 'vulnerable') return '#fb923c';
                  if (fw.ownerFactionId === 500001) return '#38bdf8';
                  if (fw.ownerFactionId === 500004) return '#34d399';
                  if (fw.ownerFactionId === 500003) return '#facc15';
                  if (fw.ownerFactionId === 500002) return '#f87171';
                  return '#a78bfa';
                }
                if ((showThera || showTurnur) && theraTurnurSystemIds.has(sys.solarSystemId)) {
                  return '#a855f7';
                }
                if ((showIncursionsOverlay || overlay === 'incursions') && incursionSystems.has(sys.solarSystemId)) {
                  return '#f43f5e';
                }
                if (overlay === 'edencomTrig') {
                  if (sys.regionId === 10000070) return '#ef4444';
                  return '#334155';
                }
                return secHex(sys.security);
              }}
              selectedSystemId={selectedSystem?.solarSystemId ?? null}
              focusSystemId={focus3dTarget.id || null}
              focusNonce={focus3dTarget.nonce}
              currentSystemId={currentSystemId}
              activeRouteSystemIds={activeRoute?.jumps.map((j) => j.solarSystemId) ?? []}
              fleetBySystem={fleetBySystem}
              reverseZoom={reverseMapZoom}
              cynoRangeOverlay={showCynoRange ? cynoRangeOverlay : null}
              onSelectSystem={(sys) => selectSystemObj(sys)}
              onContextMenuSystem={(sys, clientX, clientY) => {
                selectSystemObj(sys);
                setContextMenu({ system: sys, x: clientX, y: clientY });
              }}
            />
          ) : (
            <canvas ref={canvasRef} className="h-full w-full cursor-grab active:cursor-grabbing" />
          )}

          <div className="pointer-events-none absolute left-3 top-3 z-20 flex max-h-[calc(100%-24px)] items-start gap-2">
            {myCharsPanelOpen && (
              <div className="photon-panel pointer-events-auto flex max-h-[calc(100vh-180px)] w-80 flex-col shadow-xl">
              <div className="photon-header flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider">
                <span>My Characters ({characters.length})</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadMyCharLocations()}
                    className="text-[10px] text-eve-accent hover:underline"
                  >
                    {myCharsLoading ? <RefreshCw className="h-3 w-3 animate-spin" /> : 'Refresh'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMyCharsPanelOpen(false)}
                    className="text-eve-muted hover:text-eve-text"
                  >
                    ×
                  </button>
                </div>
              </div>
              <div className="divide-y divide-eve-border/50 overflow-y-auto text-xs">
                {myCharLocations.map((row) => (
                  <button
                    key={row.characterId}
                    type="button"
                    onClick={async () => {
                      if (!row.systemId) {
                        setStatusMsg(`${row.characterName} location is unavailable.`);
                        return;
                      }
                      setHighlightedCharSystemId(row.systemId);
                      const hit = mapData.systems.find((s) => s.solarSystemId === row.systemId);
                      if (hit) {
                        selectSystemObj(hit);
                        if (mapStyle === 'eve2d' || mapStyle === 'schematic') {
                          setEve2dFocusRequest({ systemId: hit.solarSystemId, nonce: Date.now() });
                        } else {
                          centerOnSystem(hit, 3.2);
                        }
                        setStatusMsg(`Centered on ${row.characterName} in ${hit.solarSystemName}`);
                        return;
                      }
                      const allData = await window.eveLens.nav.getMapData(null);
                      const sysInfo = allData.systems.find((s) => s.solarSystemId === row.systemId);
                      if (sysInfo?.regionId) {
                        pendingCenterSystemIdRef.current = row.systemId;
                        setSelectedRegionId(sysInfo.regionId);
                        setStatusMsg(`Switched region to ${sysInfo.solarSystemName} (${row.characterName})`);
                        return;
                      }
                      setStatusMsg(
                        `${row.characterName} is in a wormhole or uncharted system (${row.systemName}) that cannot be displayed on this map.`
                      );
                    }}
                    className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-eve-elevated/60"
                  >
                    <span className="font-medium text-eve-text">{row.characterName}</span>
                    <span className="text-[11px] text-emerald-300">{row.systemName}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

            {!myCharsPanelOpen && (
              <button
                type="button"
                onClick={() => setMyCharsPanelOpen(true)}
                className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 border border-emerald-400/60 bg-emerald-500/20 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 shadow-lg backdrop-blur-sm transition hover:bg-emerald-500/35"
              >
                My Characters ({characters.length})
              </button>
            )}

            {!fleetPanelOpen && fleetMembers.length > 0 && (
              <button
                type="button"
                onClick={() => setFleetPanelOpen(true)}
                className="pointer-events-auto inline-flex cursor-pointer items-center gap-1 border border-purple-400/60 bg-purple-500/20 px-2.5 py-1 text-[11px] font-semibold text-purple-100 shadow-lg backdrop-blur-sm transition hover:bg-purple-500/35"
              >
                Fleet List ({fleetMembers.length})
              </button>
            )}

            {fleetPanelOpen && (
              <div className="photon-panel pointer-events-auto flex max-h-[calc(100vh-180px)] w-80 flex-col shadow-xl">
              <div className="photon-header flex items-center justify-between px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider">
                <span>Fleet Members ({fleetMembers.length})</span>
                <button
                  type="button"
                  onClick={() => setFleetPanelOpen(false)}
                  className="text-eve-muted hover:text-eve-text"
                >
                  ✕
                </button>
              </div>
              <div className="flex-1 overflow-auto divide-y divide-eve-border/50 text-xs">
                {fleetMembers.length === 0 ? (
                  <div className="p-3 text-center text-[11px] text-eve-muted">
                    Not in a fleet or no members found.
                  </div>
                ) : (
                  fleetMembers.map((m) => (
                    <button
                      key={m.characterId}
                      type="button"
                      onClick={async () => {
                        const local = mapData.systems.find((s) => s.solarSystemId === m.solarSystemId && !s.isExternalGateway);
                        if (local) {
                          selectSystemObj(local);
                          centerOnSystem(local, 3.0);
                        } else {
                          const allData = await window.eveLens.nav.getMapData(null);
                          const hit = allData.systems.find((s) => s.solarSystemId === m.solarSystemId);
                          if (hit?.regionId) {
                            pendingCenterSystemIdRef.current = m.solarSystemId;
                            setSelectedRegionId(hit.regionId);
                          }
                        }
                      }}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left hover:bg-eve-elevated/70"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-eve-text">{m.characterName}</div>
                        <div className="truncate text-[10px] text-eve-muted">{m.shipName || 'Unknown Ship'}</div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-[11px] text-eve-accent">
                          {allSystemNames.get(m.solarSystemId) ??
                            sysLookup.get(m.solarSystemId)?.solarSystemName ??
                            `System ${m.solarSystemId}`}
                        </div>
                        {fleetJumpCounts.has(m.solarSystemId) && (
                          <div className="num-mono text-[10px] text-eve-muted">
                            {fleetJumpCounts.get(m.solarSystemId)}j from FC Location
                          </div>
                        )}
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          </div>

          {mapData.systems.length === 0 && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-eve-muted">
              Import the local SDE first to render New Eden stargates and solar systems.
            </div>
          )}

          {hoveredSystem && !contextMenu && (
            <div
              className="pointer-events-none absolute z-30 w-60 border border-eve-border-strong bg-eve-panel p-2.5 text-[11px] shadow-2xl"
              style={{
                left: Math.min(hoveredSystem.x, (containerRef.current?.clientWidth ?? 600) - 250),
                top: Math.min(hoveredSystem.y, (containerRef.current?.clientHeight ?? 400) - 160)
              }}
            >
              <div className="flex items-center justify-between border-b border-eve-border pb-1">
                <span className="font-bold text-eve-text">{hoveredSystem.sys.solarSystemName}</span>
                <span className={`num-mono font-bold ${getSecurityColorClass(hoveredSystem.sys.security)}`}>
                  {showTrueSec ? hoveredSystem.sys.security.toFixed(2) : hoveredSystem.sys.security.toFixed(1)}
                </span>
              </div>
              <div className="mt-1 text-[10px] text-eve-muted">
                {hoveredSystem.sys.regionName}
                {hoveredSystem.sys.constellationName ? ` • ${hoveredSystem.sys.constellationName}` : ''}
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-1 text-[10px]">
                <div>Ship Kills: <span className="num-mono text-eve-text">{hoveredSystem.sys.shipKills}</span></div>
                <div>Pod Kills: <span className="num-mono text-eve-text">{hoveredSystem.sys.podKills}</span></div>
                <div>NPC Kills: <span className="num-mono text-eve-text">{hoveredSystem.sys.npcKills}</span></div>
                <div>Jumps (1h): <span className="num-mono text-eve-text">{hoveredSystem.sys.shipJumps}</span></div>
              </div>
              {(hoveredSystem.sys.hasIceBelt || KNOWN_ICE_SYSTEMS.has(hoveredSystem.sys.solarSystemName)) && (
                <div className="mt-1 text-[10px] text-sky-300">❄ Known Ice Belt System</div>
              )}
              {alertBySystem.get(hoveredSystem.sys.solarSystemId) && (
                <div className="mt-1 truncate text-[10px] text-amber-300">
                  ! {alertBySystem.get(hoveredSystem.sys.solarSystemId)!.message}
                </div>
              )}
              {(fleetBySystem.get(hoveredSystem.sys.solarSystemId)?.length ?? 0) > 0 && (
                <div className="mt-1 text-[10px] text-purple-300">
                  Fleet: {fleetBySystem.get(hoveredSystem.sys.solarSystemId)!.map((m) => m.characterName).join(', ')}
                </div>
              )}
              {hoveredSystem.sys.note && (
                <div className="mt-1 truncate text-[10px] italic text-eve-muted">
                  Note: {hoveredSystem.sys.note}
                </div>
              )}
            </div>
          )}

          {mapStyle === 'schematic' && selectedRegionId !== null && (
            <div className="pointer-events-none absolute bottom-3 right-3 border border-eve-border-strong bg-eve-panel px-3 py-2 text-[10px] text-eve-muted">
              <div className="mb-1 font-semibold uppercase tracking-wider text-eve-text">Legend</div>
              <div className="flex flex-wrap gap-3">
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3 bg-eve-muted" /> Same Constellation
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3 bg-rose-500" /> Inter-Constellation
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-0.5 w-3 bg-purple-500" /> Region Gate
                </span>
              </div>
            </div>
          )}

          {statusMsg && (
            <div
              role="status"
              aria-live="polite"
              className="absolute bottom-12 right-3 z-20 border border-eve-border bg-eve-panel/90 px-3 py-1.5 text-xs text-eve-accent"
            >
              {statusMsg}
            </div>
          )}

          {contextMenu && (
            <div
              className="photon-panel absolute z-30 w-48 py-1 shadow-2xl"
              style={{ left: contextMenu.x, top: contextMenu.y }}
            >
              <div className="border-b border-eve-border px-3 py-1.5 text-[11px] font-semibold text-eve-text">
                {contextMenu.system.solarSystemName}
              </div>
              <button
                type="button"
                onClick={() => void handleAutopilot(contextMenu.system, true)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted hover:text-eve-accent"
              >
                <Navigation className="h-3.5 w-3.5" />
                Set Destination
              </button>
              <button
                type="button"
                onClick={() => void handleAutopilot(contextMenu.system, false)}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-eve-text hover:bg-eve-accent-muted hover:text-eve-accent"
              >
                <MapPin className="h-3.5 w-3.5" />
                Add Waypoint
              </button>
            </div>
          )}
        </div>

        {/* Right Inspector */}
        {selectedSystem && (
          <aside className="w-72 shrink-0 overflow-y-auto border-l border-eve-border bg-eve-panel p-3 text-xs">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <div>
                <div className="text-sm font-bold text-eve-text">
                  {selectedSystem.solarSystemName}
                </div>
                <div className="text-[11px] text-eve-muted">{selectedSystem.regionName}</div>
              </div>
              <span className={`num-mono text-sm font-bold ${getSecurityColorClass(selectedSystem.security)}`}>
                {showTrueSec ? selectedSystem.security.toFixed(2) : selectedSystem.security.toFixed(1)}
              </span>
            </div>

            {alertBySystem.get(selectedSystem.solarSystemId) && (
              <div className="mt-2 border border-amber-500/50 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                <div className="font-semibold text-amber-300">Chatlog Intel Alert</div>
                <div className="mt-0.5 break-words">
                  {alertBySystem.get(selectedSystem.solarSystemId)!.message}
                </div>
              </div>
            )}

            {(() => {
              const myCharsHere = myCharLocations.filter((c) => c.systemId === selectedSystem.solarSystemId);
              if (myCharsHere.length === 0) return null;
              return (
                <div className="mt-2 border border-emerald-500/50 bg-emerald-500/10 p-2 text-[11px]">
                  <div className="font-semibold text-emerald-300">
                    My Characters ({myCharsHere.length})
                  </div>
                  <ul className="mt-1 space-y-0.5 text-eve-text">
                    {myCharsHere.map((c) => {
                      const docked = Boolean(c.docked);
                      return (
                        <li key={c.characterId} className="flex items-center justify-between gap-2 truncate">
                          <span className="truncate">
                            {c.characterName} - <span className="text-eve-muted">{c.shipName || 'Unknown Ship'}</span>
                          </span>
                          <span className={`shrink-0 text-[10px] ${docked ? 'text-amber-300' : 'text-emerald-300'}`}>
                            {docked ? 'Docked' : 'In Space'}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })()}

            {(fleetBySystem.get(selectedSystem.solarSystemId)?.length ?? 0) > 0 && (
              <div className="mt-2 border border-purple-500/50 bg-purple-500/10 p-2 text-[11px]">
                <div className="font-semibold text-purple-300">
                  Fleet Members ({fleetBySystem.get(selectedSystem.solarSystemId)!.length})
                </div>
                <ul className="mt-1 space-y-0.5 text-eve-text">
                  {fleetBySystem.get(selectedSystem.solarSystemId)!.map((m) => {
                    const fm = m as typeof m & { stationId?: number | null; structureId?: number | null };
                    const docked = Boolean(fm.stationId || fm.structureId);
                    return (
                      <li key={m.characterId} className="flex items-center justify-between gap-2 truncate">
                        <span className="truncate">
                          {m.characterName} - <span className="text-eve-muted">{m.shipName || 'Unknown Ship'}</span>
                        </span>
                        <span className={`shrink-0 text-[10px] ${docked ? 'text-amber-300' : 'text-emerald-300'}`}>
                          {docked ? 'Docked' : 'In Space'}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {(selectedSystem.solarSystemId === 31000005 || selectedSystem.solarSystemId === 30002086) && (() => {
              const isThera = selectedSystem.solarSystemId === 31000005;
              const links = isThera ? theraConnections : turnurConnections;
              return (
                <div className="my-3 border border-purple-500/40 bg-purple-500/10 p-2">
                  <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-purple-200">
                    <span>{isThera ? 'Thera' : 'Turnur'} Wormhole Links ({links.length})</span>
                  </div>
                  {links.length === 0 ? (
                    <div className="text-[11px] text-eve-muted">No active EVE-Scout connections found.</div>
                  ) : (
                    <div className="max-h-40 space-y-1 overflow-y-auto pr-1 text-[11px]">
                      {links.map((c) => (
                        <div key={c.id} className="flex items-center justify-between gap-2 border-b border-purple-500/20 pb-1 last:border-b-0">
                          <span className="truncate font-medium text-eve-text">{c.inSystemName}</span>
                          <span className="num-mono shrink-0 text-[10px] text-purple-300">
                            {c.outSignature} ↔ {c.inSignature}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}

            {(() => {
              const theraMatches = theraConnections.filter((c) => c.inSystemId === selectedSystem.solarSystemId);
              const turnurMatches = turnurConnections.filter((c) => c.inSystemId === selectedSystem.solarSystemId);
              if (theraMatches.length === 0 && turnurMatches.length === 0) return null;
              return (
                <div className="my-3 border border-purple-500/40 bg-purple-500/10 p-2">
                  <div className="mb-1.5 text-[11px] font-semibold text-purple-200">
                    Thera / Turnur Connections ({theraMatches.length + turnurMatches.length})
                  </div>
                  <div className="space-y-1.5 text-[11px]">
                    {theraMatches.map((c) => (
                      <div key={`thera-${c.id}`} className="border-b border-purple-500/20 pb-1 last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-purple-300">→ Thera</span>
                          <span className="num-mono text-[10px] text-eve-text">
                            IN {c.inSignature} / OUT {c.outSignature}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-eve-muted">
                          <span>TTL: {c.remainingHours !== undefined ? `${c.remainingHours}h` : 'Unknown'}</span>
                          <span>Ship: {c.maxShipSize ?? 'Unknown'}</span>
                        </div>
                      </div>
                    ))}
                    {turnurMatches.map((c) => (
                      <div key={`turnur-${c.id}`} className="border-b border-purple-500/20 pb-1 last:border-b-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-purple-300">→ Turnur</span>
                          <span className="num-mono text-[10px] text-eve-text">
                            IN {c.inSignature} / OUT {c.outSignature}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between text-[10px] text-eve-muted">
                          <span>TTL: {c.remainingHours !== undefined ? `${c.remainingHours}h` : 'Unknown'}</span>
                          <span>Ship: {c.maxShipSize ?? 'Unknown'}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="my-3 grid grid-cols-2 gap-2">
              <Stat label="Ship Kills (1h)" value={selectedSystem.shipKills} />
              <Stat label="Pod Kills (1h)" value={selectedSystem.podKills} />
              <Stat label="NPC Kills (1h)" value={selectedSystem.npcKills} />
              <Stat label="Jumps (1h)" value={selectedSystem.shipJumps} />
            </div>

            {(() => {
              const isTrig = selectedSystem.regionId === 10000070;
              const isEdencom = [
                'Aikoro', 'Inaya', 'Oisio', 'Poinen', 'Torrinos', 'Efu', 'Gerek', 'Halaima',
                'Kassigainen', 'Malkalen', 'Muvolailen', 'Niyabainen', 'Oicx', 'Onnamon',
                'Osmon', 'Piekura', 'Samanuni', 'Sobaseki', 'Tama', 'Uemon', 'Urlen', 'Vylade'
              ].includes(selectedSystem.solarSystemName);
              const incursionState = incursionSystems.get(selectedSystem.solarSystemId);
              const hasIce = selectedSystem.hasIceBelt || KNOWN_ICE_SYSTEMS.has(selectedSystem.solarSystemName);
              if (!isTrig && !isEdencom && !hasIce && !incursionState) return null;
              return (
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {isTrig && (
                    <span className="border border-red-500/50 bg-red-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-red-300">
                      Triglavian / Pochven
                    </span>
                  )}
                  {isEdencom && (
                    <span className="border border-sky-500/50 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                      EDENCOM Minor Victory
                    </span>
                  )}
                  {hasIce && (
                    <span className="border border-cyan-500/50 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300">
                      Possible Icebelt Spawn
                    </span>
                  )}
                  {incursionState && (
                    <span className="border border-rose-500/50 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-rose-300">
                      Active Incursion ({incursionState})
                    </span>
                  )}
                </div>
              );
            })()}

            {(() => {
              const fw = fwSystems.get(selectedSystem.solarSystemId);
              if (!fw) return null;
              const factionNames: Record<number, string> = {
                500001: 'Caldari State',
                500002: 'Minmatar Republic',
                500003: 'Amarr Empire',
                500004: 'Gallente Federation'
              };
              return (
                <div className="mb-3 border border-eve-border bg-eve-bg/70 p-2 text-xs">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                    Factional Warfare
                  </div>
                  <div className="mt-1 flex items-center justify-between">
                    <span className="text-eve-muted">Occupier:</span>
                    <span className="font-medium text-eve-text">
                      {factionNames[fw.ownerFactionId] ?? `Faction ${fw.ownerFactionId}`}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-eve-muted">Status:</span>
                    <span className="capitalize font-medium text-amber-300">{fw.contested}</span>
                  </div>
                </div>
              );
            })()}

            <div className="flex gap-2 border-b border-eve-border pb-3">
              <button
                type="button"
                onClick={() => void handleAutopilot(selectedSystem, true)}
                title={
                  effectiveMapPilotName
                    ? `Set autopilot destination for ${effectiveMapPilotName}`
                    : 'Set Destination'
                }
                className="flex-1 border border-eve-accent/60 bg-eve-accent-muted py-1.5 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
              >
                Set Destination
              </button>
              <button
                type="button"
                onClick={() => void handleAutopilot(selectedSystem, false)}
                title={
                  effectiveMapPilotName
                    ? `Add autopilot waypoint for ${effectiveMapPilotName}`
                    : 'Add Waypoint'
                }
                className="flex-1 border border-eve-border bg-eve-bg py-1.5 text-[11px] text-eve-text hover:border-eve-accent"
              >
                + Waypoint
              </button>
            </div>

            <div className="mt-3 space-y-2.5">
              <textarea
                rows={4}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="System Notes"
                className="w-full resize-none border border-eve-border bg-eve-bg p-2 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleSaveNote()}
                className="inline-flex w-full items-center justify-center gap-1.5 border border-eve-border-strong bg-eve-elevated py-1.5 text-xs font-medium text-eve-text hover:border-eve-accent"
              >
                <Crosshair className="h-3.5 w-3.5 text-eve-accent" />
                Save System Note
              </button>
            </div>

            {/* Stations & Services in selected system */}
            <div className="mt-3 border-t border-eve-border pt-2.5">
              <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                Stations &amp; Services ({sysStations.length})
              </div>
              {stationsLoading ? (
                <div className="text-[11px] text-eve-muted">Loading stations...</div>
              ) : sysStations.length === 0 ? (
                <div className="text-[11px] text-eve-muted">No NPC stations or accessible structures.</div>
              ) : (
                <div className="space-y-1.5">
                  {sysStations.map((st) => {
                    const svcLabels: Record<string, string> = {
                      cloning: 'clone bay',
                      'jump-clone-facility': 'jump clone',
                      'reprocessing-plant': 'reprocessing',
                      refinery: 'refinery',
                      labratory: 'research lab',
                      factory: 'factory',
                      'loyalty-point-store': 'loyalty point store',
                      market: 'market'
                    };
                    return (
                      <div key={st.id} className="border border-eve-border bg-eve-bg/60 p-1.5 text-[10px]">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-eve-text">{st.name}</div>
                          {effectiveMapCharId && (
                            <button
                              type="button"
                              onClick={() => void handleSetStationDest(st.id, st.name)}
                              className="shrink-0 border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[9px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                              title={
                                effectiveMapPilotName
                                  ? `Set autopilot destination to ${st.name} for ${effectiveMapPilotName}`
                                  : `Set autopilot destination to ${st.name}`
                              }
                            >
                              Set Dest
                            </button>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {(Array.isArray(st.services) ? st.services : [])
                            .filter((sv) => svcLabels[sv])
                            .map((sv) => (
                              <span
                                key={sv}
                                title={
                                  sv === 'loyalty-point-store'
                                    ? `NPC LP Store: ${st.ownerName ?? st.name.split(' - ').pop() ?? 'NPC Corp'}`
                                    : undefined
                                }
                                className="border border-eve-border bg-eve-panel px-1 py-0.5 text-[9px] text-sky-300"
                              >
                                {svcLabels[sv]}
                              </span>
                            ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        )}
      </div>

      {lpFilter && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel flex max-h-[80vh] w-full max-w-3xl flex-col gap-3 border border-eve-accent/50 bg-eve-panel p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                LP Store Stations for &ldquo;{lpFilter.itemName}&rdquo; ({lpStations.length})
              </span>
              <button
                type="button"
                onClick={() => {
                  window.localStorage.removeItem('nel:structuresLpFilter');
                  setLpFilter(null);
                  setLpStations([]);
                }}
                className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-muted hover:text-eve-text"
              >
                Close
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {lpStations.length === 0 ? (
                <div className="py-6 text-center text-xs text-eve-muted">
                  No NPC stations found for these corporations in the local SDE.
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 border-b border-eve-border bg-eve-panel text-[10px] uppercase text-eve-muted">
                    <tr>
                      <th className="px-2.5 py-2">Station</th>
                      <th className="px-2.5 py-2">System</th>
                      <th className="px-2.5 py-2 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <span>Jumps ({currentSystemId ? 'Pilot' : 'Jita'})</span>
                          <button
                            type="button"
                            onClick={() => setLpSortByDist((v) => !v)}
                            className={`border px-1.5 py-0.5 text-[9px] font-semibold ${
                              lpSortByDist
                                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                            }`}
                          >
                            Sort by Distance
                          </button>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-eve-border/50">
                    {displayedLpStations.map((st) => (
                      <tr key={st.stationId} className="hover:bg-eve-bg/50">
                        <td className="px-2.5 py-1.5 text-eve-text">{st.stationName}</td>
                        <td className="px-2.5 py-1.5 text-eve-accent">
                          {st.solarSystemName} ({showTrueSec ? st.security.toFixed(2) : st.security.toFixed(1)})
                        </td>
                        <td className="num-mono px-2.5 py-1.5 text-right text-eve-muted">
                          {st.jumps !== null ? st.jumps : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="border border-eve-border bg-eve-bg/60 p-2">
      <div className="text-[10px] text-eve-muted">{label}</div>
      <div className="num-mono mt-0.5 text-sm font-semibold text-eve-text">
        {value.toLocaleString()}
      </div>
    </div>
  );
}
