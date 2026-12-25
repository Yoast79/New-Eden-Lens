import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  ClipboardPaste,
  Clock,
  Compass,
  Copy,
  FolderOpen,
  GripVertical,
  Navigation,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Waypoints,
  X
} from 'lucide-react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import { useAccounts } from '@/core/contexts/AccountContext';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import type {
  IntelTrackerAlertEvent,
  JumpGateRow,
  RouteResultDto,
  RouteSecurityMode,
  SavedRouteRow
} from '@shared/types/modules-data';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useNavigationState } from '@/core/contexts/NavigationStateContext';
import { getSecurityColorClass } from '@/core/utils/format';
import { getPilotName } from '@/core/utils/targetPilot';

const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

export interface RouteSecurityBreakdown {
  highSec: number;
  lowSec: number;
  nullSec: number;
}

/**
 * Classifies jumps (excluding origin at index 0) into EVE Highsec (>=0.45), Lowsec (0.01..0.44), and Nullsec (<=0.0).
 */
export function computeRouteSecurityBreakdown(
  jumps: Array<{ security: number }>
): RouteSecurityBreakdown {
  let highSec = 0;
  let lowSec = 0;
  let nullSec = 0;
  for (let i = 1; i < jumps.length; i++) {
    const sec = jumps[i].security;
    if (sec >= 0.45) highSec += 1;
    else if (sec > 0) lowSec += 1;
    else nullSec += 1;
  }
  return { highSec, lowSec, nullSec };
}

