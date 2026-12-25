import { useEffect, useMemo, useRef, useState } from 'react';
import { KNOWN_ICE_SYSTEMS } from '@shared/constants/ice-systems';
import type { FleetMemberLocationDto, MapSystemDto } from '@shared/types/modules-data';
import { useTheme } from '@/core/contexts/ThemeContext';
import coords2dRaw from '../../../resources/map-2d-coords.json';

const coords2d = coords2dRaw as unknown as Record<string, [number, number]>;

export interface ScreenLabelBox {
  x: number;
  y: number;
  width: number;
  height: number;
  priority: number;
  tieBreaker?: number;
  forceShow?: boolean;
}

/**
 * Greedy screen-space bounding-box collision filter so dense regions drop overlapping low-priority labels.
 */
export function filterNonOverlappingLabels<T extends ScreenLabelBox>(
  candidates: T[],
  paddingPx = 2
): T[] {
  const ordered = [...candidates].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return (b.tieBreaker ?? 0) - (a.tieBreaker ?? 0);
  });
  const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
  const accepted: T[] = [];

  for (const cand of ordered) {
    const x1 = cand.x - paddingPx;
    const y1 = cand.y - paddingPx;
    const x2 = cand.x + cand.width + paddingPx;
    const y2 = cand.y + cand.height + paddingPx;

    if (!cand.forceShow) {
      let overlaps = false;
      for (const box of placed) {
        if (x1 < box.x2 && x2 > box.x1 && y1 < box.y2 && y2 > box.y1) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) continue;
    }

    placed.push({ x1, y1, x2, y2 });
    accepted.push(cand);
  }
  return accepted;
}

const EDENCOM_SYSTEM_NAMES = new Set([
  'Aikoro', 'Inaya', 'Oisio', 'Poinen', 'Torrinos', 'Efu', 'Gerek', 'Halaima',
  'Kassigainen', 'Malkalen', 'Muvolailen', 'Niyabainen', 'Oicx', 'Onnamon',
  'Osmon', 'Piekura', 'Samanuni', 'Sobaseki', 'Tama', 'Uemon', 'Urlen', 'Vylade'
]);

function getEveSecColor(sec: number): string {
  const s = Math.round(sec * 10) / 10;
  if (s >= 1.0) return '#2feef7';
  if (s >= 0.9) return '#48f0c0';
  if (s >= 0.8) return '#00ef47';
  if (s >= 0.7) return '#60e820';
  if (s >= 0.6) return '#a0df10';
  if (s >= 0.5) return '#efef00';
  if (s >= 0.4) return '#df8000';
  if (s >= 0.3) return '#d85000';
  if (s >= 0.2) return '#d02800';
  if (s >= 0.1) return '#c81000';
  return '#df1010';
}

function getRegionFactionId(regionId: number): number | null {
  // Caldari State (500001)
  if ([10000002, 10000016, 10000033, 10000069].includes(regionId)) return 500001;
  // Gallente Federation (500004)
  if ([10000032, 10000064, 10000068, 10000044, 10000048, 10000037].includes(regionId)) return 500004;
  // Minmatar Republic (500002)
  if ([10000030, 10000042, 10000028, 10000001].includes(regionId)) return 500002;
  // Amarr Empire (500003)
  if ([10000043, 10000020, 10000052, 10000036, 10000038, 10000065, 10000067, 10000049].includes(regionId)) {
    return 500003;
  }
  // Khanid Kingdom (500008) / Ammatar Mandate (500007)
  if (regionId === 10000049) return 500008;
  // Pochven / Triglavian (500026)
  if (regionId === 10000070) return 500026;
  // Syndicate (500009)
  if (regionId === 10000054) return 500009;
  // Outer Ring / ORE (500014)
  if (regionId === 10000057) return 500014;
  // Sansha (500019) - Stain / Catch
  if (regionId === 10000022) return 500019;
  // Angel Cartel (500011) - Curse
  if (regionId === 10000012) return 500011;
  // Blood Raiders (500012) - Delve
  if (regionId === 10000060) return 500012;
  // Guristas (500010) - Venal
  if (regionId === 10000015) return 500010;
  // Serpentis (500020) - Fountain
  if (regionId === 10000058) return 500020;
  return null;
}

