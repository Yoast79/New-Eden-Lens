import { useEffect, useMemo, useState } from 'react';
import { Crosshair, Fuel, LocateFixed, Map as MapIcon, RefreshCw } from 'lucide-react';
import type { SolarSystemRow } from '@shared/types/esi';
import type { ModuleProps } from '@shared/types/module';
import { useNavigationState } from '@/core/contexts/NavigationStateContext';
import { getSecurityColorClass } from '@/core/utils/format';

interface JumpShipSpec {
  name: string;
  category: string;
  baseRangeLy: number;
  baseFuelPerLy: number;
  fuelType: 'Helium Isotopes' | 'Oxygen Isotopes' | 'Hydrogen Isotopes' | 'Nitrogen Isotopes';
  isJumpFreighter?: boolean;
}

const JUMP_SHIPS: JumpShipSpec[] = [
  // Black Ops
  { name: 'Redeemer', category: 'Black Ops', baseRangeLy: 4.0, baseFuelPerLy: 300, fuelType: 'Helium Isotopes' },
  { name: 'Sin', category: 'Black Ops', baseRangeLy: 4.0, baseFuelPerLy: 300, fuelType: 'Oxygen Isotopes' },
  { name: 'Panther', category: 'Black Ops', baseRangeLy: 4.0, baseFuelPerLy: 300, fuelType: 'Hydrogen Isotopes' },
  { name: 'Widow', category: 'Black Ops', baseRangeLy: 4.0, baseFuelPerLy: 300, fuelType: 'Nitrogen Isotopes' },
  { name: 'Marshal', category: 'Black Ops', baseRangeLy: 4.0, baseFuelPerLy: 300, fuelType: 'Helium Isotopes' },
  // Jump Freighters
  { name: 'Ark', category: 'Jump Freighter', baseRangeLy: 5.0, baseFuelPerLy: 5000, fuelType: 'Helium Isotopes', isJumpFreighter: true },
  { name: 'Anshar', category: 'Jump Freighter', baseRangeLy: 5.0, baseFuelPerLy: 5000, fuelType: 'Oxygen Isotopes', isJumpFreighter: true },
  { name: 'Nomad', category: 'Jump Freighter', baseRangeLy: 5.0, baseFuelPerLy: 5000, fuelType: 'Hydrogen Isotopes', isJumpFreighter: true },
  { name: 'Rhea', category: 'Jump Freighter', baseRangeLy: 5.0, baseFuelPerLy: 5000, fuelType: 'Nitrogen Isotopes', isJumpFreighter: true },
  // Carriers
  { name: 'Archon', category: 'Carrier', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Helium Isotopes' },
  { name: 'Thanatos', category: 'Carrier', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Oxygen Isotopes' },
  { name: 'Nidhoggur', category: 'Carrier', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Hydrogen Isotopes' },
  { name: 'Chimera', category: 'Carrier', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Nitrogen Isotopes' },
  // Force Auxiliaries
  { name: 'Apostle', category: 'Force Auxiliary', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Helium Isotopes' },
  { name: 'Ninazu', category: 'Force Auxiliary', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Oxygen Isotopes' },
  { name: 'Lif', category: 'Force Auxiliary', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Hydrogen Isotopes' },
  { name: 'Minokawa', category: 'Force Auxiliary', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Nitrogen Isotopes' },
  // Dreadnoughts
  { name: 'Revelation', category: 'Dreadnought', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Helium Isotopes' },
  { name: 'Moros', category: 'Dreadnought', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Oxygen Isotopes' },
  { name: 'Naglfar', category: 'Dreadnought', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Hydrogen Isotopes' },
  { name: 'Phoenix', category: 'Dreadnought', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Nitrogen Isotopes' },
  { name: 'Zirnitra', category: 'Dreadnought', baseRangeLy: 3.5, baseFuelPerLy: 1000, fuelType: 'Helium Isotopes' },
  // Supercarriers
  { name: 'Aeon', category: 'Supercarrier', baseRangeLy: 3.0, baseFuelPerLy: 1500, fuelType: 'Helium Isotopes' },
  { name: 'Nyx', category: 'Supercarrier', baseRangeLy: 3.0, baseFuelPerLy: 1500, fuelType: 'Oxygen Isotopes' },
  { name: 'Hel', category: 'Supercarrier', baseRangeLy: 3.0, baseFuelPerLy: 1500, fuelType: 'Hydrogen Isotopes' },
  { name: 'Wyvern', category: 'Supercarrier', baseRangeLy: 3.0, baseFuelPerLy: 1500, fuelType: 'Nitrogen Isotopes' },
  // Titans
  { name: 'Avatar', category: 'Titan', baseRangeLy: 3.0, baseFuelPerLy: 2500, fuelType: 'Helium Isotopes' },
  { name: 'Erebus', category: 'Titan', baseRangeLy: 3.0, baseFuelPerLy: 2500, fuelType: 'Oxygen Isotopes' },
  { name: 'Ragnarok', category: 'Titan', baseRangeLy: 3.0, baseFuelPerLy: 2500, fuelType: 'Hydrogen Isotopes' },
  { name: 'Leviathan', category: 'Titan', baseRangeLy: 3.0, baseFuelPerLy: 2500, fuelType: 'Nitrogen Isotopes' },
  // Industrial Capital
  { name: 'Rorqual', category: 'Industrial Capital', baseRangeLy: 5.0, baseFuelPerLy: 1000, fuelType: 'Nitrogen Isotopes' }
];

export function CynoJumpPlannerTab({ activeCharacterId }: ModuleProps) {
  const { navigateToMapSystem, setCynoRangeOverlay, cynoRangeOverlay } = useNavigationState();

  const [shipName, setShipName] = useState<string>('Redeemer');
  const [jdcLevel, setJdcLevel] = useState<number>(5);
  const [jfcLevel, setJfcLevel] = useState<number>(4);
  const [jfLevel, setJfLevel] = useState<number>(4);
  const [originQuery, setOriginQuery] = useState<string>(
    () => localStorage.getItem('eveLens:cynoOriginName') || '1DQ1-A'
  );
  const [originSystem, setOriginSystem] = useState<SolarSystemRow | null>(null);
  const [originHits, setOriginHits] = useState<SolarSystemRow[]>([]);
  const [inRangeSystems, setInRangeSystems] = useState<
    Array<{
      solarSystemId: number;
      solarSystemName: string;
      regionId: number;
      regionName: string;
      security: number;
      distanceLy: number;
    }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const ship = useMemo(
    () => JUMP_SHIPS.find((s) => s.name === shipName) ?? JUMP_SHIPS[0],
    [shipName]
  );

  const maxRangeLy = useMemo(
    () => Number((ship.baseRangeLy * (1 + 0.2 * jdcLevel)).toFixed(2)),
    [ship, jdcLevel]
  );

  const fuelPerLy = useMemo(() => {
    const jfcMult = 1 - 0.1 * jfcLevel;
    const jfMult = ship.isJumpFreighter ? 1 - 0.1 * jfLevel : 1;
    return Math.round(ship.baseFuelPerLy * jfcMult * jfMult);
  }, [ship, jfcLevel, jfLevel]);

  useEffect(() => {
    const savedName = localStorage.getItem('eveLens:cynoOriginName') || '1DQ1-A';
    void window.eveLens.sde.searchSystems(savedName, 1).then((res) => {
      if (res[0]) setOriginSystem(res[0]);
    });
  }, []);

  useEffect(() => {
    if (originSystem) {
      localStorage.setItem('eveLens:cynoOriginName', originSystem.solarSystemName);
    }
  }, [originSystem]);

  useEffect(() => {
    if (!originSystem) return;
    setLoading(true);
    void window.eveLens.nav
      .findCynoSystems({ originSystemId: originSystem.solarSystemId, maxRangeLy })
      .then(setInRangeSystems)
      .finally(() => setLoading(false));
  }, [originSystem, maxRangeLy]);

  const handleSyncSkills = async () => {
    if (!activeCharacterId) {
      setStatusMsg('Select an active pilot in the top bar to sync skills.');
      return;
    }
    try {
      const res = await window.eveLens.esi.request<{
        skills?: Array<{ skill_id: number; active_skill_level: number }>;
      }>(`/characters/${activeCharacterId}/skills`, { characterId: activeCharacterId });
      const skills = res?.skills ?? [];
      const findLvl = (id: number) => skills.find((s) => s.skill_id === id)?.active_skill_level ?? 0;
      setJdcLevel(findLvl(21611));
      setJfcLevel(findLvl(21610));
      setJfLevel(findLvl(29029));
      setStatusMsg('Synced JDC, JFC, and Jump Freighters skills from active pilot.');
    } catch {
      setStatusMsg('Could not fetch skills from ESI (check token scopes).');
    }
  };

  const handleUsePilotLocation = async () => {
    if (!activeCharacterId) {
      setStatusMsg('Select an active pilot in the top bar.');
      return;
    }
    try {
      const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
        `/characters/${activeCharacterId}/location`,
        { characterId: activeCharacterId }
      );
      if (loc?.solar_system_id) {
        const hits = await window.eveLens.nav.getMapData(null);
        const sys = hits.systems.find((s) => s.solarSystemId === loc.solar_system_id);
        if (sys) {
          setOriginSystem({
            solarSystemId: sys.solarSystemId,
            solarSystemName: sys.solarSystemName,
            constellationId: sys.constellationId ?? 0,
            regionId: sys.regionId,
            security: sys.security,
            x: sys.x,
            y: sys.y,
            z: sys.z,
            sunTypeId: null,
            wormholeClass: null,
            wormholeEffect: null
          });
          setOriginQuery(sys.solarSystemName);
          setStatusMsg(`Set origin to ${sys.solarSystemName}.`);
        }
      }
    } catch {
      setStatusMsg('Could not fetch pilot location.');
    }
  };

  return (
    <div className="flex h-full flex-col gap-3 overflow-hidden p-4">
      <div className="photon-panel space-y-3 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border pb-2">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider">
            <Crosshair className="h-4 w-4 text-eve-accent" />
            Cyno Jump Planner
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSyncSkills()}
              className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
            >
              <RefreshCw className="h-3 w-3 text-eve-accent" />
              Sync Pilot Skills
            </button>
            <button
              type="button"
              onClick={() => void handleUsePilotLocation()}
              className="inline-flex items-center gap-1 border border-eve-border-strong bg-eve-elevated px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
            >
              <LocateFixed className="h-3 w-3 text-emerald-400" />
              Use Pilot Location
            </button>
            {originSystem && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const regionIds = Array.from(
                      new Set([
                        ...(originSystem.regionId ? [originSystem.regionId] : []),
                        ...inRangeSystems.map((s) => s.regionId).filter(Boolean)
                      ])
                    );
                    localStorage.setItem('eveLens:mapStyle', '3d');
                    setCynoRangeOverlay({
                      centerSystemId: originSystem.solarSystemId,
                      maxRangeLy,
                      shipName: ship.name,
                      regionIds
                    });
                    navigateToMapSystem(originSystem.solarSystemId, undefined, true);
                  }}
                  className="inline-flex items-center gap-1 border border-amber-500/60 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
                >
                  <MapIcon className="h-3 w-3" />
                  Show on 3D Map
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const regionIds = Array.from(
                      new Set([
                        ...(originSystem.regionId ? [originSystem.regionId] : []),
                        ...inRangeSystems.map((s) => s.regionId).filter(Boolean)
                      ])
                    );
                    localStorage.setItem('eveLens:mapStyle', 'cluster');
                    setCynoRangeOverlay({
                      centerSystemId: originSystem.solarSystemId,
                      maxRangeLy,
                      shipName: ship.name,
                      regionIds
                    });
                    navigateToMapSystem(originSystem.solarSystemId, undefined, true);
                  }}
                  className="inline-flex items-center gap-1 border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-[11px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                >
                  <MapIcon className="h-3 w-3" />
                  Show on 2.5D Map
                </button>
              </>
            )}
            {cynoRangeOverlay && (
              <button
                type="button"
                onClick={() => setCynoRangeOverlay(null)}
                className="border border-eve-danger/50 bg-eve-danger/10 px-2 py-1 text-[11px] text-eve-danger"
              >
                Clear Map Circle
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {/* Origin System */}
          <div className="relative space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-eve-muted">Starting System</span>
            <input
              type="text"
              value={originQuery}
              onChange={async (e) => {
                const q = e.target.value;
                setOriginQuery(q);
                setOriginHits(q.length >= 2 ? await window.eveLens.sde.searchSystems(q, 8) : []);
              }}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text focus:border-eve-accent focus:outline-none"
            />
            {originHits.length > 0 && (
              <div className="photon-panel absolute left-0 right-0 top-full z-30 max-h-40 overflow-y-auto shadow-xl">
                {originHits.map((s) => (
                  <button
                    key={s.solarSystemId}
                    type="button"
                    onClick={() => {
                      setOriginSystem(s);
                      setOriginQuery(s.solarSystemName);
                      setOriginHits([]);
                    }}
                    className="flex w-full items-center justify-between px-2.5 py-1 text-left text-xs hover:bg-eve-accent-muted"
                  >
                    <span>{s.solarSystemName}</span>
                    <span className={`num-mono ${getSecurityColorClass(s.security)}`}>
                      {s.security.toFixed(1)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Ship Selector */}
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-eve-muted">Jump Ship</span>
            <select
              value={shipName}
              onChange={(e) => setShipName(e.target.value)}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
            >
              {JUMP_SHIPS.map((s) => (
                <option key={s.name} value={s.name}>
                  {s.name} ({s.category})
                </option>
              ))}
            </select>
          </label>

          {/* JDC */}
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-eve-muted">
              Jump Drive Calibration
            </span>
            <select
              value={jdcLevel}
              onChange={(e) => setJdcLevel(Number(e.target.value))}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
            >
              {[0, 1, 2, 3, 4, 5].map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl} (+{lvl * 20}% range)
                </option>
              ))}
            </select>
          </label>

          {/* JFC */}
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-eve-muted">
              Jump Fuel Conservation
            </span>
            <select
              value={jfcLevel}
              onChange={(e) => setJfcLevel(Number(e.target.value))}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text"
            >
              {[0, 1, 2, 3, 4, 5].map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl} (-{lvl * 10}% fuel)
                </option>
              ))}
            </select>
          </label>

          {/* Jump Freighters */}
          <label className="space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-eve-muted">
              Jump Freighters Skill
            </span>
            <select
              value={jfLevel}
              disabled={!ship.isJumpFreighter}
              onChange={(e) => setJfLevel(Number(e.target.value))}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text disabled:opacity-40"
            >
              {[0, 1, 2, 3, 4, 5].map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl} (-{lvl * 10}% JF fuel)
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-eve-border pt-2 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span>
              Max Range: <strong className="num-mono text-eve-accent">{maxRangeLy} LY</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Fuel className="h-3.5 w-3.5 text-amber-300" />
              Fuel: <strong className="text-eve-text">{ship.fuelType}</strong> (
              <span className="num-mono text-amber-300">{fuelPerLy.toLocaleString()} / LY</span>)
            </span>
            <span>
              Systems in Range:{' '}
              <strong className="num-mono text-emerald-300">{inRangeSystems.length}</strong>
            </span>
          </div>
          {statusMsg && <span className="text-[11px] text-eve-accent">{statusMsg}</span>}
        </div>
        <div className="text-[11px] text-eve-muted">
          Note: The jump range circle overlay is only available on the 2.5D map. Clicking a system below jumps to its region on the map.
        </div>
      </div>

      {/* Systems Within Range Table */}
      <div className="photon-panel flex min-h-0 flex-1 flex-col">
        <div className="photon-header flex items-center justify-between px-3 py-2 text-xs font-semibold uppercase tracking-wider">
          <span>Jumpable Systems Within {maxRangeLy} LY</span>
          {loading && <span className="text-[11px] text-eve-accent">Scanning...</span>}
        </div>
        <div className="flex-1 overflow-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
              <tr className="border-b border-eve-border">
                <th className="px-3 py-1.5">System</th>
                <th className="px-3 py-1.5">Sec</th>
                <th className="px-3 py-1.5">Region</th>
                <th className="px-3 py-1.5 text-right">Distance (LY)</th>
                <th className="px-3 py-1.5 text-right">Fuel Required ({ship.fuelType})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-eve-border/50">
              {inRangeSystems.map((s) => (
                <tr key={s.solarSystemId} className="hover:bg-eve-elevated/60">
                  <td className="px-3 py-1.5 font-medium text-eve-text">
                    <button
                      type="button"
                      onClick={() => {
                        if (originSystem) {
                          const regionIds = Array.from(
                            new Set([
                              ...(originSystem.regionId ? [originSystem.regionId] : []),
                              ...inRangeSystems.map((x) => x.regionId).filter(Boolean)
                            ])
                          );
                          setCynoRangeOverlay({
                            centerSystemId: originSystem.solarSystemId,
                            maxRangeLy,
                            shipName: ship.name,
                            regionIds
                          });
                        }
                        navigateToMapSystem(s.solarSystemId, undefined, true);
                      }}
                      className="text-left hover:text-eve-accent hover:underline"
                    >
                      {s.solarSystemName}
                    </button>
                  </td>
                  <td className={`num-mono px-3 py-1.5 font-semibold ${getSecurityColorClass(s.security)}`}>
                    {s.security.toFixed(1)}
                  </td>
                  <td className="px-3 py-1.5 text-eve-muted">{s.regionName}</td>
                  <td className="num-mono px-3 py-1.5 text-right text-eve-accent">
                    {s.distanceLy.toFixed(2)} LY
                  </td>
                  <td className="num-mono px-3 py-1.5 text-right text-amber-300">
                    {Math.ceil(s.distanceLy * fuelPerLy).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
