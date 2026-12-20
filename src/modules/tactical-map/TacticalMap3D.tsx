import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
type MapSystemDto = Awaited<ReturnType<typeof window.eveLens.nav.getMapData>>['systems'][number];
interface FleetMemberDto {
  characterId: number;
  characterName: string;
  solarSystemId: number;
}

interface TacticalMap3DProps {
  systems: MapSystemDto[];
  edges: Array<[number, number]>;
  getSystemColor: (sys: MapSystemDto) => string;
  selectedSystemId: number | null;
  focusSystemId?: number | null;
  focusNonce?: number;
  resetNonce?: number;
  currentSystemId: number | null;
  activeRouteSystemIds: number[];
  fleetBySystem: Map<number, FleetMemberDto[]>;
  reverseZoom?: boolean;
  cynoRangeOverlay?: { centerSystemId: number; maxRangeLy: number; shipName: string } | null;
  onSelectSystem: (sys: MapSystemDto) => void;
  onContextMenuSystem: (sys: MapSystemDto, clientX: number, clientY: number) => void;
}

function createDotTexture(): THREE.CanvasTexture {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.7, 'rgba(255,255,255,1)');
  grad.addColorStop(0.85, 'rgba(255,255,255,0.4)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function TacticalMap3D({
  systems,
  edges,
  getSystemColor,
  selectedSystemId,
  focusSystemId = null,
  focusNonce = 0,
  resetNonce = 0,
  currentSystemId,
  activeRouteSystemIds,
  fleetBySystem,
  reverseZoom = false,
  cynoRangeOverlay = null,
  onSelectSystem,
  onContextMenuSystem
}: TacticalMap3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [labelDist, setLabelDist] = useState<number>(() => {
    const saved = Number(localStorage.getItem('eveLens:3dLabelDist'));
    return Number.isFinite(saved) && saved >= 15 ? saved : 55;
  });
  const labelDistRef = useRef(labelDist);
  labelDistRef.current = labelDist;

  useEffect(() => {
    if (!resetNonce) return;
    const st = stateRef.current;
    if (!st) return;
    st.camera.position.set(0, 140, 220);
    st.controls.target.set(0, 0, 0);
    st.controls.update();
    st.needsRender = true;
  }, [resetNonce]);

  const stateRef = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    controls: OrbitControls;
    dotTex: THREE.CanvasTexture;
    points: THREE.Points | null;
    lines: THREE.LineSegments | null;
    routeLine: THREE.Line | null;
    cynoSphere: THREE.Mesh | null;
    worldCoords: Map<number, THREE.Vector3>;
    sysList: MapSystemDto[];
    needsRender: boolean;
  } | null>(null);

  const propsRef = useRef({
    systems,
    edges,
    getSystemColor,
    selectedSystemId,
    currentSystemId,
    activeRouteSystemIds,
    fleetBySystem,
    onSelectSystem,
    onContextMenuSystem
  });
  propsRef.current = {
    systems,
    edges,
    getSystemColor,
    selectedSystemId,
    currentSystemId,
    activeRouteSystemIds,
    fleetBySystem,
    onSelectSystem,
    onContextMenuSystem
  };

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    const labelCanvas = labelCanvasRef.current;
    if (!container || !labelCanvas) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#090d14');

    const camera = new THREE.PerspectiveCamera(
      55,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      5000
    );
    camera.position.set(0, 140, 220);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.insertBefore(renderer.domElement, labelCanvas);

    const controls = new OrbitControls(camera, labelCanvas);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 4;
    controls.maxDistance = 1200;

    const dotTex = createDotTexture();

    stateRef.current = {
      scene,
      camera,
      renderer,
      controls,
      dotTex,
      points: null,
      lines: null,
      routeLine: null,
      cynoSphere: null,
      worldCoords: new Map(),
      sysList: [],
      needsRender: true
    };

    const onControlsChange = () => {
      if (stateRef.current) stateRef.current.needsRender = true;
    };
    controls.addEventListener('change', onControlsChange);

    const ro = new ResizeObserver(() => {
      if (!container || !labelCanvas || !stateRef.current) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      stateRef.current.camera.aspect = w / h;
      stateRef.current.camera.updateProjectionMatrix();
      stateRef.current.renderer.setSize(w, h);
      labelCanvas.width = w;
      labelCanvas.height = h;
      stateRef.current.needsRender = true;
    });
    ro.observe(container);

    let rafId = 0;
    const tmpVec = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const st = stateRef.current;
      if (!st) return;
      const moved = st.controls.update();
      if (!st.needsRender && !moved) return;
      st.needsRender = false;

      st.renderer.render(st.scene, st.camera);

      // Draw distance-culled 2D labels
      const w = labelCanvas.width;
      const h = labelCanvas.height;
      const ctx = labelCanvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);

      const camPos = st.camera.position;
      const { selectedSystemId: selId, currentSystemId: curId, fleetBySystem: fleetMap } = propsRef.current;
      const d = labelDistRef.current;
      const labelDistSq = d * d;

      ctx.font = '10px "Segoe UI", sans-serif';
      for (const sys of st.sysList) {
        const pos = st.worldCoords.get(sys.solarSystemId);
        if (!pos) continue;
        const isSel = sys.solarSystemId === selId;
        const isCur = sys.solarSystemId === curId;
        const fleet = fleetMap.get(sys.solarSystemId);
        const distSq = camPos.distanceToSquared(pos);
        if (!isSel && !isCur && !fleet?.length && distSq > labelDistSq) continue;

        tmpVec.copy(pos).project(st.camera);
        if (tmpVec.z < -1 || tmpVec.z > 1) continue;
        const sx = (tmpVec.x * 0.5 + 0.5) * w;
        const sy = (-tmpVec.y * 0.5 + 0.5) * h;
        if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) continue;

        ctx.fillStyle = isSel ? '#38bdf8' : isCur ? '#34d399' : '#cbd5e1';
        ctx.fillText(sys.solarSystemName, sx + 6, sy + 3);

        if (fleet && fleet.length > 0) {
          ctx.fillStyle = '#ffffff';
          const names = fleet.map((m) => m.characterName);
          const label = names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
          ctx.fillText(label, sx + 6, sy + 14);
        }
      }
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      controls.removeEventListener('change', onControlsChange);
      controls.dispose();
      const st = stateRef.current;
      if (st) {
        if (st.points) {
          st.scene.remove(st.points);
          st.points.geometry.dispose();
          (st.points.material as THREE.Material).dispose();
          st.points = null;
        }
        if (st.lines) {
          st.scene.remove(st.lines);
          st.lines.geometry.dispose();
          (st.lines.material as THREE.Material).dispose();
          st.lines = null;
        }
        if (st.routeLine) {
          st.scene.remove(st.routeLine);
          st.routeLine.geometry.dispose();
          (st.routeLine.material as THREE.Material).dispose();
          st.routeLine = null;
        }
        if (st.cynoSphere) {
          st.scene.remove(st.cynoSphere);
          st.cynoSphere.geometry.dispose();
          (st.cynoSphere.material as THREE.Material).dispose();
          st.cynoSphere = null;
        }
      }
      dotTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      stateRef.current = null;
    };
  }, []);

  // Sync reverse scroll zoom setting
  useEffect(() => {
    if (stateRef.current) {
      stateRef.current.controls.zoomSpeed = reverseZoom ? -1 : 1;
    }
  }, [reverseZoom]);

  // Rebuild batched geometry when systems, edges, or colors change
  useEffect(() => {
    const st = stateRef.current;
    if (!st) return;

    if (st.points) {
      st.scene.remove(st.points);
      st.points.geometry.dispose();
      (st.points.material as THREE.Material).dispose();
      st.points = null;
    }
    if (st.lines) {
      st.scene.remove(st.lines);
      st.lines.geometry.dispose();
      (st.lines.material as THREE.Material).dispose();
      st.lines = null;
    }
    if (st.routeLine) {
      st.scene.remove(st.routeLine);
      st.routeLine.geometry.dispose();
      (st.routeLine.material as THREE.Material).dispose();
      st.routeLine = null;
    }
    if (st.cynoSphere) {
      st.scene.remove(st.cynoSphere);
      st.cynoSphere.geometry.dispose();
      (st.cynoSphere.material as THREE.Material).dispose();
      st.cynoSphere = null;
    }

    st.worldCoords.clear();
    st.sysList = systems;

    if (systems.length === 0) {
      st.needsRender = true;
      return;
    }

    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;
    for (const s of systems) {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.y < minY) minY = s.y;
      if (s.y > maxY) maxY = s.y;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const cz = (minZ + maxZ) / 2;
    const span = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1);
    const scale = 200 / span;

    const positions = new Float32Array(systems.length * 3);
    const colors = new Float32Array(systems.length * 3);
    const tmpColor = new THREE.Color();

    systems.forEach((s, i) => {
      const wx = (s.x - cx) * scale;
      const wy = (s.y - cy) * scale;
      const wz = (s.z - cz) * scale;
      positions[i * 3] = wx;
      positions[i * 3 + 1] = wy;
      positions[i * 3 + 2] = wz;
      st.worldCoords.set(s.solarSystemId, new THREE.Vector3(wx, wy, wz));

      tmpColor.set(getSystemColor(s));
      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    });

    const ptGeom = new THREE.BufferGeometry();
    ptGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    ptGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const ptMat = new THREE.PointsMaterial({
      size: systems.length > 500 ? 6 : 9,
      sizeAttenuation: false,
      map: st.dotTex,
      vertexColors: true,
      transparent: true,
      alphaTest: 0.1,
      depthWrite: false
    });
    st.points = new THREE.Points(ptGeom, ptMat);
    st.scene.add(st.points);

    // Stargate lines
    const edgeVerts: number[] = [];
    for (const [a, b] of edges) {
      const pa = st.worldCoords.get(a);
      const pb = st.worldCoords.get(b);
      if (pa && pb) {
        edgeVerts.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
      }
    }
    if (edgeVerts.length > 0) {
      const lineGeom = new THREE.BufferGeometry();
      lineGeom.setAttribute('position', new THREE.Float32BufferAttribute(edgeVerts, 3));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x334155,
        transparent: true,
        opacity: 0.45
      });
      st.lines = new THREE.LineSegments(lineGeom, lineMat);
      st.scene.add(st.lines);
    }

    // Active route line
    if (activeRouteSystemIds.length >= 2) {
      const routePts: THREE.Vector3[] = [];
      for (const id of activeRouteSystemIds) {
        const p = st.worldCoords.get(id);
        if (p) routePts.push(p);
      }
      if (routePts.length >= 2) {
        const rGeom = new THREE.BufferGeometry().setFromPoints(routePts);
        const rMat = new THREE.LineBasicMaterial({ color: 0x38bdf8 });
        st.routeLine = new THREE.Line(rGeom, rMat);
        st.scene.add(st.routeLine);
      }
    }

    // Cyno Jump Range Sphere
    if (cynoRangeOverlay) {
      const centerPos = st.worldCoords.get(cynoRangeOverlay.centerSystemId);
      const centerSys = systems.find((s) => s.solarSystemId === cynoRangeOverlay.centerSystemId);
      if (centerPos && centerSys) {
        const LY_M = 9_460_730_472_580_800;
        let maxWorldR = cynoRangeOverlay.maxRangeLy * LY_M * scale;
        for (const s of systems) {
          if (s.solarSystemId === centerSys.solarSystemId) continue;
          const dLy = Math.hypot(s.x - centerSys.x, s.y - centerSys.y, s.z - centerSys.z) / LY_M;
          if (dLy <= cynoRangeOverlay.maxRangeLy) {
            const p = st.worldCoords.get(s.solarSystemId);
            if (p) maxWorldR = Math.max(maxWorldR, centerPos.distanceTo(p));
          }
        }
        const sGeom = new THREE.SphereGeometry(Math.max(maxWorldR, 1), 24, 16);
        const sMat = new THREE.MeshBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.14,
          side: THREE.FrontSide,
          depthWrite: false
        });
        const sphere = new THREE.Mesh(sGeom, sMat);
        sphere.position.copy(centerPos);
        st.cynoSphere = sphere;
        st.scene.add(sphere);
      }
    }

    st.needsRender = true;
  }, [systems, edges, getSystemColor, activeRouteSystemIds, cynoRangeOverlay]);

  // Center camera on focusSystemId after worldCoords are rebuilt
  useEffect(() => {
    const st = stateRef.current;
    if (!st || !focusSystemId) return;
    const pos = st.worldCoords.get(focusSystemId);
    if (!pos) return;
    st.controls.target.copy(pos);
    st.camera.position.set(pos.x, pos.y + 28, pos.z + 45);
    st.controls.update();
    st.needsRender = true;
  }, [focusSystemId, focusNonce, systems]);

  const findNearestSystem = (clientX: number, clientY: number): MapSystemDto | null => {
    const st = stateRef.current;
    const canvas = labelCanvasRef.current;
    if (!st || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const w = canvas.width;
    const h = canvas.height;

    let best: MapSystemDto | null = null;
    let bestDistSq = 18 * 18;
    const tmp = new THREE.Vector3();

    for (const sys of st.sysList) {
      const pos = st.worldCoords.get(sys.solarSystemId);
      if (!pos) continue;
      tmp.copy(pos).project(st.camera);
      if (tmp.z < -1 || tmp.z > 1) continue;
      const sx = (tmp.x * 0.5 + 0.5) * w;
      const sy = (-tmp.y * 0.5 + 0.5) * h;
      const dSq = (sx - mx) ** 2 + (sy - my) ** 2;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = sys;
      }
    }
    return best;
  };

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden">
      <canvas
        ref={labelCanvasRef}
        onClick={(e) => {
          const hit = findNearestSystem(e.clientX, e.clientY);
          if (hit) onSelectSystem(hit);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          const hit = findNearestSystem(e.clientX, e.clientY);
          if (hit) onContextMenuSystem(hit, e.clientX, e.clientY);
        }}
        className="absolute inset-0 h-full w-full cursor-grab active:cursor-grabbing"
      />
      <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            const st = stateRef.current;
            if (!st) return;
            st.camera.position.set(0, 140, 220);
            st.controls.target.set(0, 0, 0);
            st.controls.update();
            st.needsRender = true;
          }}
          className="border border-eve-border bg-eve-panel/85 px-2.5 py-1 text-[11px] font-medium text-eve-text hover:border-eve-accent hover:text-eve-accent"
        >
          Reset View
        </button>
      </div>
      <div className="pointer-events-none absolute top-3 right-3 z-10 border border-eve-border bg-eve-panel/85 px-2.5 py-2 text-[10px] text-eve-muted">
        <div className="mb-1 font-semibold uppercase tracking-wider text-eve-accent">3D Controls</div>
        <div>LMB Drag: Rotate</div>
        <div>RMB Drag: Pan</div>
        <div>Scroll: Zoom</div>
        <div>Click: Select System</div>
        <div>Right-Click: System Menu</div>
      </div>
    </div>
  );
}