function getRegionColor(regionId: number): string {
  if ([10000002, 10000016, 10000033, 10000069, 10000054].includes(regionId)) return '#00b8ff';
  if ([10000032, 10000064, 10000068, 10000044, 10000048, 10000037].includes(regionId)) return '#22c55e';
  if ([10000030, 10000042, 10000028, 10000001].includes(regionId)) return '#ef4444';
  if ([10000043, 10000020, 10000052, 10000036, 10000038, 10000065, 10000067, 10000049, 10000057].includes(regionId)) {
    return '#eab308';
  }
  if (regionId === 10000070) return '#e2e8f0';
  return '#64748b';
}

export interface Eve2DStatToggles {
  jumps: boolean;
  shipKills: boolean;
  podKills: boolean;
  npcKills: boolean;
}

interface FleetBoxHit {
  x: number;
  y: number;
  w: number;
  h: number;
  systemName: string;
  members: FleetMemberLocationDto[];
}

export function TacticalMapEve2D({
  systems,
  gates,
  currentSystemId,
  selectedSystemId,
  routeSystemIds,
  showIceBelts,
  showChatlogAlerts,
  alertSystemIds,
  showIncursions,
  showTheraTurnur,
  theraTurnurSystemIds,
  showTrueSec,
  showMyCharLabels,
  myCharLocations,
  incursionSystemIds,
  fwSystems,
  showFleetMembers,
  fleetMembers,
  stats,
  labelZoomThreshold,
  focusRequest,
  resetNonce = 0,
  onSelectSystem,
  onContextMenuSystem
}: {
  systems: MapSystemDto[];
  gates: Array<[number, number]>;
  currentSystemId: number | null;
  selectedSystemId: number | null;
  routeSystemIds: number[];
  showIceBelts: boolean;
  showChatlogAlerts: boolean;
  alertSystemIds: Set<number>;
  showIncursions: boolean;
  showTheraTurnur?: boolean;
  theraTurnurSystemIds?: Set<number>;
  showTrueSec?: boolean;
  showMyCharLabels?: boolean;
  myCharLocations?: Array<{ characterId: number; characterName: string; systemId: number | null }>;
  incursionSystemIds: Set<number>;
  fwSystems: Map<number, { ownerFactionId: number; contested: string }>;
  showFleetMembers: boolean;
  fleetMembers: FleetMemberLocationDto[];
  stats: Eve2DStatToggles;
  labelZoomThreshold: number;
  focusRequest?: { systemId: number; nonce: number } | null;
  resetNonce?: number;
  onSelectSystem: (sysId: number) => void;
  onContextMenuSystem?: (sysId: number, clientX: number, clientY: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { settings } = useTheme();
  const labelFontPx = Math.max(8, Math.round(((settings?.fontSizePx ?? 14) / 14) * 10));
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [pulsePhase, setPulsePhase] = useState(0);
  const [imgTick, setImgTick] = useState(0);
  const [fleetPopover, setFleetPopover] = useState<{
    x: number;
    y: number;
    systemName: string;
    members: FleetMemberLocationDto[];
  } | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{ x: number; y: number; name: string; regionName: string } | null>(null);

  const logoCacheRef = useRef<Map<string, HTMLImageElement | 'loading' | 'error'>>(new Map());
  const fleetHitsRef = useRef<FleetBoxHit[]>([]);

  const dragRef = useRef<{ active: boolean; startX: number; startY: number; panX: number; panY: number; moved: boolean }>({
    active: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0,
    moved: false
  });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setSize({ width: Math.floor(r.width), height: Math.floor(r.height) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Reset zoom/pan when switching between All New Eden and a specific region
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [systems.length, resetNonce]);

  const hasAnyHalo =
    currentSystemId !== null ||
    (showChatlogAlerts && alertSystemIds.size > 0) ||
    (showIncursions && incursionSystemIds.size > 0) ||
    (Boolean(showTheraTurnur) && (theraTurnurSystemIds?.size ?? 0) > 0);

  useEffect(() => {
    if (!hasAnyHalo) return;
    const t = window.setInterval(() => {
      if (document.hidden || !canvasRef.current || canvasRef.current.offsetParent === null) return;
      setPulsePhase((p) => (p + 1) % 60);
    }, 60);
    return () => window.clearInterval(t);
  }, [hasAnyHalo]);

  const getLogoImg = (url: string): HTMLImageElement | null => {
    const cached = logoCacheRef.current.get(url);
    if (cached && cached !== 'loading' && cached !== 'error') return cached;
    if (cached === 'loading' || cached === 'error') return null;

    logoCacheRef.current.set(url, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      logoCacheRef.current.set(url, img);
      setImgTick((t) => t + 1);
    };
    img.onerror = () => {
      logoCacheRef.current.set(url, 'error');
    };
    img.src = url;
    return null;
  };

  const { normSystems, sysById, regionCenters, routeSet, fleetBySystem } = useMemo(() => {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const raw: Array<MapSystemDto & { rx: number; ry: number }> = [];

    for (const s of systems) {
      const c = coords2d[String(s.solarSystemId)];
      if (!c) continue;
      const rx = c[0];
      const ry = -c[1];
      if (rx < minX) minX = rx;
      if (rx > maxX) maxX = rx;
      if (ry < minY) minY = ry;
      if (ry > maxY) maxY = ry;
      raw.push({ ...s, rx, ry });
    }

    const spanX = Math.max(1, maxX - minX);
    const spanY = Math.max(1, maxY - minY);
    const span = Math.max(spanX, spanY);
    const padX = (span - spanX) / 2;
    const padY = (span - spanY) / 2;

    const map = new Map<number, MapSystemDto & { nx: number; ny: number; color: string }>();
    const regAcc = new Map<number, { name: string; sx: number; sy: number; count: number; color: string }>();

    const list = raw.map((s) => {
      const nx = (s.rx - minX + padX) / span;
      const ny = (s.ry - minY + padY) / span;
      const color = getRegionColor(s.regionId);
      const item = { ...s, nx, ny, color };
      map.set(s.solarSystemId, item);

      const r = regAcc.get(s.regionId);
      if (r) {
        r.sx += nx;
        r.sy += ny;
        r.count += 1;
      } else {
        regAcc.set(s.regionId, { name: s.regionName, sx: nx, sy: ny, count: 1, color });
      }
      return item;
    });

    const centers = Array.from(regAcc.values()).map((r) => ({
      name: r.name.toUpperCase(),
      nx: r.sx / r.count,
      ny: r.sy / r.count,
      color: r.color
    }));

    const fMap = new Map<number, FleetMemberLocationDto[]>();
    if (showFleetMembers) {
      for (const fm of fleetMembers) {
        const arr = fMap.get(fm.solarSystemId) ?? [];
        arr.push(fm);
        fMap.set(fm.solarSystemId, arr);
      }
    }

    return {
      normSystems: list,
      sysById: map,
      regionCenters: centers,
      routeSet: new Set(routeSystemIds),
      fleetBySystem: fMap
    };
  }, [systems, routeSystemIds, showFleetMembers, fleetMembers]);

  const lastFocusNonceRef = useRef<number | null>(null);

  // Center & zoom when focusRequest changes (e.g. "My Location")
  useEffect(() => {
    if (!focusRequest) return;
    if (lastFocusNonceRef.current === focusRequest.nonce) return;
    const target = sysById.get(focusRequest.systemId);
    if (!target) return;
    lastFocusNonceRef.current = focusRequest.nonce;
    const nextZoom = 6;
    const pad = 40;
    const drawSize = Math.min(size.width, size.height) - pad * 2;
    const offsetX = (size.width - drawSize) / 2;
    const offsetY = (size.height - drawSize) / 2;
    const cx = size.width / 2;
    const cy = size.height / 2;
    const bx = offsetX + target.nx * drawSize;
    const by = offsetY + target.ny * drawSize;
    setZoom(nextZoom);
    setPan({ x: -(bx - cx) * nextZoom, y: -(by - cy) * nextZoom });
  }, [focusRequest, sysById, size.width, size.height]);

  const toScreen = (nx: number, ny: number) => {
    const pad = 40;
    const drawSize = Math.min(size.width, size.height) - pad * 2;
    const offsetX = (size.width - drawSize) / 2;
    const offsetY = (size.height - drawSize) / 2;
    const cx = size.width / 2;
    const cy = size.height / 2;
    const bx = offsetX + nx * drawSize;
    const by = offsetY + ny * drawSize;
    return {
      x: cx + (bx - cx) * zoom + pan.x,
      y: cy + (by - cy) * zoom + pan.y
    };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width <= 0 || size.height <= 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, size.width, size.height);

    // Draw gates
    for (const [fromId, toId] of gates) {
      const a = sysById.get(fromId);
      const b = sysById.get(toId);
      if (!a || !b) continue;
      const pa = toScreen(a.nx, a.ny);
      const pb = toScreen(b.nx, b.ny);
      if (
        (pa.x < -50 && pb.x < -50) ||
        (pa.x > size.width + 50 && pb.x > size.width + 50) ||
        (pa.y < -50 && pb.y < -50) ||
        (pa.y > size.height + 50 && pb.y > size.height + 50)
      ) {
        continue;
      }

      const isRouteEdge = routeSet.has(a.solarSystemId) && routeSet.has(b.solarSystemId);
      const sameRegion = a.regionId === b.regionId;

      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      if (isRouteEdge) {
        ctx.setLineDash([]);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.2;
      } else if (sameRegion) {
        ctx.setLineDash([]);
        ctx.strokeStyle = a.color;
        ctx.globalAlpha = zoom > 2.2 ? 0.65 : 0.42;
        ctx.lineWidth = 1;
      } else {
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = '#a855f7';
        ctx.globalAlpha = 0.65;
        ctx.lineWidth = 1.4;
      }
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.setLineDash([]);
    }

    const pulseWave = (Math.sin((pulsePhase / 60) * Math.PI * 2) + 1) / 2; // 0..1
    const isSingleRegion = systems.length <= 250;
    const effectiveZoom = zoom;
    const nodeRadius = Math.max(2.5, Math.min(18, 2.2 + effectiveZoom * 1.45));
    const showNodes = effectiveZoom >= 1.6;
    const showLabels = (isSingleRegion ? effectiveZoom : zoom) >= labelZoomThreshold;
    const showSovLogo = nodeRadius >= 5.5;
    const fleetHits: FleetBoxHit[] = [];
    const statFontPx = Math.max(7, labelFontPx - 1);
    const labelCandidates: Array<
      ScreenLabelBox & {
        systemName: string;
        secText: string;
        secColor: string;
        nameW: number;
        lx: number;
        ly: number;
        parts: Array<{ text: string; color: string }>;
      }
    > = [];

    for (const s of normSystems) {
      const p = toScreen(s.nx, s.ny);
      if (p.x < -60 || p.x > size.width + 60 || p.y < -60 || p.y > size.height + 60) continue;

      const isCurrent = s.solarSystemId === currentSystemId;
      const isSelected = s.solarSystemId === selectedSystemId;
      const isIntel = showChatlogAlerts && alertSystemIds.has(s.solarSystemId);
      const isIncursion = showIncursions && incursionSystemIds.has(s.solarSystemId);
      const isTheraTurnur = Boolean(showTheraTurnur) && Boolean(theraTurnurSystemIds?.has(s.solarSystemId));
      const hasIce = showIceBelts && (s.hasIceBelt || KNOWN_ICE_SYSTEMS.has(s.solarSystemName));
      const fleetInSys = fleetBySystem.get(s.solarSystemId);

      // Halos (Green = Current, Yellow = Intel, Red = Incursion)
      const drawHalo = (rgb: string, extraR: number) => {
        const hr = nodeRadius + 4 + pulseWave * extraR;
        ctx.beginPath();
        ctx.arc(p.x, p.y, hr, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${rgb}, ${0.15 + pulseWave * 0.22})`;
        ctx.fill();
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = `rgba(${rgb}, ${0.55 + pulseWave * 0.45})`;
        ctx.stroke();
      };

      if (isTheraTurnur) drawHalo('168, 85, 247', 7);
      if (isIncursion) drawHalo('239, 68, 68', 7);
      if (isIntel) drawHalo('250, 204, 21', 6);
      if (isCurrent) drawHalo('34, 197, 94', 6);

      if (showMyCharLabels && myCharLocations) {
        const charsHere = myCharLocations.filter((c) => c.systemId === s.solarSystemId);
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
          const boxW = maxW + padX * 2;
          const boxH = names.length * lineH + 4;
          const bx = p.x - boxW / 2;
          const by = p.y - nodeRadius - boxH - 6;
          ctx.fillStyle = 'rgba(6, 78, 59, 0.9)';
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
          ctx.lineWidth = 1;
          ctx.fillRect(bx, by, boxW, boxH);
          ctx.strokeRect(bx, by, boxW, boxH);
          ctx.fillStyle = '#a7f3d0';
          ctx.textAlign = 'center';
          names.forEach((n, idx) => {
            ctx.fillText(n, p.x, by + 10 + idx * lineH);
          });
          ctx.restore();
        }
      }

      // Styled 6-pointed crystalline snowflake arms sticking out from node
      if (hasIce && (showNodes || isCurrent || isSelected)) {
        ctx.strokeStyle = '#7dd3fc';
        ctx.lineWidth = 1.3;
        const armInner = nodeRadius + 1;
        const armOuter = nodeRadius + 7;
        const branchMid = nodeRadius + 4.5;
        const branchLen = 2.6;
        for (let aIdx = 0; aIdx < 6; aIdx++) {
          const ang = (aIdx * Math.PI) / 3;
          const cos = Math.cos(ang);
          const sin = Math.sin(ang);
          ctx.beginPath();
          ctx.moveTo(p.x + cos * armInner, p.y + sin * armInner);
          ctx.lineTo(p.x + cos * armOuter, p.y + sin * armOuter);
          // Two angled chevron branches
          const mx = p.x + cos * branchMid;
          const my = p.y + sin * branchMid;
          const bAng1 = ang + 0.65;
          const bAng2 = ang - 0.65;
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + Math.cos(bAng1) * branchLen, my + Math.sin(bAng1) * branchLen);
          ctx.moveTo(mx, my);
          ctx.lineTo(mx + Math.cos(bAng2) * branchLen, my + Math.sin(bAng2) * branchLen);
          ctx.stroke();
        }
      }

      if (showNodes || isCurrent || isSelected || isIntel || isIncursion) {
        // Determine Sov / FW / EDENCOM logo URL
        let logoUrl: string | null = null;
        if (showSovLogo) {
          const fw = fwSystems.get(s.solarSystemId);
          if (EDENCOM_SYSTEM_NAMES.has(s.solarSystemName)) {
            logoUrl = 'https://images.evetech.net/corporations/500027/logo?size=64';
          } else if (fw?.ownerFactionId) {
            logoUrl = `https://images.evetech.net/corporations/${fw.ownerFactionId}/logo?size=64`;
          } else if (s.sovAllianceId) {
            logoUrl = `https://images.evetech.net/alliances/${s.sovAllianceId}/logo?size=64`;
          } else {
            const fId = getRegionFactionId(s.regionId);
            if (fId) logoUrl = `https://images.evetech.net/corporations/${fId}/logo?size=64`;
          }
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, nodeRadius, 0, Math.PI * 2);
        ctx.fillStyle = '#000000';
        ctx.fill();

        if (logoUrl) {
          const img = getLogoImg(logoUrl);
          if (img) {
            ctx.save();
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(2, nodeRadius - 1.5), 0, Math.PI * 2);
            ctx.clip();
            const d = (nodeRadius - 1.5) * 2;
            ctx.drawImage(img, p.x - (nodeRadius - 1.5), p.y - (nodeRadius - 1.5), d, d);
            ctx.restore();
          }
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, nodeRadius, 0, Math.PI * 2);
        ctx.lineWidth = isCurrent || isSelected ? 2.2 : 1.5;
        ctx.strokeStyle = isCurrent ? '#22c55e' : isSelected ? '#38bdf8' : s.color;
        ctx.stroke();

        // Collect System Name + colored security + optional stat line for collision-free drawing
        if (showLabels || isCurrent || isSelected) {
          const lx = p.x + nodeRadius + 5;
          const ly = p.y + 3;
          ctx.font = `600 ${labelFontPx}px monospace`;
          const nameW = ctx.measureText(s.solarSystemName).width;
          const secText = ` ${showTrueSec ? s.security.toFixed(2) : s.security.toFixed(1)}`;
          const secW = ctx.measureText(secText).width;

          const parts: Array<{ text: string; color: string }> = [];
          if (stats.jumps) parts.push({ text: `J:${s.shipJumps}`, color: '#38bdf8' });
          if (stats.shipKills) parts.push({ text: `S:${s.shipKills}`, color: '#ef4444' });
          if (stats.podKills) parts.push({ text: `P:${s.podKills}`, color: '#f97316' });
          if (stats.npcKills) parts.push({ text: `N:${s.npcKills}`, color: '#eab308' });

          let statW = 0;
          if (parts.length > 0) {
            ctx.font = `600 ${statFontPx}px monospace`;
            const sepW = ctx.measureText(' - ').width;
            parts.forEach((pt, idx) => {
              if (idx > 0) statW += sepW;
              statW += ctx.measureText(pt.text).width;
            });
          }

          const totalW = Math.max(nameW + secW, statW);
          const totalH = parts.length > 0 ? labelFontPx + statFontPx + 3 : labelFontPx + 2;
          const priority =
            isCurrent || isSelected
              ? 3
              : isIntel || isIncursion || isTheraTurnur || Boolean(fleetInSys?.length) || routeSet.has(s.solarSystemId)
                ? 2
                : s.shipJumps > 0
                  ? 1
                  : 0;

          labelCandidates.push({
            x: lx,
            y: ly - labelFontPx + 1,
            width: totalW,
            height: totalH,
            priority,
            tieBreaker: s.shipJumps,
            forceShow: isCurrent || isSelected,
            systemName: s.solarSystemName,
            secText,
            secColor: getEveSecColor(s.security),
            nameW,
            lx,
            ly,
            parts
          });
        }
      } else {
        ctx.fillStyle = s.color;
        ctx.fillRect(p.x - 1, p.y - 1, 2, 2);
      }

      // Fleet members purple boxes (up to 3, or 2 + clickable "+N more")
      if (fleetInSys && fleetInSys.length > 0) {
        const showArr = fleetInSys.length > 3 ? fleetInSys.slice(0, 2) : fleetInSys;
        const extra = fleetInSys.length > 3 ? fleetInSys.length - 2 : 0;
        let fy = p.y - nodeRadius - 14;
        const fx = p.x - 36;
        ctx.font = '600 9px sans-serif';

        for (const fm of showArr) {
          const txt = fm.characterName.slice(0, 14);
          const bw = Math.max(54, ctx.measureText(txt).width + 8);
          ctx.fillStyle = 'rgba(126, 34, 206, 0.88)';
          ctx.fillRect(fx, fy, bw, 13);
          ctx.strokeStyle = '#d8b4fe';
          ctx.lineWidth = 1;
          ctx.strokeRect(fx, fy, bw, 13);
          ctx.fillStyle = '#faf5ff';
          ctx.fillText(txt, fx + 4, fy + 9.5);
          fy -= 15;
        }
        if (extra > 0) {
          const txt = `+${extra} more`;
          const bw = Math.max(54, ctx.measureText(txt).width + 8);
          ctx.fillStyle = 'rgba(147, 51, 234, 0.95)';
          ctx.fillRect(fx, fy, bw, 13);
          ctx.strokeStyle = '#f3e8ff';
          ctx.lineWidth = 1;
          ctx.strokeRect(fx, fy, bw, 13);
          ctx.fillStyle = '#ffffff';
          ctx.fillText(txt, fx + 4, fy + 9.5);
          fleetHits.push({
            x: fx,
            y: fy,
            w: bw,
            h: 13,
            systemName: s.solarSystemName,
            members: fleetInSys
          });
        }
      }
    }

    fleetHitsRef.current = fleetHits;

    // Draw surviving non-overlapping system labels
    const visibleLabels = filterNonOverlappingLabels(labelCandidates, 2);
    for (const lbl of visibleLabels) {
      ctx.font = `600 ${labelFontPx}px monospace`;
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText(lbl.systemName, lbl.lx, lbl.ly);
      ctx.fillStyle = lbl.secColor;
      ctx.fillText(lbl.secText, lbl.lx + lbl.nameW, lbl.ly);

      if (lbl.parts.length > 0) {
        let sxCursor = lbl.lx;
        const syLine = lbl.ly + labelFontPx + 1;
        ctx.font = `600 ${statFontPx}px monospace`;
        lbl.parts.forEach((pt, idx) => {
          if (idx > 0) {
            ctx.fillStyle = '#64748b';
            ctx.fillText(' - ', sxCursor, syLine);
            sxCursor += ctx.measureText(' - ').width;
          }
          ctx.fillStyle = pt.color;
          ctx.fillText(pt.text, sxCursor, syLine);
          sxCursor += ctx.measureText(pt.text).width;
        });
      }
    }

    // Region labels when zoomed out
    if (!isSingleRegion && zoom < labelZoomThreshold + 0.8) {
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      for (const reg of regionCenters) {
        const p = toScreen(reg.nx, reg.ny);
        if (p.x < -60 || p.x > size.width + 60 || p.y < -20 || p.y > size.height + 20) continue;
        ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.fillText(reg.name, p.x, p.y);
      }
      ctx.textAlign = 'left';
    }
  }, [
    size,
    zoom,
    pan,
    normSystems,
    gates,
    sysById,
    regionCenters,
    currentSystemId,
    selectedSystemId,
    routeSet,
    labelZoomThreshold,
    stats,
    pulsePhase,
    imgTick,
    showIceBelts,
    showChatlogAlerts,
    alertSystemIds,
    showIncursions,
    showTheraTurnur,
    theraTurnurSystemIds,
    showTrueSec,
    showMyCharLabels,
    myCharLocations,
    incursionSystemIds,
    fwSystems,
    fleetBySystem,
    systems.length
  ]);

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden bg-black select-none"
      onWheel={(e) => {
        e.preventDefault();
        const reverseZoom = localStorage.getItem('eveLens:reverseMapZoom') === 'true';
        const zoomIn = reverseZoom ? e.deltaY > 0 : e.deltaY < 0;
        const factor = zoomIn ? 1.18 : 0.85;
        setZoom((z) => Math.max(0.7, Math.min(80, z * factor)));
      }}
      onMouseDown={(e) => {
        dragRef.current = {
          active: true,
          startX: e.clientX,
          startY: e.clientY,
          panX: pan.x,
          panY: pan.y,
          moved: false
        };
      }}
      onContextMenu={(e) => {
        if (!onContextMenuSystem || !canvasRef.current) return;
        e.preventDefault();
        const rect = canvasRef.current.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let bestId: number | null = null;
        let bestDist = 18;
        for (const s of normSystems) {
          const p = toScreen(s.nx, s.ny);
          const d = Math.hypot(p.x - mx, p.y - my);
          if (d < bestDist) {
            bestDist = d;
            bestId = s.solarSystemId;
          }
        }
        if (bestId !== null) {
          onContextMenuSystem(bestId, e.clientX, e.clientY);
        }
      }}
      onMouseMove={(e) => {
        if (dragRef.current.active) {
          const dx = e.clientX - dragRef.current.startX;
          const dy = e.clientY - dragRef.current.startY;
          if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragRef.current.moved = true;
          setPan({ x: dragRef.current.panX + dx, y: dragRef.current.panY + dy });
          return;
        }
        if (!canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let hovered: { x: number; y: number; name: string; regionName: string } | null = null;
        let bestDist = 14;
        for (const s of normSystems) {
          const p = toScreen(s.nx, s.ny);
          const d = Math.hypot(p.x - mx, p.y - my);
          if (d < bestDist) {
            bestDist = d;
            hovered = { x: mx, y: my, name: s.solarSystemName, regionName: s.regionName };
          }
        }
        setHoverInfo(hovered);
      }}
      onMouseUp={(e) => {
        const wasMoved = dragRef.current.moved;
        dragRef.current.active = false;
        if (wasMoved || !canvasRef.current) return;
        const rect = canvasRef.current.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;

        // Check clickable "+N more" fleet boxes first
        for (const hit of fleetHitsRef.current) {
          if (mx >= hit.x && mx <= hit.x + hit.w && my >= hit.y && my <= hit.y + hit.h) {
            setFleetPopover({ x: hit.x, y: hit.y, systemName: hit.systemName, members: hit.members });
            return;
          }
        }
        setFleetPopover(null);

        let bestId: number | null = null;
        let bestDist = 18;
        for (const s of normSystems) {
          const p = toScreen(s.nx, s.ny);
          const d = Math.hypot(p.x - mx, p.y - my);
          if (d < bestDist) {
            bestDist = d;
            bestId = s.solarSystemId;
          }
        }
        if (bestId !== null) {
          onSelectSystem(bestId);
          return;
        }

        // Check if user clicked a regional gate line -> jump to the connected system in the other region
        const distToSeg = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
          const dx = x2 - x1;
          const dy = y2 - y1;
          const lenSq = dx * dx + dy * dy;
          if (lenSq === 0) return Math.hypot(px - x1, py - y1);
          const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
          return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
        };
        for (const [fromId, toId] of gates) {
          const a = sysById.get(fromId);
          const b = sysById.get(toId);
          if (!a || !b || a.regionId === b.regionId) continue;
          const pa = toScreen(a.nx, a.ny);
          const pb = toScreen(b.nx, b.ny);
          if (distToSeg(mx, my, pa.x, pa.y, pb.x, pb.y) <= 8) {
            const distA = Math.hypot(mx - pa.x, my - pa.y);
            const distB = Math.hypot(mx - pb.x, my - pb.y);
            const target = distA <= distB ? b : a;
            const pt = toScreen(target.nx, target.ny);
            setPan((prev) => ({
              x: prev.x + (size.width / 2 - pt.x),
              y: prev.y + (size.height / 2 - pt.y)
            }));
            onSelectSystem(target.solarSystemId);
            return;
          }
        }
      }}
      onMouseLeave={() => {
        dragRef.current.active = false;
        setHoverInfo(null);
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full cursor-grab active:cursor-grabbing" />

      {hoverInfo && (
        <div
          className="pointer-events-none absolute z-30 border border-eve-border bg-eve-panel/95 px-2 py-1 text-[11px] text-eve-text shadow-lg"
          style={{ left: Math.min(size.width - 160, hoverInfo.x + 12), top: Math.max(8, hoverInfo.y - 10) }}
        >
          <div className="font-semibold">{hoverInfo.name}</div>
          <div className="text-[10px] text-purple-300">{hoverInfo.regionName}</div>
        </div>
      )}

      {/* Clickable "+N more" Fleet Members Popover */}
      {fleetPopover && (
        <div
          className="absolute z-30 min-w-[180px] border border-purple-400/70 bg-eve-panel p-2.5 text-xs shadow-2xl"
          style={{ left: Math.min(size.width - 200, Math.max(8, fleetPopover.x)), top: Math.max(48, fleetPopover.y) }}
        >
          <div className="mb-1.5 flex items-center justify-between border-b border-purple-500/40 pb-1 text-[10px] font-bold uppercase text-purple-200">
            <span>{fleetPopover.systemName} ({fleetPopover.members.length})</span>
            <button type="button" onClick={() => setFleetPopover(null)} className="text-purple-300 hover:text-white">
              ×
            </button>
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto text-[11px] text-purple-100">
            {fleetPopover.members.map((m) => (
              <div key={m.characterId} className="truncate">
                {m.characterName}
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="pointer-events-none absolute bottom-3 right-3 flex items-center gap-2.5 border border-eve-border bg-eve-panel px-2.5 py-1 text-[10px] num-mono">
        <span className="text-sky-400">J = Jumps (1h)</span>
        <span className="text-red-400">S = Ship Kills (1h)</span>
        <span className="text-orange-400">P = Pod Kills (1h)</span>
        <span className="text-yellow-400">N = NPC Kills (1h)</span>
      </div>
    </div>
  );
}
