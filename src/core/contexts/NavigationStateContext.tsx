import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { RouteResultDto, RouteSecurityMode } from '@shared/types/modules-data';
import { useModules } from './ModuleContext';

export interface RouteWaypointItem {
  solarSystemId: number;
  solarSystemName: string;
  security?: number;
}

export interface CynoRangeOverlay {
  centerSystemId: number;
  maxRangeLy: number;
  shipName: string;
  regionIds?: number[];
}

interface PendingMapTarget {
  systemId: number;
  regionId?: number;
  forceCluster?: boolean;
  nonce: number;
}

interface NavigationStateContextValue {
  activeRoute: RouteResultDto | null;
  setActiveRoute: (route: RouteResultDto | null) => void;
  waypoints: RouteWaypointItem[];
  setWaypoints: React.Dispatch<React.SetStateAction<RouteWaypointItem[]>>;
  originQuery: string;
  setOriginQuery: (q: string) => void;
  destQuery: string;
  setDestQuery: (q: string) => void;
  originSystem: SolarSystemRow | null;
  setOriginSystem: (s: SolarSystemRow | null) => void;
  destSystem: SolarSystemRow | null;
  setDestSystem: (s: SolarSystemRow | null) => void;
  securityMode: RouteSecurityMode;
  setSecurityMode: (m: RouteSecurityMode) => void;
  useJumpGates: boolean;
  setUseJumpGates: (v: boolean) => void;
  useTheraTurnur: boolean;
  setUseTheraTurnur: (v: boolean) => void;
  pushEveryJump: boolean;
  setPushEveryJump: (v: boolean) => void;
  avoidSystems: SolarSystemRow[];
  setAvoidSystems: React.Dispatch<React.SetStateAction<SolarSystemRow[]>>;
  respectAvoidList: boolean;
  setRespectAvoidList: (v: boolean) => void;
  pendingMapTarget: PendingMapTarget | null;
  clearPendingMapTarget: () => void;
  navigateToMapSystem: (systemId: number, regionId?: number, forceCluster?: boolean) => void;
  cynoRangeOverlay: CynoRangeOverlay | null;
  setCynoRangeOverlay: (overlay: CynoRangeOverlay | null) => void;
}

const NavigationStateContext = createContext<NavigationStateContextValue | null>(null);

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown): void {
  try {
    if (value === null || value === undefined) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function NavigationStateProvider({ children }: { children: ReactNode }) {
  const { setActiveModuleId } = useModules();

  const [activeRoute, setActiveRouteState] = useState<RouteResultDto | null>(() =>
    readStorage<RouteResultDto | null>('eveLens:activeRoute', null)
  );
  const [waypoints, setWaypoints] = useState<RouteWaypointItem[]>(() =>
    readStorage<RouteWaypointItem[]>('eveLens:routeWaypoints', [])
  );
  const [originQuery, setOriginQuery] = useState<string>(() =>
    readStorage<string>('eveLens:routeOriginQuery', 'Jita')
  );
  const [destQuery, setDestQuery] = useState<string>(() =>
    readStorage<string>('eveLens:routeDestQuery', 'Amarr')
  );
  const [originSystem, setOriginSystem] = useState<SolarSystemRow | null>(() =>
    readStorage<SolarSystemRow | null>('eveLens:routeOriginSystem', null)
  );
  const [destSystem, setDestSystem] = useState<SolarSystemRow | null>(() =>
    readStorage<SolarSystemRow | null>('eveLens:routeDestSystem', null)
  );
  const [securityMode, setSecurityMode] = useState<RouteSecurityMode>(() =>
    readStorage<RouteSecurityMode>('eveLens:routeSecurityMode', 'shortest')
  );
  const [useJumpGates, setUseJumpGates] = useState<boolean>(() =>
    readStorage<boolean>('eveLens:routeUseJumpGates', false)
  );
  const [useTheraTurnur, setUseTheraTurnur] = useState<boolean>(() =>
    readStorage<boolean>('eveLens:routeUseTheraTurnur', false)
  );
  const [pushEveryJump, setPushEveryJump] = useState<boolean>(() =>
    readStorage<boolean>('eveLens:routePushEveryJump', false)
  );
  const [avoidSystems, setAvoidSystems] = useState<SolarSystemRow[]>(() =>
    readStorage<SolarSystemRow[]>('eveLens:avoidSystems', [])
  );
  const [respectAvoidList, setRespectAvoidList] = useState<boolean>(() =>
    readStorage<boolean>('eveLens:respectAvoidList', true)
  );
  const [pendingMapTarget, setPendingMapTarget] = useState<PendingMapTarget | null>(null);
  const [cynoRangeOverlay, setCynoRangeOverlay] = useState<CynoRangeOverlay | null>(null);

  const setActiveRoute = useCallback((route: RouteResultDto | null) => {
    setActiveRouteState(route);
    writeStorage('eveLens:activeRoute', route);
  }, []);

  useEffect(() => writeStorage('eveLens:routeWaypoints', waypoints), [waypoints]);
  useEffect(() => writeStorage('eveLens:routeOriginQuery', originQuery), [originQuery]);
  useEffect(() => writeStorage('eveLens:routeDestQuery', destQuery), [destQuery]);
  useEffect(() => writeStorage('eveLens:routeOriginSystem', originSystem), [originSystem]);
  useEffect(() => writeStorage('eveLens:routeDestSystem', destSystem), [destSystem]);
  useEffect(() => writeStorage('eveLens:routeSecurityMode', securityMode), [securityMode]);
  useEffect(() => writeStorage('eveLens:routeUseJumpGates', useJumpGates), [useJumpGates]);
  useEffect(() => writeStorage('eveLens:routeUseTheraTurnur', useTheraTurnur), [useTheraTurnur]);
  useEffect(() => writeStorage('eveLens:routePushEveryJump', pushEveryJump), [pushEveryJump]);
  useEffect(() => writeStorage('eveLens:avoidSystems', avoidSystems), [avoidSystems]);
  useEffect(() => writeStorage('eveLens:respectAvoidList', respectAvoidList), [respectAvoidList]);

  const navigateToMapSystem = useCallback(
    (systemId: number, regionId?: number, forceCluster?: boolean) => {
      setPendingMapTarget({ systemId, regionId, forceCluster, nonce: Date.now() });
      setActiveModuleId('tactical-map');
    },
    [setActiveModuleId]
  );

  const clearPendingMapTarget = useCallback(() => {
    setPendingMapTarget(null);
  }, []);

  return (
    <NavigationStateContext.Provider
      value={{
        activeRoute,
        setActiveRoute,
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
        pendingMapTarget,
        clearPendingMapTarget,
        navigateToMapSystem,
        cynoRangeOverlay,
        setCynoRangeOverlay
      }}
    >
      {children}
    </NavigationStateContext.Provider>
  );
}

export function useNavigationState(): NavigationStateContextValue {
  const ctx = useContext(NavigationStateContext);
  if (!ctx) throw new Error('useNavigationState must be used inside NavigationStateProvider');
  return ctx;
}