export function RoutePlannerModule({ activeCharacterId, incomingClipboard }: ModuleProps) {
  const { characters } = useAccounts();
  const [pushTargetCharId, setPushTargetCharId] = useSyncedPilot();

  useEffect(() => {
    if (pushTargetCharId === null && characters.length > 0) {
      setPushTargetCharId(activeCharacterId ?? characters[0].characterId);
    }
  }, [pushTargetCharId, characters, activeCharacterId]);
  const {
    activeRoute: route,
    setActiveRoute: setRoute,
    waypoints,
    setWaypoints,
    originQuery,
    setOriginQuery,
    destQuery,
    setDestQuery,
    originSystem,
    setOriginSystem,
    destSystem,
    setDestSystem,
    securityMode,
    setSecurityMode,
    useJumpGates,
    setUseJumpGates,
    useTheraTurnur,
    setUseTheraTurnur,
    pushEveryJump,
    setPushEveryJump,
    avoidSystems,
    setAvoidSystems,
    respectAvoidList,
    setRespectAvoidList,
    navigateToMapSystem
  } = useNavigationState();

  const [originHits, setOriginHits] = useState<SolarSystemRow[]>([]);
  const [destHits, setDestHits] = useState<SolarSystemRow[]>([]);

  // Avoid System Manager state
  const [avoidDrawerOpen, setAvoidDrawerOpen] = useState(false);
  const [avoidPasteInput, setAvoidPasteInput] = useState('');
  const [avoidQuery, setAvoidQuery] = useState('');
  const [avoidHits, setAvoidHits] = useState<SolarSystemRow[]>([]);

  // Waypoints & Route UI state
  const [waypointsDirty, setWaypointsDirty] = useState(false);
  const [dragWpIdx, setDragWpIdx] = useState<number | null>(null);
  const [addWpQuery, setAddWpQuery] = useState('');
  const [addWpHits, setAddWpHits] = useState<SolarSystemRow[]>([]);
  const [pasteInput, setPasteInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Saved routes state
  const [savedRoutes, setSavedRoutes] = useState<SavedRouteRow[]>([]);
  const [routeName, setRouteName] = useState('');
  const [routeDesc, setRouteDesc] = useState('');
  const [editingSavedRoute, setEditingSavedRoute] = useState<SavedRouteRow | null>(null);
  const [savedDrawerOpen, setSavedDrawerOpen] = useState(false);
  const [savePopupOpen, setSavePopupOpen] = useState(false);
  const [showTruesec, setShowTruesec] = useState(false);
  const [etaModalOpen, setEtaModalOpen] = useState(false);
  const [etaAlignSec, setEtaAlignSec] = useState(() => localStorage.getItem('eveLens:etaAlignSec') ?? '4.5');
  const [etaWarpSpeed, setEtaWarpSpeed] = useState(() => localStorage.getItem('eveLens:etaWarpSpeed') ?? '3.0');
  const [etaAutopilot, setEtaAutopilot] = useState(() => localStorage.getItem('eveLens:etaAutopilot') === 'true');
  const [gpsFollow, setGpsFollow] = useState<boolean>(
    () => localStorage.getItem('eveLens:routeGpsFollow') !== 'false'
  );
  const [etaResult, setEtaResult] = useState<{
    totalSeconds: number;
    totalAu: number;
    jumpsCount: number;
    usingGateDb: boolean;
    legs: Array<{ systemId: number; distAu: number; legSeconds: number }>;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: 'route'; id: number } | { kind: 'gate'; id: number } | { kind: 'clear' } | { kind: 'avoid' } | null
  >(null);

  // Jump Gates state
  const [jumpGates, setJumpGates] = useState<JumpGateRow[]>([]);
  const [jumpGateDrawerOpen, setJumpGateDrawerOpen] = useState(false);
  const [jumpGateInput, setJumpGateInput] = useState('');

  // Live Chatlog Intel events (< 2 hours)
  const [chatlogEvents, setChatlogEvents] = useState<IntelTrackerAlertEvent[]>([]);

  // Persist ETA settings & auto-calculate ETA when route changes
  useEffect(() => {
    localStorage.setItem('eveLens:etaAlignSec', etaAlignSec);
    localStorage.setItem('eveLens:etaWarpSpeed', etaWarpSpeed);
    localStorage.setItem('eveLens:etaAutopilot', String(etaAutopilot));
  }, [etaAlignSec, etaWarpSpeed, etaAutopilot]);

  useEffect(() => {
    if (!route || route.jumps.length < 2) {
      setEtaResult(null);
      return;
    }
    let cancelled = false;
    void window.eveLens.nav
      .calculateRouteEta({
        systemIds: route.jumps.map((j) => j.solarSystemId),
        alignTimeSec: Number(etaAlignSec) || 4.5,
        warpSpeedAuPerSec: Number(etaWarpSpeed) || 3.0,
        autopilot: etaAutopilot
      })
      .then((res) => {
        if (!cancelled) setEtaResult(res);
      });
    return () => {
      cancelled = true;
    };
  }, [route, etaAlignSec, etaWarpSpeed, etaAutopilot]);

  // Keep ESI system kills (last hour) up to date on mount and every 5 minutes
  useEffect(() => {
    void window.eveLens.nav.syncSystemActivity().catch(() => {});
    const timer = window.setInterval(() => {
      void window.eveLens.nav.syncSystemActivity().catch(() => {});
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, []);

  // Persist GPS follow setting
  useEffect(() => {
    localStorage.setItem('eveLens:routeGpsFollow', String(gpsFollow));
  }, [gpsFollow]);

  // Live location tracker: remove entered system from route, handle diversions & loops safely
  const lastSeenSystemIdRef = useRef<number | null>(null);
  const gpsCharId = pushTargetCharId ?? activeCharacterId;
  useEffect(() => {
    if (!gpsFollow || !gpsCharId || !route || route.jumps.length === 0) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
          `/characters/${gpsCharId}/location`,
          { characterId: gpsCharId }
        );
        if (cancelled || !loc?.solar_system_id) return;
        const sysId = loc.solar_system_id;
        if (sysId === lastSeenSystemIdRef.current) return;
        lastSeenSystemIdRef.current = sysId;

        const matchIdx = route.jumps.findIndex((j) => j.solarSystemId === sysId);
        if (matchIdx === -1) return; // Diverted off-route: keep route intact

        const remaining = route.jumps.slice(matchIdx + 1);
        setRoute({
          ...route,
          jumps: remaining,
          totalJumps: Math.max(0, remaining.length - 1)
        });
      } catch {
        // ignore transient ESI location errors
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [gpsFollow, gpsCharId, route, setRoute]);

  const loadSavedAndGates = useCallback(async () => {
    const [routesList, gatesList] = await Promise.all([
      window.eveLens.nav.listSavedRoutes(),
      window.eveLens.nav.listJumpGates()
    ]);
    setSavedRoutes(routesList);
    setJumpGates(gatesList);
  }, []);

  useEffect(() => {
    void loadSavedAndGates();
    if (!originSystem || !destSystem) {
      void (async () => {
        const [jita, amarr] = await Promise.all([
          window.eveLens.sde.searchSystems('Jita', 1),
          window.eveLens.sde.searchSystems('Amarr', 1)
        ]);
        if (!originSystem && jita[0]) setOriginSystem(jita[0]);
        if (!destSystem && amarr[0]) setDestSystem(amarr[0]);
      })();
    }
    void window.eveLens.intelTracker.getRecentEvents().then(setChatlogEvents);
    const unsubSync = window.eveLens.intelTracker.onEventsSync(setChatlogEvents);
    const unsubEvent = window.eveLens.intelTracker.onEvent((ev) => {
      setChatlogEvents((prev) => [ev, ...prev].slice(0, 150));
    });
    return () => {
      unsubSync();
      unsubEvent();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadSavedAndGates]);

  const chatlogMentionedSystemIds = useMemo(() => {
    const now = Date.now();
    const ids = new Set<number>();
    for (const ev of chatlogEvents) {
      if (ev.solarSystemId && now - ev.timestamp < TWO_HOURS_MS) {
        ids.add(ev.solarSystemId);
      }
    }
    return ids;
  }, [chatlogEvents]);

  const syncWaypointsFromRoute = useCallback((res: RouteResultDto) => {
    const majors =
      res.majorWaypoints.length >= 2
        ? res.majorWaypoints
        : res.jumps.filter((j) => j.isWaypoint);
    const list =
      majors.length >= 2
        ? majors
        : res.jumps.length >= 2
          ? [res.jumps[0], res.jumps[res.jumps.length - 1]]
          : res.jumps;
    setWaypoints(
      list.map((w) => ({
        solarSystemId: w.solarSystemId,
        solarSystemName: w.solarSystemName,
        security: w.security
      }))
    );
    setWaypointsDirty(false);
  }, []);

  const getActiveAvoidIds = useCallback(
    (respectOverride?: boolean) => {
      const shouldRespect = respectOverride ?? respectAvoidList;
      return shouldRespect ? avoidSystems.map((s) => s.solarSystemId) : [];
    },
    [respectAvoidList, avoidSystems]
  );

  const parseAndLoadPastedSystems = useCallback(
    async (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;

      const lines = trimmed
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      // Detect EVE "Manage Route" / Autopilot format (`Current location: X`, `• Y`, `1. Z(Solar System) ...`)
      const hasGameFormat = lines.some(
        (l) => /^Current location:/i.test(l) || /^[•·*-]\s+/.test(l) || /^\d+\.\s+/.test(l)
      );

      if (hasGameFormat) {
        const entries: Array<{ name: string; isWaypoint: boolean; waypointIndex?: number }> = [];
        for (const line of lines) {
          const curMatch = /^Current location:\s*(.+)$/i.exec(line);
          if (curMatch) {
            entries.push({ name: curMatch[1].trim(), isWaypoint: true, waypointIndex: 0 });
            continue;
          }
          const wpMatch = /^(\d+)\.\s*([^(]+?)(?:\(.*)?$/.exec(line);
          if (wpMatch) {
            entries.push({
              name: wpMatch[2].trim(),
              isWaypoint: true,
              waypointIndex: Number(wpMatch[1])
            });
            continue;
          }
          const dotMatch = /^[•·*-]\s*(.+)$/.exec(line);
          if (dotMatch) {
            entries.push({ name: dotMatch[1].trim(), isWaypoint: false });
          }
        }

        const res = await window.eveLens.nav.resolveRouteShareCode({ entries });
        if (res.jumps.length > 0) {
          setRoute(res);
          syncWaypointsFromRoute(res);
          const first = res.jumps[0];
          const last = res.jumps[res.jumps.length - 1];
          setOriginQuery(first.solarSystemName);
          setDestQuery(last.solarSystemName);
          setStatusMsg(
            `Loaded ${res.jumps.length} systems from EVE route.`
          );
        }
        return;
      }

      // Smart plain list of systems (newline, comma, ->, /, ;, or tab separated)
      const plainNames = trimmed
        .split(/\r?\n|->|,|;|\/|\t/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);

      if (plainNames.length === 0) return;

      const resolved = await window.eveLens.nav.resolveRouteShareCode({ systemNames: plainNames });
      const wpList = resolved.jumps.map((j) => ({
        solarSystemId: j.solarSystemId,
        solarSystemName: j.solarSystemName,
        security: j.security
      }));
      if (wpList.length >= 2) {
        setWaypoints(wpList);
        setWaypointsDirty(false);
        setOriginQuery(wpList[0].solarSystemName);
        setDestQuery(wpList[wpList.length - 1].solarSystemName);
        const solved = await window.eveLens.nav.findRoute({
          originSystemId: wpList[0].solarSystemId,
          destinationSystemId: wpList[wpList.length - 1].solarSystemId,
          waypointSystemIds: wpList.map((w) => w.solarSystemId),
          securityMode,
          avoidSystemIds: getActiveAvoidIds(),
          useTheraTurnur,
          useJumpGates
        });
        setRoute(solved);
        setStatusMsg(
          `Calculated route across ${wpList.length} waypoints (${solved.totalJumps} total jumps).`
        );
      } else {
        setStatusMsg('Could not resolve at least 2 valid solar systems from the pasted list.');
      }
    },
    [securityMode, getActiveAvoidIds, useTheraTurnur, useJumpGates, syncWaypointsFromRoute]
  );

  useEffect(() => {
    if (incomingClipboard && incomingClipboard.format === 'route') {
      setPasteInput(incomingClipboard.raw);
      void parseAndLoadPastedSystems(incomingClipboard.raw);
    }
  }, [incomingClipboard, parseAndLoadPastedSystems]);

  const resolveEndpoint = async (
    query: string,
    selected: SolarSystemRow | null
  ): Promise<SolarSystemRow | null> => {
    const trimmed = query.trim();
    if (selected && selected.solarSystemName.toLowerCase() === trimmed.toLowerCase()) {
      return selected;
    }
    if (!trimmed) return selected;
    const hits = await window.eveLens.sde.searchSystems(trimmed, 5);
    const exact = hits.find((h) => h.solarSystemName.toLowerCase() === trimmed.toLowerCase());
    return exact ?? hits[0] ?? selected;
  };

  const handleCalculateFromOriginDest = async () => {
    const [orig, dest] = await Promise.all([
      resolveEndpoint(originQuery, originSystem),
      resolveEndpoint(destQuery, destSystem)
    ]);
    if (!orig || !dest) {
      setStatusMsg('Please select valid Origin and Destination systems.');
      return;
    }
    setOriginSystem(orig);
    setOriginQuery(orig.solarSystemName);
    setDestSystem(dest);
    setDestQuery(dest.solarSystemName);
    setOriginHits([]);
    setDestHits([]);

    const wpList = [orig.solarSystemId, dest.solarSystemId];
    setWaypoints([
      { solarSystemId: orig.solarSystemId, solarSystemName: orig.solarSystemName, security: orig.security },
      { solarSystemId: dest.solarSystemId, solarSystemName: dest.solarSystemName, security: dest.security }
    ]);
    setWaypointsDirty(false);

    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await window.eveLens.nav.findRoute({
        originSystemId: orig.solarSystemId,
        destinationSystemId: dest.solarSystemId,
        waypointSystemIds: wpList,
        securityMode,
        avoidSystemIds: getActiveAvoidIds(),
        useTheraTurnur,
        useJumpGates
      });
      setRoute(res);
      if (res.jumps.length === 0) {
        setStatusMsg('No valid route found with the current security/avoid filters.');
      } else {
        setStatusMsg(`Calculated (${securityMode.replace('_', ' ')}): ${res.totalJumps} jumps.`);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleOptimize = async (modeOverride?: RouteSecurityMode, respectOverride?: boolean) => {
    const mode = modeOverride ?? securityMode;
    const wpList =
      waypoints.length >= 2
        ? waypoints.map((w) => w.solarSystemId)
        : originSystem && destSystem
          ? [originSystem.solarSystemId, destSystem.solarSystemId]
          : [];
    if (wpList.length < 2) return;

    setLoading(true);
    setStatusMsg(null);
    try {
      const res = await window.eveLens.nav.findRoute({
        originSystemId: wpList[0],
        destinationSystemId: wpList[wpList.length - 1],
        waypointSystemIds: wpList,
        securityMode: mode,
        avoidSystemIds: getActiveAvoidIds(respectOverride),
        useTheraTurnur,
        useJumpGates
      });
      setRoute(res);
      if (waypoints.length < 2 && res.jumps.length >= 2) {
        syncWaypointsFromRoute(res);
      } else {
        setWaypointsDirty(false);
      }
      if (res.jumps.length === 0) {
        setStatusMsg('No valid route found with the current security/avoid filters.');
      } else {
        setStatusMsg(`Calculated (${mode.replace('_', ' ')}): ${res.totalJumps} jumps.`);
      }
    } finally {
      setLoading(false);
    }
  };

  const autoCalcSeqRef = useRef(0);
  const prevOriginDestKeyRef = useRef<string>('');
  const originDestKey =
    originSystem && destSystem
      ? `${originSystem.solarSystemId}->${destSystem.solarSystemId}`
      : '';

  useEffect(() => {
    const originDestChanged = originDestKey !== '' && originDestKey !== prevOriginDestKeyRef.current;
    if (originDestKey) {
      prevOriginDestKeyRef.current = originDestKey;
    }

    const useOriginDest =
      Boolean(originSystem && destSystem && originSystem.solarSystemId !== destSystem.solarSystemId) &&
      (originDestChanged ? waypoints.length <= 2 : waypoints.length < 2);

    const targetWpIds = useOriginDest && originSystem && destSystem
      ? [originSystem.solarSystemId, destSystem.solarSystemId]
      : waypoints.length >= 2
        ? waypoints.map((w) => w.solarSystemId)
        : [];

    if (targetWpIds.length < 2) return;

    const seq = ++autoCalcSeqRef.current;
    const timer = setTimeout(() => {
      void (async () => {
        setLoading(true);
        try {
          const res = await window.eveLens.nav.findRoute({
            originSystemId: targetWpIds[0],
            destinationSystemId: targetWpIds[targetWpIds.length - 1],
            waypointSystemIds: targetWpIds,
            securityMode,
            avoidSystemIds: getActiveAvoidIds(),
            useTheraTurnur,
            useJumpGates
          });
          if (seq !== autoCalcSeqRef.current) return;
          setRoute(res);
          if (useOriginDest && originSystem && destSystem) {
            setWaypoints([
              {
                solarSystemId: originSystem.solarSystemId,
                solarSystemName: originSystem.solarSystemName,
                security: originSystem.security
              },
              {
                solarSystemId: destSystem.solarSystemId,
                solarSystemName: destSystem.solarSystemName,
                security: destSystem.security
              }
            ]);
            setWaypointsDirty(false);
          }
          if (res.jumps.length === 0) {
            setStatusMsg('No valid route found with the current security/avoid filters.');
          } else {
            setStatusMsg(`Calculated (${securityMode.replace('_', ' ')}): ${res.totalJumps} jumps.`);
          }
        } finally {
          if (seq === autoCalcSeqRef.current) {
            setLoading(false);
          }
        }
      })();
    }, 100);

    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [originDestKey, securityMode, useTheraTurnur, useJumpGates, respectAvoidList, avoidSystems]);

  const secBreakdown = useMemo(
    () => (route ? computeRouteSecurityBreakdown(route.jumps) : null),
    [route]
  );

  const handleSaveRoute = async () => {
    if (!route || route.jumps.length === 0) return;
    const wpIds =
      waypoints.length >= 2
        ? waypoints.map((w) => w.solarSystemId)
        : route.majorWaypoints.length >= 2
          ? route.majorWaypoints.map((w) => w.solarSystemId)
          : route.jumps.map((j) => j.solarSystemId);
    const sharePayload = {
      v: 2,
      mode: securityMode,
      useTheraTurnur,
      useJumpGates,
      pushEveryJump,
      waypointIds: wpIds,
      ids: route.jumps.map((j) => j.solarSystemId)
    };
    const encoded = 'NEL-R1:' + btoa(JSON.stringify(sharePayload)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const list = await window.eveLens.nav.saveRoute({
      name:
        routeName.trim() ||
        `${route.jumps[0].solarSystemName} → ${route.jumps[route.jumps.length - 1].solarSystemName}`,
      description: routeDesc.trim(),
      waypoints: wpIds,
      securityMode,
      shareCode: encoded
    });
    setSavedRoutes(list);
    setStatusMsg('Route saved with waypoints & options.');
  };

  const handleEditSavedRoute = async () => {
    if (!editingSavedRoute) return;
    const list = await window.eveLens.nav.renameRoute(
      editingSavedRoute.id,
      routeName.trim() || editingSavedRoute.name,
      routeDesc.trim()
    );
    setSavedRoutes(list);
    setEditingSavedRoute(null);
    setStatusMsg('Saved route updated.');
  };

  const handleDeleteSelected = async (id: number) => {
    const list = await window.eveLens.nav.deleteRoute(id);
    setSavedRoutes(list);
  };

  const handleAddAvoidPaste = async () => {
    const names = avoidPasteInput
      .split(/\r?\n|->|,|;|\/|\t/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (names.length === 0) return;

    const resolved = await window.eveLens.nav.resolveRouteShareCode({ systemNames: names });
    if (resolved.jumps.length === 0) {
      setStatusMsg('No matching solar systems found in avoid list paste.');
      return;
    }
    setAvoidSystems((prev) => {
      const existing = new Set(prev.map((p) => p.solarSystemId));
      const next = [...prev];
      for (const j of resolved.jumps) {
        if (!existing.has(j.solarSystemId)) {
          existing.add(j.solarSystemId);
          next.push({
            solarSystemId: j.solarSystemId,
            solarSystemName: j.solarSystemName,
            constellationId: 0,
            regionId: j.regionId,
            security: j.security,
            x: 0,
            y: 0,
            z: 0,
            sunTypeId: null,
            wormholeClass: null,
            wormholeEffect: null
          });
        }
      }
      return next;
    });
    setAvoidPasteInput('');
    setStatusMsg(`Added ${resolved.jumps.length} system(s) to Avoid List.`);
  };

  const handlePushToAutopilot = async () => {
    if (!route || route.jumps.length === 0) return;
    if (pushTargetCharId === null) {
      setStatusMsg('Select a character to push waypoints to EVE.');
      return;
    }

    const targets = pushEveryJump ? route.jumps.slice(1) : route.majorWaypoints.filter((w) => w.waypointIndex !== 0);
    if (targets.length === 0) return;

    const targetPilotName = getPilotName(pushTargetCharId, characters);
    setLoading(true);
    try {
      for (let i = 0; i < targets.length; i++) {
        await window.eveLens.nav.setAutopilotWaypoint(
          pushTargetCharId,
          targets[i].solarSystemId,
          i === 0,
          false
        );
      }
      setStatusMsg(
        `Pushed ${targets.length} ${pushEveryJump ? 'systems' : 'waypoints'} to EVE Autopilot${
          targetPilotName ? ` for ${targetPilotName}` : ''
        }.`
      );
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Failed to push waypoints');
    } finally {
      setLoading(false);
    }
  };

  const displayedList = route ? route.jumps : [];

  return (
    <div className="flex h-full flex-col gap-3 p-4 overflow-hidden">
      <div className="relative z-30 grid grid-cols-1 gap-3 lg:grid-cols-12">
        {/* Route Matrix Controls */}
        <div className="photon-panel space-y-2.5 p-3 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border pb-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
              <Compass className="h-4 w-4 text-eve-accent" />
              Route Planner
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setJumpGateDrawerOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-medium ${
                  jumpGateDrawerOpen
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border-strong bg-eve-elevated text-eve-text hover:border-eve-accent'
                }`}
              >
                <Waypoints className="h-3 w-3 text-eve-accent" />
                Jump Gate Manager ({jumpGates.length})
              </button>
              <button
                type="button"
                onClick={() => setAvoidDrawerOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-medium ${
                  avoidDrawerOpen
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border-strong bg-eve-elevated text-eve-text hover:border-eve-accent'
                }`}
              >
                <Ban className="h-3 w-3 text-eve-danger" />
                Avoid Systems ({avoidSystems.length})
              </button>
              <button
                type="button"
                onClick={() => setSavedDrawerOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-[11px] font-medium ${
                  savedDrawerOpen
                    ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                    : 'border-eve-border-strong bg-eve-elevated text-eve-text hover:border-eve-accent'
                }`}
              >
                <FolderOpen className="h-3 w-3 text-eve-accent" />
                Saved Routes ({savedRoutes.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[1fr_auto_1fr]">
            <SystemPicker
              label="Origin"
              query={originQuery}
              selected={originSystem}
              hits={originHits}
              onQueryChange={async (q) => {
                setOriginQuery(q);
                setOriginHits(q.length >= 2 ? await window.eveLens.sde.searchSystems(q, 8) : []);
              }}
              onSelect={(s) => {
                setOriginSystem(s);
                setOriginQuery(s.solarSystemName);
                setOriginHits([]);
                setWaypoints([]);
                setWaypointsDirty(false);
              }}
            />
            <button
              type="button"
              title="Swap Origin & Destination"
              onClick={() => {
                setOriginSystem(destSystem);
                setDestSystem(originSystem);
                setOriginQuery(destQuery);
                setDestQuery(originQuery);
                setWaypoints([]);
                setWaypointsDirty(false);
              }}
              className="inline-flex h-[30px] items-center justify-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 text-[11px] text-eve-accent hover:border-eve-accent"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              <span className="sm:hidden">Swap</span>
            </button>
            <SystemPicker
              label="Destination"
              query={destQuery}
              selected={destSystem}
              hits={destHits}
              onQueryChange={async (q) => {
                setDestQuery(q);
                setDestHits(q.length >= 2 ? await window.eveLens.sde.searchSystems(q, 8) : []);
              }}
              onSelect={(s) => {
                setDestSystem(s);
                setDestQuery(s.solarSystemName);
                setDestHits([]);
                setWaypoints([]);
                setWaypointsDirty(false);
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['shortest', 'Shortest'],
                  ['highsec_only', 'Safest (Highsec)'],
                  ['avoid_low_null', 'Avoid Low/Null'],
                  ['most_dangerous', 'Most Dangerous']
                ] as Array<[RouteSecurityMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setSecurityMode(mode)}
                  className={`border px-2 py-1 text-[11px] ${
                    securityMode === mode
                      ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-eve-text">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={respectAvoidList}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRespectAvoidList(next);
                    if (route && route.jumps.length > 0) {
                      void handleOptimize(undefined, next);
                    }
                  }}
                />
                Use avoid list ({avoidSystems.length})
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={useJumpGates}
                  onChange={(e) => setUseJumpGates(e.target.checked)}
                />
                Use Jump Gates
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={useTheraTurnur}
                  onChange={(e) => setUseTheraTurnur(e.target.checked)}
                />
                Use Thera / Turnur
              </label>
            </div>
          </div>

          {useJumpGates && (
            <div className="flex items-start gap-2 border border-eve-warning/50 bg-eve-warning/10 px-2.5 py-1.5 text-[11px] text-eve-warning">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <div>
                {jumpGates.length === 0
                  ? 'No jump gates saved yet (click "Jump Gate Manager" above to paste System A > System B pairs). '
                  : ''}
                Caution: Alliance jump gates may be inaccessible due to wrong character/standings,
                low fuel, or being reinforced/under attack.
              </div>
            </div>
          )}

          {/* Calculate Route Button */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] text-eve-muted">
              {avoidSystems.length > 0
                ? respectAvoidList
                  ? `Avoiding ${avoidSystems.length} system(s)`
                  : `Ignoring ${avoidSystems.length} avoided system(s)`
                : 'No systems in avoid list'}
            </span>
            <button
              type="button"
              disabled={loading || (!originQuery.trim() && !originSystem) || (!destQuery.trim() && !destSystem)}
              onClick={() => void handleCalculateFromOriginDest()}
              className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-4 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25 disabled:opacity-40"
            >
              <Navigation className="h-3.5 w-3.5" />
              {loading ? 'Calculating...' : 'Calculate Route'}
            </button>
          </div>
        </div>

        {/* Paste, Save/Load & In-Game Sync */}
        <div className="photon-panel flex flex-col justify-between gap-2 p-3 lg:col-span-5">
          <div className="flex items-center justify-between border-b border-eve-border pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">
              Paste Route / Save &amp; Sync
            </span>
            <button
              type="button"
              onClick={async () => {
                const txt = pasteInput.trim()
                  ? pasteInput
                  : await window.eveLens.clipboard.readText();
                if (!pasteInput.trim()) setPasteInput(txt);
                void parseAndLoadPastedSystems(txt);
              }}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-0.5 text-[11px] font-medium text-eve-text hover:border-eve-accent hover:text-eve-accent"
            >
              <ClipboardPaste className="h-3 w-3" />
              Load Pasted Route
            </button>
          </div>

          <textarea
            rows={3}
            value={pasteInput}
            onChange={(e) => setPasteInput(e.target.value)}
            placeholder="Paste a route or list of systems here"
            className="w-full resize-none border border-eve-border bg-eve-bg p-2 font-mono text-xs text-eve-text focus:border-eve-accent focus:outline-none"
          />

          <div className="grid grid-cols-2 gap-1.5">
            <input
              type="text"
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="Route name..."
              className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
            />
            <input
              type="text"
              value={routeDesc}
              onChange={(e) => setRouteDesc(e.target.value)}
              placeholder="Description..."
              className="border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-eve-text">
            <input
              type="checkbox"
              checked={pushEveryJump}
              onChange={(e) => setPushEveryJump(e.target.checked)}
            />
            Push every system in order (unchecked = waypoints only)
          </label>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              disabled={!route || route.jumps.length === 0}
              onClick={() => {
                setEditingSavedRoute(null);
                if (route && !routeName.trim()) {
                  setRouteName(
                    `${route.jumps[0].solarSystemName} → ${route.jumps[route.jumps.length - 1].solarSystemName}`
                  );
                }
                setSavePopupOpen(true);
              }}
              className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent disabled:opacity-40"
            >
              <Save className="h-3 w-3 text-eve-accent" />
              Save
            </button>
            <button
              type="button"
              onClick={() => setSavedDrawerOpen((v) => !v)}
              className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
            >
              <FolderOpen className="h-3 w-3 text-eve-accent" />
              Load
            </button>
            {route && route.jumps.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={async () => {
                    const listText = (waypoints.length >= 2
                      ? waypoints.map((w) => w.solarSystemName)
                      : route.jumps.map((j) => j.solarSystemName)
                    ).join(', ');
                    await window.eveLens.clipboard.writeText(listText);
                    setStatusMsg('Copied waypoint plain text list to clipboard.');
                  }}
                  className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
                >
                  <Copy className="h-3 w-3 text-eve-accent" />
                  Copy Plain Text
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const systems =
                      waypoints.length >= 2
                        ? waypoints.map((w) => ({ id: w.solarSystemId, name: w.solarSystemName }))
                        : route.jumps.map((j) => ({ id: j.solarSystemId, name: j.solarSystemName }));
                    const chatLinks = systems
                      .map((s) => `<url=showinfo:5//${s.id}>${s.name}</url>`)
                      .join(' -> ');
                    await window.eveLens.clipboard.writeText(chatLinks);
                    setStatusMsg('Copied clickable EVE chat links to clipboard.');
                  }}
                  className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
                >
                  <Copy className="h-3 w-3 text-eve-accent" />
                  Copy Chat Links
                </button>
              </>
            )}
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                disabled={!route || route.jumps.length === 0 || loading || pushTargetCharId === null}
                onClick={() => void handlePushToAutopilot()}
                title={(() => {
                  const pName = getPilotName(pushTargetCharId, characters);
                  return pName ? `Push route to EVE Autopilot for ${pName}` : 'Push route to EVE Autopilot';
                })()}
                className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent disabled:opacity-40"
              >
                <Send className="h-3 w-3" />
                Push to...
              </button>
              <PilotSelector
                characters={characters}
                value={pushTargetCharId}
                onChange={setPushTargetCharId}
                label="Pilot"
                emptyText="No characters"
              />
            </div>
          </div>
          {route && route.jumps.length > 0 && (
            <div className="text-[10px] text-eve-muted">
              Chat links can be pasted into an in-game EVE note or chat channel MOTD to automatically generate clickable links for the waypoints.
            </div>
          )}
          {statusMsg && (
            <div role="status" aria-live="polite" className="text-[11px] text-eve-accent">
              {statusMsg}
            </div>
          )}
        </div>
      </div>

      {/* Jump Gate Manager Drawer */}
      {jumpGateDrawerOpen && (
        <div className="photon-panel space-y-2 p-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
                Jump Gate Manager
              </div>
              <p className="text-[11px] text-eve-muted">
                Manage Alliance Ansiblex Jump Gates to include player-owned shortcuts when &ldquo;Use Jump Gates&rdquo; is enabled. Paste pairs as <span className="font-mono text-eve-text">System A &gt; System B</span>.
              </p>
            </div>
            <button type="button" onClick={() => setJumpGateDrawerOpen(false)}>
              <X className="h-3.5 w-3.5 text-eve-muted hover:text-eve-text" />
            </button>
          </div>
          <div className="flex gap-2">
            <textarea
              rows={2}
              value={jumpGateInput}
              onChange={(e) => setJumpGateInput(e.target.value)}
              placeholder={`1DQ1-A > T5ZI-S\nMJ-5F9 > R1O-GN`}
              className="flex-1 resize-none border border-eve-border bg-eve-bg p-2 font-mono text-xs text-eve-text"
            />
            <button
              type="button"
              onClick={async () => {
                const list = await window.eveLens.nav.importJumpGatesText(jumpGateInput);
                setJumpGates(list);
                setJumpGateInput('');
              }}
              className="border border-eve-accent/60 bg-eve-accent-muted px-3 text-xs font-semibold text-eve-accent"
            >
              Add Gates
            </button>
          </div>
          {jumpGates.length > 0 && (
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
              {jumpGates.map((g) => (
                <span
                  key={g.id}
                  className="inline-flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px]"
                >
                  <span>
                    {g.fromSystemName} ↔ {g.toSystemName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete({ kind: 'gate', id: g.id })}
                    className="text-eve-muted hover:text-eve-danger"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Avoid System Manager Drawer */}
      {avoidDrawerOpen && (
        <div className="photon-panel space-y-2 p-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-danger">
                Avoid System Manager
              </div>
              <p className="text-[11px] text-eve-muted">
                Paste a list of systems (newline or comma-separated) or search to add systems to avoid. Toggle &ldquo;Adhere to Avoid List&rdquo; on any route to apply or ignore this list.
              </p>
            </div>
            <button type="button" onClick={() => setAvoidDrawerOpen(false)}>
              <X className="h-3.5 w-3.5 text-eve-muted hover:text-eve-text" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex gap-2">
              <textarea
                rows={2}
                value={avoidPasteInput}
                onChange={(e) => setAvoidPasteInput(e.target.value)}
                placeholder="Paste systems to avoid (e.g. Uedama, Ahbazon, Tama)..."
                className="flex-1 resize-none border border-eve-border bg-eve-bg p-2 font-mono text-xs text-eve-text focus:border-eve-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleAddAvoidPaste()}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 text-xs font-semibold text-eve-accent"
              >
                Add List
              </button>
            </div>
            <div className="space-y-1">
              <input
                type="text"
                value={avoidQuery}
                onChange={async (e) => {
                  const q = e.target.value;
                  setAvoidQuery(q);
                  setAvoidHits(q.length >= 2 ? await window.eveLens.sde.searchSystems(q, 6) : []);
                }}
                placeholder="Search system to avoid..."
                className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
              />
              {avoidHits.length > 0 && (
                <div className="flex flex-wrap gap-1 border border-eve-border bg-eve-bg p-1.5">
                  {avoidHits.map((s) => (
                    <button
                      key={s.solarSystemId}
                      type="button"
                      onClick={() => {
                        if (!avoidSystems.some((a) => a.solarSystemId === s.solarSystemId)) {
                          setAvoidSystems((prev) => [...prev, s]);
                        }
                        setAvoidQuery('');
                        setAvoidHits([]);
                      }}
                      className="inline-flex items-center gap-1 border border-eve-border px-2 py-0.5 text-[11px] hover:border-eve-accent"
                    >
                      <Plus className="h-3 w-3 text-eve-accent" />
                      {s.solarSystemName}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
          {avoidSystems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {avoidSystems.map((s) => (
                <span
                  key={s.solarSystemId}
                  className="inline-flex items-center gap-1 border border-eve-danger/40 bg-eve-danger/10 px-2 py-0.5 text-[11px] text-eve-danger"
                >
                  {s.solarSystemName}
                  <button
                    type="button"
                    onClick={() =>
                      setAvoidSystems((prev) =>
                        prev.filter((a) => a.solarSystemId !== s.solarSystemId)
                      )
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={() => setConfirmDelete({ kind: 'avoid' })}
                className="ml-auto text-[11px] text-eve-muted hover:text-eve-danger"
              >
                Clear All
              </button>
            </div>
          )}
        </div>
      )}

      {/* Saved Routes Drawer */}
      {savedDrawerOpen && (
        <div className="photon-panel max-h-40 overflow-y-auto p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-eve-muted">
              Saved Routes
            </span>
            <button
              type="button"
              title="Close Saved Routes"
              onClick={() => setSavedDrawerOpen(false)}
              className="text-eve-muted hover:text-eve-text"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {savedRoutes.length === 0 ? (
            <div className="text-xs text-eve-muted">No saved routes yet.</div>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
              {savedRoutes.map((sr) => (
                <div
                  key={sr.id}
                  className="flex items-center justify-between border border-eve-border bg-eve-bg/60 px-2.5 py-1.5 text-xs"
                >
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await window.eveLens.nav.resolveRouteShareCode({
                        shareCode: sr.shareCode
                      });
                      setRoute(res);
                      syncWaypointsFromRoute(res);
                      setRouteName(sr.name);
                      setRouteDesc(sr.description);
                      setSecurityMode(res.meta?.securityMode ?? sr.securityMode);
                      if (res.meta?.useTheraTurnur !== undefined) setUseTheraTurnur(res.meta.useTheraTurnur);
                      if (res.meta?.useJumpGates !== undefined) setUseJumpGates(res.meta.useJumpGates);
                      if (res.meta?.pushEveryJump !== undefined) setPushEveryJump(res.meta.pushEveryJump);
                      if (res.jumps.length >= 2) {
                        setOriginQuery(res.jumps[0].solarSystemName);
                        setDestQuery(res.jumps[res.jumps.length - 1].solarSystemName);
                      }
                      setStatusMsg(`Loaded saved route "${sr.name}" (${res.totalJumps} jumps).`);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate font-semibold text-eve-text">{sr.name}</div>
                    {sr.description && (
                      <div className="truncate text-[10px] text-eve-muted">{sr.description}</div>
                    )}
                  </button>
                  <div className="ml-2 flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Edit saved route"
                      onClick={() => {
                        setEditingSavedRoute(sr);
                        setRouteName(sr.name);
                        setRouteDesc(sr.description);
                        setSavePopupOpen(true);
                      }}
                      className="inline-flex items-center gap-1 border border-eve-border bg-eve-elevated px-1.5 py-0.5 text-[10px] text-eve-text hover:border-eve-accent"
                    >
                      <Pencil className="h-3 w-3 text-eve-accent" />
                      Edit
                    </button>
                    <button
                      type="button"
                      title="Delete saved route"
                      onClick={() => setConfirmDelete({ kind: 'route', id: sr.id })}
                      className="text-eve-muted hover:text-eve-danger"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Full Route Table (Waypoints + In-Between Systems) */}
      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider">
              {route
                ? `Route: ${route.totalJumps} Jumps (${waypoints.length || route.majorWaypoints.length} waypoints)`
                : 'Route Waypoints & Jumps'}
            </span>
            {secBreakdown && route && route.jumps.length > 1 && (
              <div className="flex items-center gap-1 text-[10px] font-semibold">
                <span className="num-mono border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                  HS: {secBreakdown.highSec}
                </span>
                <span className="num-mono border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  LS: {secBreakdown.lowSec}
                </span>
                <span className="num-mono border border-red-500/40 bg-red-500/15 px-1.5 py-0.5 text-red-300">
                  NS: {secBreakdown.nullSec}
                </span>
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {route && route.jumps.length > 0 && (
              <div className="relative">
                <input
                  type="text"
                  value={addWpQuery}
                  onChange={async (e) => {
                    const q = e.target.value;
                    setAddWpQuery(q);
                    setAddWpHits(q.length >= 2 ? await window.eveLens.sde.searchSystems(q, 6) : []);
                  }}
                  placeholder="+ Add waypoint..."
                  className="w-36 border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-text focus:border-eve-accent focus:outline-none"
                />
                {addWpHits.length > 0 && (
                  <div className="photon-panel absolute left-0 top-full z-30 mt-0.5 max-h-40 w-48 overflow-y-auto shadow-xl">
                    {addWpHits.map((s) => (
                      <button
                        key={s.solarSystemId}
                        type="button"
                        onClick={() => {
                          const nextWpIdx = waypoints.length;
                          setWaypoints((prev) => [
                            ...prev,
                            {
                              solarSystemId: s.solarSystemId,
                              solarSystemName: s.solarSystemName,
                              security: s.security
                            }
                          ]);
                          if (route) {
                            setRoute({
                              ...route,
                              jumps: [
                                ...route.jumps,
                                {
                                  solarSystemId: s.solarSystemId,
                                  solarSystemName: s.solarSystemName,
                                  regionId: s.regionId,
                                  regionName: `Region ${s.regionId}`,
                                  security: s.security,
                                  shipKills: 0,
                                  podKills: 0,
                                  npcKills: 0,
                                  gankWarning: null,
                                  isWaypoint: true,
                                  waypointIndex: nextWpIdx
                                }
                              ]
                            });
                          }
                          setAddWpQuery('');
                          setAddWpHits([]);
                          setWaypointsDirty(true);
                        }}
                        className="flex w-full items-center justify-between px-2 py-1 text-left text-[11px] hover:bg-eve-accent-muted"
                      >
                        <span className="text-eve-text">{s.solarSystemName}</span>
                        <span className={`num-mono ${getSecurityColorClass(s.security)}`}>
                          {s.security.toFixed(1)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {waypointsDirty && (
              <button
                type="button"
                disabled={loading || waypoints.length < 2}
                onClick={() => void handleOptimize()}
                className="inline-flex items-center gap-1 border border-eve-warning bg-eve-warning/15 px-2.5 py-0.5 text-[11px] font-semibold text-eve-warning hover:bg-eve-warning/25 disabled:opacity-40"
              >
                <RefreshCw className="h-3 w-3" />
                {loading ? 'Recalculating...' : 'Re-calculate'}
              </button>
            )}
            {route && route.jumps.length > 0 && (
              <>
                {etaResult && (
                  <span className="inline-flex items-center gap-2 border border-eve-border bg-eve-bg px-2 py-0.5 text-[11px] text-eve-muted">
                    <span>
                      ETA:{' '}
                      <strong className="num-mono text-eve-accent">
                        {(() => {
                          const h = Math.floor(etaResult.totalSeconds / 3600);
                          const m = Math.floor((etaResult.totalSeconds % 3600) / 60);
                          const s = etaResult.totalSeconds % 60;
                          if (h > 0) return `${h}h ${m}m ${s}s`;
                          return m > 0 ? `${m}m ${s}s` : `${s}s`;
                        })()}
                      </strong>
                    </span>
                    <span className="text-eve-border">|</span>
                    <span className="num-mono">
                      Align: {etaAlignSec}s · Warp: {etaWarpSpeed} AU/s
                    </span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setGpsFollow((v) => !v)}
                  title={gpsFollow ? 'GPS On: removes visited systems as you travel' : 'GPS Off: keeps full planned route'}
                  className={`inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-semibold ${
                    gpsFollow
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                  }`}
                >
                  GPS: {gpsFollow ? 'On' : 'Off'}
                </button>
                <button
                  type="button"
                  onClick={() => setEtaModalOpen(true)}
                  title="Edit ETA warp/align settings"
                  className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2 py-0.5 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                >
                  <Clock className="h-3 w-3" />
                  ETA Settings
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete({ kind: 'clear' })}
                  className="inline-flex items-center gap-1 border border-eve-danger/50 bg-eve-danger/10 px-2 py-0.5 text-[11px] text-eve-danger hover:bg-eve-danger/20"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear Route
                </button>
              </>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-eve-muted hover:text-eve-text">
              <input
                type="checkbox"
                checked={showTruesec}
                onChange={(e) => setShowTruesec(e.target.checked)}
                className="accent-[var(--eve-accent)]"
              />
              Show Truesec
            </label>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {displayedList.length === 0 ? (
            <div className="flex h-full items-center justify-center p-8 text-xs text-eve-muted">
              Select Origin &amp; Destination, or paste a route / list of systems above.
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
                <tr className="border-b border-eve-border">
                  <th className="w-24 px-2 py-1.5">Step</th>
                  <th className="px-2 py-1.5">System</th>
                  <th className="w-12 px-2 py-1.5">Sec</th>
                  <th className="w-28 max-w-[120px] px-2 py-1.5">Region</th>
                  <th className="w-16 px-2 py-1.5 text-right">Ships</th>
                  <th className="w-14 px-2 py-1.5 text-right">Pods</th>
                  <th className="w-20 px-2 py-1.5 text-right">NPC</th>
                  <th className="px-2 py-1.5">Intel / Warning</th>
                  {etaResult && (
                    <>
                      <th className="w-24 whitespace-nowrap px-2 py-1.5 text-right">ETA (Leg)</th>
                      <th className="w-24 whitespace-nowrap px-2 py-1.5 text-right">ETA (Total)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-eve-border/50">
                {displayedList.map((node, idx) => {
                  const mentionedInChatlog = chatlogMentionedSystemIds.has(node.solarSystemId);
                  const threatClass =
                    node.gankWarning === 'Gankers / Gate Camp' || node.gankWarning === 'High threat system'
                      ? 'border-eve-danger/50 bg-eve-danger/10 text-eve-danger'
                      : node.gankWarning === 'Moderate threat system' || node.gankWarning === 'Medium threat system'
                        ? 'border-eve-warning/50 bg-eve-warning/10 text-eve-warning'
                        : 'border-amber-400/40 bg-amber-400/10 text-amber-300';
                  return (
                    <tr
                      key={`${node.solarSystemId}-${idx}`}
                      draggable={Boolean(node.isWaypoint)}
                      onDragStart={() => {
                        if (node.isWaypoint) setDragWpIdx(idx);
                      }}
                      onDragOver={(e) => {
                        if (dragWpIdx !== null) e.preventDefault();
                      }}
                      onDrop={() => {
                        if (dragWpIdx === null || dragWpIdx === idx || !route) return;
                        const nextJumps = [...route.jumps];
                        const [moved] = nextJumps.splice(dragWpIdx, 1);
                        nextJumps.splice(idx, 0, moved);
                        let wpCounter = 0;
                        const updatedJumps = nextJumps.map((j) =>
                          j.isWaypoint ? { ...j, waypointIndex: wpCounter++ } : j
                        );
                        setRoute({ ...route, jumps: updatedJumps });
                        setWaypoints(
                          updatedJumps
                            .filter((j) => j.isWaypoint)
                            .map((j) => ({
                              solarSystemId: j.solarSystemId,
                              solarSystemName: j.solarSystemName,
                              security: j.security
                            }))
                        );
                        setDragWpIdx(null);
                        setWaypointsDirty(true);
                      }}
                      onDragEnd={() => setDragWpIdx(null)}
                      className={
                        node.isWaypoint
                          ? `bg-eve-accent-muted/20 hover:bg-eve-accent-muted/35 ${
                              dragWpIdx === idx ? 'opacity-50' : ''
                            }`
                          : 'hover:bg-eve-elevated/60'
                      }
                    >
                      <td className="num-mono px-2 py-1.5">
                        {node.isWaypoint ? (
                          <div className="inline-flex items-center gap-1">
                            <GripVertical
                              className="h-3.5 w-3.5 cursor-grab text-eve-muted active:cursor-grabbing"
                              aria-label="Drag waypoint to reorder"
                            />
                            <span className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-bold text-eve-accent">
                              {node.waypointIndex === 0 ? 'START' : `WP ${node.waypointIndex ?? idx}`}
                            </span>
                            {waypoints.length > 2 && (
                              <button
                                type="button"
                                title="Remove waypoint"
                                onClick={() => {
                                  if (!route) return;
                                  const nextJumps = route.jumps.filter((_, jIdx) => jIdx !== idx);
                                  let wpCounter = 0;
                                  const updatedJumps = nextJumps.map((j) =>
                                    j.isWaypoint ? { ...j, waypointIndex: wpCounter++ } : j
                                  );
                                  setRoute({ ...route, jumps: updatedJumps });
                                  setWaypoints(
                                    updatedJumps
                                      .filter((j) => j.isWaypoint)
                                      .map((j) => ({
                                        solarSystemId: j.solarSystemId,
                                        solarSystemName: j.solarSystemName,
                                        security: j.security
                                      }))
                                  );
                                  setWaypointsDirty(true);
                                }}
                                className="text-eve-muted hover:text-eve-danger"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-eve-muted">• {idx}</span>
                        )}
                      </td>
                      <td className={`px-2 py-1.5 ${node.isWaypoint ? 'font-bold text-eve-text' : 'text-eve-text'}`}>
                        <button
                          type="button"
                          onClick={() => navigateToMapSystem(node.solarSystemId, node.regionId)}
                          title={`Open ${node.solarSystemName} in Tactical Map`}
                          className="text-left hover:text-eve-accent hover:underline"
                        >
                          {node.solarSystemName}
                        </button>
                      </td>
                      <td className={`num-mono px-2 py-1.5 font-semibold ${getSecurityColorClass(node.security)}`}>
                        {showTruesec ? node.security.toFixed(2) : Math.max(-1, node.security).toFixed(1)}
                      </td>
                      <td className="w-28 max-w-[120px] truncate px-2 py-1.5 text-eve-muted" title={node.regionName}>
                        {node.regionName}
                      </td>
                      <td className={`num-mono px-2 py-1.5 text-right ${node.shipKills > 0 ? 'font-semibold text-eve-danger' : 'text-eve-muted'}`}>
                        {node.shipKills}
                      </td>
                      <td className={`num-mono px-2 py-1.5 text-right ${node.podKills > 0 ? 'text-eve-warning' : 'text-eve-muted'}`}>
                        {node.podKills}
                      </td>
                      <td className="num-mono px-2 py-1.5 text-right text-eve-muted">
                        {node.npcKills.toLocaleString()}
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {node.viaJumpGate && (
                            <span className="border border-sky-500/50 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                              ANSIBLEX JUMP GATE
                            </span>
                          )}
                          {node.gankWarning && (
                            <span className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-semibold ${threatClass}`}>
                              <AlertTriangle className="h-3 w-3" />
                              {node.gankWarning}
                            </span>
                          )}
                          {mentionedInChatlog && (
                            <span className="inline-flex items-center gap-1 border border-eve-danger/60 bg-eve-danger/15 px-1.5 py-0.5 text-[10px] font-semibold text-eve-danger">
                              <AlertTriangle className="h-3 w-3" />
                              Mentioned in Live Chatlog!
                            </span>
                          )}
                          {(node.gankWarning || mentionedInChatlog) && (
                            <button
                              type="button"
                              onClick={() => void window.eveLens.app.openExternal(`https://zkillboard.com/system/${node.solarSystemId}/`)}
                              title={`Open ${node.solarSystemName} on zKillboard`}
                              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-accent hover:border-eve-accent/60 hover:bg-eve-elevated"
                            >
                              zKill
                            </button>
                          )}
                          {node.viaWormhole && (
                            <span className="text-[11px] text-eve-accent">WH: {node.wormholeSource}</span>
                          )}
                          {!node.viaJumpGate && !node.gankWarning && !mentionedInChatlog && !node.viaWormhole && (
                            <span className="text-eve-muted">-</span>
                          )}
                        </div>
                      </td>
                      {etaResult && (
                        <>
                          <td className="num-mono whitespace-nowrap px-2 py-1.5 text-right text-eve-muted">
                            {idx === 0 || !etaResult.legs[idx - 1]
                              ? '-'
                              : (() => {
                                  const s = etaResult.legs[idx - 1].legSeconds;
                                  const m = Math.floor(s / 60);
                                  const rem = s % 60;
                                  return m > 0 ? `+${m}m ${rem}s` : `+${rem}s`;
                                })()}
                          </td>
                          <td className="num-mono whitespace-nowrap px-2 py-1.5 text-right font-semibold text-eve-accent">
                            {idx === 0 || !etaResult.legs[idx - 1]
                              ? '-'
                              : (() => {
                                  let cumSec = 0;
                                  for (let k = 0; k < idx; k++) {
                                    cumSec += etaResult.legs[k]?.legSeconds ?? 0;
                                  }
                                  const h = Math.floor(cumSec / 3600);
                                  const m = Math.floor((cumSec % 3600) / 60);
                                  const rem = cumSec % 60;
                                  if (h > 0) return `${h}h ${m}m ${rem}s`;
                                  return m > 0 ? `${m}m ${rem}s` : `${rem}s`;
                                })()}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {/* Save / Edit Route Popup Modal */}
      {savePopupOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-text">
                {editingSavedRoute ? 'Edit Saved Route' : 'Save Route'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSavePopupOpen(false);
                  setEditingSavedRoute(null);
                }}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Route Name</span>
                <input
                  type="text"
                  autoFocus
                  value={routeName}
                  onChange={(e) => setRouteName(e.target.value)}
                  placeholder="e.g. Amarr -> Iderion Loop"
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Description</span>
                <textarea
                  rows={3}
                  value={routeDesc}
                  onChange={(e) => setRouteDesc(e.target.value)}
                  placeholder="Notes, ship type, or gank warnings..."
                  className="w-full resize-none border border-eve-border bg-eve-bg p-2 text-xs text-eve-text"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => {
                  setSavePopupOpen(false);
                  setEditingSavedRoute(null);
                }}
                className="border border-eve-border bg-eve-panel px-3 py-1 text-xs text-eve-muted"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (editingSavedRoute) {
                    await handleEditSavedRoute();
                  } else {
                    await handleSaveRoute();
                  }
                  setSavePopupOpen(false);
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                {editingSavedRoute ? 'Save Changes' : 'Save Route'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ETA Calculator Modal */}
      {etaModalOpen && route && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-eve-accent">
                <Clock className="h-3.5 w-3.5" />
                Route ETA Calculator
              </span>
              <button
                type="button"
                onClick={() => setEtaModalOpen(false)}
                className="text-eve-muted hover:text-eve-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Align Speed (sec)</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  value={etaAlignSec}
                  onChange={(e) => setEtaAlignSec(e.target.value)}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] uppercase text-eve-muted">Warp Speed (AU/s)</span>
                <input
                  type="number"
                  step="0.1"
                  min="0.5"
                  value={etaWarpSpeed}
                  onChange={(e) => setEtaWarpSpeed(e.target.value)}
                  className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
                />
              </label>
            </div>

            <div className="flex items-center gap-3 text-xs text-eve-text">
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  name="etaMode"
                  checked={!etaAutopilot}
                  onChange={() => setEtaAutopilot(false)}
                />
                Manual Warping
              </label>
              <label className="flex cursor-pointer items-center gap-1.5">
                <input
                  type="radio"
                  name="etaMode"
                  checked={etaAutopilot}
                  onChange={() => setEtaAutopilot(true)}
                />
                Autopilot (+15km slowboat/gate)
              </label>
            </div>

            {etaResult && (
              <div className="space-y-1 border border-eve-accent/40 bg-eve-accent-muted/30 p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-eve-muted">Estimated Travel Time:</span>
                  <span className="num-mono text-base font-bold text-eve-accent">
                    {(() => {
                      const hrs = Math.floor(etaResult.totalSeconds / 3600);
                      const mins = Math.floor((etaResult.totalSeconds % 3600) / 60);
                      const secs = etaResult.totalSeconds % 60;
                      return hrs > 0 ? `${hrs}h ${mins}m ${secs}s` : `${mins}m ${secs}s`;
                    })()}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-eve-muted">
                  <span>{etaResult.jumpsCount} jumps • {etaResult.totalAu} AU</span>
                  <span>{etaResult.usingGateDb ? 'Gate DB Active' : 'Estimated AU'}</span>
                </div>
              </div>
            )}

            <div className="border border-eve-warning/40 bg-eve-warning/10 px-2.5 py-1.5 text-[11px] text-eve-warning">
              Disclaimer: A lot of factors can influence actual ETA (server ticks, TiDi, gatecamps, bumping, warp-in angles, and manual click delay). This is an estimate only and is not 100% accurate.
            </div>

            <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
              <button
                type="button"
                onClick={() => setEtaModalOpen(false)}
                className="border border-eve-border bg-eve-panel px-3 py-1 text-xs text-eve-muted"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  const res = await window.eveLens.nav.calculateRouteEta({
                    systemIds: route.jumps.map((j) => j.solarSystemId),
                    alignTimeSec: Number(etaAlignSec) || 4.5,
                    warpSpeedAuPerSec: Number(etaWarpSpeed) || 3.0,
                    autopilot: etaAutopilot
                  });
                  setEtaResult(res);
                  setEtaModalOpen(false);
                }}
                className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
              >
                Calculate &amp; Show ETA
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmDelete !== null}
        title={
          confirmDelete?.kind === 'clear'
            ? 'Clear Route'
            : confirmDelete?.kind === 'avoid'
              ? 'Clear Avoid List'
              : confirmDelete?.kind === 'gate'
                ? 'Delete Jump Gate'
                : 'Delete Saved Route'
        }
        message={
          confirmDelete?.kind === 'clear'
            ? 'Are you sure you want to clear the current calculated route?'
            : confirmDelete?.kind === 'avoid'
              ? `Remove all ${avoidSystems.length} system(s) from the avoid list?`
              : undefined
        }
        onCancel={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          if (confirmDelete.kind === 'clear') {
            setRoute(null);
            setWaypoints([]);
            setWaypointsDirty(false);
            setStatusMsg(null);
          } else if (confirmDelete.kind === 'avoid') {
            setAvoidSystems([]);
          } else if (confirmDelete.kind === 'gate') {
            setJumpGates(await window.eveLens.nav.deleteJumpGate(confirmDelete.id));
          } else {
            await handleDeleteSelected(confirmDelete.id);
          }
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}

function SystemPicker({
  label,
  query,
  selected,
  hits,
  onQueryChange,
  onSelect
}: {
  label: string;
  query: string;
  selected: SolarSystemRow | null;
  hits: SolarSystemRow[];
  onQueryChange: (q: string) => void;
  onSelect: (s: SolarSystemRow) => void;
}) {
  return (
    <div className="relative space-y-1">
      <div className="flex items-center justify-between text-[10px] uppercase tracking-wider text-eve-muted">
        <span>{label}</span>
        {selected && (
          <span className={`num-mono ${getSecurityColorClass(selected.security)}`}>
            {selected.security.toFixed(1)}
          </span>
        )}
      </div>
      <input
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
      />
      {hits.length > 0 && (
        <div className="photon-panel absolute left-0 right-0 top-full z-30 max-h-40 overflow-y-auto shadow-xl">
          {hits.map((s) => (
            <button
              key={s.solarSystemId}
              type="button"
              onClick={() => onSelect(s)}
              className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs hover:bg-eve-accent-muted"
            >
              <span className="text-eve-text">{s.solarSystemName}</span>
              <span className={`num-mono ${getSecurityColorClass(s.security)}`}>
                {s.security.toFixed(1)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
