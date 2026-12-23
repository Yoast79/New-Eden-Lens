import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, RotateCcw, Trash2 } from 'lucide-react';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { PilotSelector } from '@/core/components/PilotSelector';
import { useSyncedPilot } from '@/core/hooks/useSyncedPilot';
import {
  clearWhChain,
  getWhClassLabel,
  isWormholeName,
  loadWhChain,
  saveWhChain,
  WH_CHAIN_EVENT,
  type WhChainState,
  type WhNode
} from './whChainStore';

interface EsiSystemDetail {
  name: string;
  security_status: number;
  planets?: Array<{ planet_id: number; moons?: number[]; asteroid_belts?: number[] }>;
  star_id?: number;
  stations?: number[];
}

function classColor(whClass: string): string {
  if (whClass === 'HS') return '#34d399';
  if (whClass === 'LS') return '#facc15';
  if (whClass === 'NS') return '#f87171';
  if (whClass === 'C1' || whClass === 'C2' || whClass === 'C3') return '#38bdf8';
  if (whClass === 'C4' || whClass === 'C5') return '#fb923c';
  if (whClass === 'C6' || whClass === 'C13') return '#ef4444';
  return '#a78bfa';
}

export function WormholeMapperModule({ activeCharacterId }: { activeCharacterId: number | null }) {
  const [characters, setCharacters] = useState<Array<{ characterId: number; characterName: string }>>([]);
  const [trackedCharId, setTrackedCharId] = useSyncedPilot();
  const [chain, setChain] = useState<WhChainState>(() => loadWhChain());
  const chainRef = useRef(chain);
  chainRef.current = chain;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [pan, setPan] = useState({ x: 80, y: 60 });
  const [zoom, setZoom] = useState(1);
  const draggingRef = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const lastSysRef = useRef<{ id: number; name: string; security: number } | null>(null);
  const [celestials, setCelestials] = useState<Record<number, { planets: number; moons: number; belts: number; stations: number }>>({});

  useEffect(() => {
    window.eveLens.auth
      .listCharacters()
      .then((list) => {
        setCharacters(list);
        setTrackedCharId((prev) => prev ?? activeCharacterId ?? list[0]?.characterId ?? null);
      })
      .catch(() => {});
  }, [activeCharacterId]);

  // Sync from storage events (e.g. if cleared or updated elsewhere)
  useEffect(() => {
    const onSync = () => setChain(loadWhChain());
    window.addEventListener(WH_CHAIN_EVENT, onSync);
    return () => window.removeEventListener(WH_CHAIN_EVENT, onSync);
  }, []);

  // Poll tracked character location and auto-build wormhole chain
  const pollLocation = useCallback(async () => {
    if (!trackedCharId) return;
    try {
      const loc = await window.eveLens.esi.request<{ solar_system_id: number }>(
        `/characters/${trackedCharId}/location`,
        { characterId: trackedCharId }
      );
      if (!loc?.solar_system_id) return;
      const sysId = loc.solar_system_id;
      if (lastSysRef.current?.id === sysId) return;

      const sysInfo = await window.eveLens.esi.request<EsiSystemDetail>(`/universe/systems/${sysId}/`);
      if (!sysInfo?.name) return;

      const prev = lastSysRef.current;
      lastSysRef.current = { id: sysId, name: sysInfo.name, security: sysInfo.security_status };

      // Cache celestials
      const planets = sysInfo.planets?.length ?? 0;
      const moons = sysInfo.planets?.reduce((acc, p) => acc + (p.moons?.length ?? 0), 0) ?? 0;
      const belts = sysInfo.planets?.reduce((acc, p) => acc + (p.asteroid_belts?.length ?? 0), 0) ?? 0;
      const stations = sysInfo.stations?.length ?? 0;
      setCelestials((c) => ({ ...c, [sysId]: { planets, moons, belts, stations } }));

      const currentIsWh = isWormholeName(sysInfo.name);
      const prevIsWh = prev ? isWormholeName(prev.name) : false;

      const curr = chainRef.current;
      const key = String(sysId);
      let next: WhChainState | null = null;

      // Case 1: Entered a J-space system from K-space -> start a fresh chain
      if (currentIsWh && prev && !prevIsWh) {
        const rootKey = String(prev.id);
        const rootNode: WhNode = {
          id: rootKey,
          solarSystemId: prev.id,
          solarSystemName: prev.name,
          security: prev.security,
          whClass: getWhClassLabel(prev.security, prev.name),
          statics: [],
          effect: null,
          parentId: null,
          children: [key],
          shipKills24h: 0,
          podKills24h: 0,
          npcKills24h: 0
        };
        const whNode: WhNode = {
          id: key,
          solarSystemId: sysId,
          solarSystemName: sysInfo.name,
          security: sysInfo.security_status,
          whClass: getWhClassLabel(sysInfo.security_status, sysInfo.name),
          statics: [],
          effect: 'No Phenomenon',
          parentId: rootKey,
          children: [],
          shipKills24h: 0,
          podKills24h: 0,
          npcKills24h: 0
        };
        next = {
          rootId: rootKey,
          currentSystemId: sysId,
          nodes: { [rootKey]: rootNode, [key]: whNode }
        };
      } else if (curr.nodes[key]) {
        // Case 2: Already in a chain and jumped to a system already in the chain
        next = { ...curr, currentSystemId: sysId };
      } else if (curr.rootId && prev && curr.nodes[String(prev.id)] && (currentIsWh || prevIsWh)) {
        // Case 3: Jumped from WH -> new WH, or WH -> new K-space exit
        const parentKey = String(prev.id);
        const parent = curr.nodes[parentKey];
        const newNode: WhNode = {
          id: key,
          solarSystemId: sysId,
          solarSystemName: sysInfo.name,
          security: sysInfo.security_status,
          whClass: getWhClassLabel(sysInfo.security_status, sysInfo.name),
          statics: [],
          effect: currentIsWh ? 'No Phenomenon' : null,
          parentId: parentKey,
          children: [],
          shipKills24h: 0,
          podKills24h: 0,
          npcKills24h: 0
        };
        next = {
          ...curr,
          currentSystemId: sysId,
          nodes: {
            ...curr.nodes,
            [parentKey]: { ...parent, children: [...parent.children, key] },
            [key]: newNode
          }
        };
      } else {
        // Case 4: K-space to K-space with no active chain (just update currentSystemId)
        next = { ...curr, currentSystemId: sysId };
      }

      chainRef.current = next;
      setChain(next);
      saveWhChain(next);
    } catch {
      // ignore transient ESI errors
    }
  }, [trackedCharId]);

  useEffect(() => {
    void pollLocation();
    const timer = window.setInterval(() => void pollLocation(), 5_000);
    return () => window.clearInterval(timer);
  }, [pollLocation]);

  // Compute tree layout (x, y) for Eveeye-style nodes
  const layout = useMemo(() => {
    const positions = new Map<string, { x: number; y: number }>();
    if (!chain.rootId || !chain.nodes[chain.rootId]) return positions;

    let nextRow = 0;
    const visited = new Set<string>();
    const place = (id: string, depth: number): number => {
      if (visited.has(id)) return nextRow;
      visited.add(id);
      const node = chain.nodes[id];
      if (!node) return nextRow;
      const unvisitedKids = node.children.filter((cid) => !visited.has(cid));
      if (unvisitedKids.length === 0) {
        const row = nextRow++;
        positions.set(id, { x: depth * 170, y: row * 120 });
        return row;
      }
      const childRows = unvisitedKids.map((cid) => place(cid, depth + 1));
      const avgRow = childRows.reduce((a, b) => a + b, 0) / childRows.length;
      positions.set(id, { x: depth * 170, y: avgRow * 120 });
      return avgRow;
    };
    place(chain.rootId, 0);
    return positions;
  }, [chain]);

  const activeNode = selectedId
    ? chain.nodes[selectedId]
    : chain.currentSystemId
      ? chain.nodes[String(chain.currentSystemId)]
      : chain.rootId
        ? chain.nodes[chain.rootId]
        : null;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 p-4">
      {/* Toolbar */}
      <div className="photon-panel flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold uppercase tracking-wider text-eve-accent">
            Wormhole Mapper
          </span>
          <button
            type="button"
            onClick={() => void pollLocation()}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
          >
            <RefreshCw className="h-3 w-3" />
            Sync Location
          </button>
          <button
            type="button"
            onClick={() => {
              setPan({ x: 80, y: 60 });
              setZoom(1);
            }}
            className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-text hover:border-eve-accent"
          >
            <RotateCcw className="h-3 w-3" />
            Reset View
          </button>
          <button
            type="button"
            onClick={() => setConfirmClearOpen(true)}
            className="inline-flex items-center gap-1 border border-eve-danger/50 bg-eve-danger/10 px-2.5 py-1 text-[11px] text-eve-danger hover:bg-eve-danger/20"
          >
            <Trash2 className="h-3 w-3" />
            Clear Chain
          </button>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="text-eve-muted">
            {Object.keys(chain.nodes).length} systems in chain
          </span>
          {statusMsg && <span className="text-[11px] text-eve-accent">{statusMsg}</span>}
          <PilotSelector
            characters={characters}
            value={trackedCharId}
            onChange={(id) => {
              lastSysRef.current = null;
              setTrackedCharId(id);
            }}
            label="Pilot"
            emptyText="No Characters"
          />
        </div>
      </div>

      {/* Main Canvas + Inspector */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
        <div
          className="photon-panel relative min-h-0 overflow-hidden bg-[#090d14] lg:col-span-9"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            draggingRef.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          }}
          onMouseMove={(e) => {
            const d = draggingRef.current;
            if (!d) return;
            setPan({ x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) });
          }}
          onMouseUp={() => {
            draggingRef.current = null;
          }}
          onMouseLeave={() => {
            draggingRef.current = null;
          }}
          onWheel={(e) => {
            e.preventDefault();
            setZoom((z) => Math.min(2.5, Math.max(0.4, z * (e.deltaY < 0 ? 1.12 : 0.9))));
          }}
        >
          {Object.keys(chain.nodes).length === 0 ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-xs text-eve-muted">
              Waiting for you to enter a J-space wormhole from K-space. Your chain will build automatically as you jump.
            </div>
          ) : (
            <svg className="h-full w-full cursor-grab active:cursor-grabbing">
              <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
                {/* Edges */}
                {Object.values(chain.nodes).map((node) =>
                  node.children.map((cid) => {
                    const p1 = layout.get(node.id);
                    const p2 = layout.get(cid);
                    if (!p1 || !p2) return null;
                    return (
                      <line
                        key={`${node.id}-${cid}`}
                        x1={p1.x}
                        y1={p1.y}
                        x2={p2.x}
                        y2={p2.y}
                        stroke="#38bdf8"
                        strokeWidth={1.6}
                        strokeOpacity={0.65}
                      />
                    );
                  })
                )}

                {/* Eveeye-style Circular Nodes */}
                {Object.values(chain.nodes).map((node) => {
                  const pos = layout.get(node.id);
                  if (!pos) return null;
                  const isCurrent = chain.currentSystemId === node.solarSystemId;
                  const isSelected = activeNode?.id === node.id;
                  const ringColor = classColor(node.whClass);
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${pos.x}, ${pos.y})`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(node.id);
                      }}
                      className="cursor-pointer"
                    >
                      {/* Outer dashed ring */}
                      <circle
                        r={24}
                        fill="#111827"
                        stroke={isCurrent ? '#34d399' : ringColor}
                        strokeWidth={isCurrent ? 2.5 : 1.8}
                        strokeDasharray="6 4"
                      />
                      {/* Inner solid circle */}
                      <circle
                        r={15}
                        fill="#e2e8f0"
                        stroke={isSelected ? '#38bdf8' : '#94a3b8'}
                        strokeWidth={isSelected ? 2 : 1}
                      />
                      {/* Class label in center */}
                      <text
                        textAnchor="middle"
                        dy="4"
                        fill="#0f172a"
                        fontSize="11"
                        fontWeight="700"
                      >
                        {node.whClass}
                      </text>
                      {/* System name underneath */}
                      <text
                        y={38}
                        textAnchor="middle"
                        fill={isCurrent ? '#34d399' : '#facc15'}
                        fontSize="11"
                        fontWeight="700"
                      >
                        {node.solarSystemName}
                      </text>
                      {/* Statics / Kills underneath */}
                      <text
                        y={51}
                        textAnchor="middle"
                        fill="#94a3b8"
                        fontSize="9"
                      >
                        {node.statics.length > 0
                          ? `Static ${node.statics.map((s) => s.target).join(', ')}`
                          : isWormholeName(node.solarSystemName)
                            ? 'Wormhole'
                            : 'K-Space'}
                        {node.shipKills24h > 0 ? ` · ☠ ${node.shipKills24h}` : ''}
                      </text>
                    </g>
                  );
                })}
              </g>
            </svg>
          )}
        </div>

        {/* Rich Inspector Panel */}
        <div className="photon-panel flex min-h-0 flex-col overflow-y-auto p-3 text-xs lg:col-span-3">
          {!activeNode ? (
            <div className="text-eve-muted">Select a system in the chain to inspect its details.</div>
          ) : (
            <div className="space-y-3">
              <div className="border-b border-eve-border pb-2">
                <div className="text-sm font-bold text-eve-accent">{activeNode.solarSystemName}</div>
                <div className="text-[11px] text-eve-muted">
                  {activeNode.whClass} · Sec {activeNode.security.toFixed(1)}
                </div>
              </div>

              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                  Environment
                </div>
                {activeNode.statics.length > 0 ? (
                  activeNode.statics.map((s) => (
                    <div key={s.code} className="text-[11px] text-eve-text">
                      Static {s.target} {s.code} ({s.jumpMassKt} kt / {s.maxMassKt} kt, {s.lifeHours} h)
                    </div>
                  ))
                ) : (
                  <div className="text-[11px] text-eve-muted">
                    {activeNode.effect ?? 'Standard Space'}
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                  Celestials
                </div>
                {celestials[activeNode.solarSystemId] ? (
                  <div className="space-y-0.5 text-[11px] text-eve-text">
                    <div>{celestials[activeNode.solarSystemId].planets} Planets</div>
                    <div>{celestials[activeNode.solarSystemId].moons} Moons</div>
                    <div>{celestials[activeNode.solarSystemId].belts} Asteroid Belts</div>
                    <div>{celestials[activeNode.solarSystemId].stations} Stations</div>
                  </div>
                ) : (
                  <div className="text-[11px] text-eve-muted">Visit system to load celestials</div>
                )}
              </div>

              <div>
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-accent">
                  Activity (24h)
                </div>
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  <div className="border border-eve-border bg-eve-bg p-1.5">
                    <div className="num-mono text-xs font-bold text-rose-300">{activeNode.shipKills24h}</div>
                    <div className="text-[9px] text-eve-muted">Ships</div>
                  </div>
                  <div className="border border-eve-border bg-eve-bg p-1.5">
                    <div className="num-mono text-xs font-bold text-amber-300">{activeNode.podKills24h}</div>
                    <div className="text-[9px] text-eve-muted">Pods</div>
                  </div>
                  <div className="border border-eve-border bg-eve-bg p-1.5">
                    <div className="num-mono text-xs font-bold text-sky-300">{activeNode.npcKills24h}</div>
                    <div className="text-[9px] text-eve-muted">NPCs</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ConfirmModal
        open={confirmClearOpen}
        title="Clear Wormhole Chain"
        message="Clear all mapped systems and connections in the current wormhole chain?"
        confirmLabel="Clear Chain"
        variant="danger"
        onConfirm={() => {
          setChain(clearWhChain());
          setSelectedId(null);
          setStatusMsg('Wormhole chain cleared.');
          setConfirmClearOpen(false);
        }}
        onCancel={() => setConfirmClearOpen(false)}
      />
    </div>
  );
}
