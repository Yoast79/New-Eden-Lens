import { useEffect, useRef, useState } from 'react';
import { Monitor, Pin, Play, ShieldAlert, Square, Volume2 } from 'lucide-react';
import { EveIcon } from '@/core/components/EveIcon';
import { getGamelogsDir } from '@/core/utils/eveLogs';
import { useAccounts } from '@/core/contexts/AccountContext';
import { ALERT_SOUND_OPTIONS, playAlertSound } from '@/core/utils/alertSounds';
import type { AlertSoundId } from '@shared/types/modules-data';

const SLOTS_KEY = 'eveLens:hitDetectorSlots';
const SOUND_KEY = 'eveLens:hitDetectorSound';
const VOL_KEY = 'eveLens:hitDetectorVolume';
export const PREVIEW_CFG_KEY = 'eveLens:hitDetectorPreviewByChar';
export const PINNED_KEY = 'eveLens:hitDetectorPinned';
export const AUTO_PROMOTE_KEY = 'eveLens:hitDetectorAutoPromote';
export const DISABLED_KEY = 'eveLens:hitDetectorDisabled';
export const MAX_LIVE_PREVIEWS = 4;

export interface PreviewCropConfig {
  mode: 'off' | 'full' | 'custom';
  x: number;
  y: number;
  w: number;
  h: number;
}

export const DEFAULT_PREVIEW_CONFIG: PreviewCropConfig = {
  mode: 'off',
  x: 70,
  y: 55,
  w: 28,
  h: 35
};

export function loadPreviewConfigs(): Record<number, PreviewCropConfig> {
  try {
    const raw = localStorage.getItem(PREVIEW_CFG_KEY);
    if (raw) return JSON.parse(raw) as Record<number, PreviewCropConfig>;
  } catch {
    // ignore
  }
  return {};
}

export function loadPinnedIds(): number[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

export function loadAutoPromote(): boolean {
  try {
    const raw = localStorage.getItem(AUTO_PROMOTE_KEY);
    return raw === null ? true : raw === 'true';
  } catch {
    return true;
  }
}

export function loadDisabledIds(): number[] {
  try {
    const raw = localStorage.getItem(DISABLED_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

export function ClientPreviewCanvas({
  characterName,
  config,
  enabled,
  fillHeight = false
}: {
  characterName: string;
  config: PreviewCropConfig;
  enabled: boolean;
  fillHeight?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled || config.mode === 'off') return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let retryTimer = 0;
    let video: HTMLVideoElement | null = null;
    let lastDraw = 0;

    const cleanupStream = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      if (video) {
        video.srcObject = null;
        video = null;
      }
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
      }
    };

    const startStream = async () => {
      cleanupStream();
      try {
        const sourceId = await window.eveLens.hitDetector.getSourceId(characterName);
        if (cancelled) return;
        if (!sourceId) {
          retryTimer = window.setTimeout(() => void startStream(), 3000);
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            mandatory: {
              chromeMediaSource: 'desktop',
              chromeMediaSourceId: sourceId,
              maxWidth: 5760,
              maxHeight: 2160,
              maxFrameRate: 24
            }
          } as unknown as MediaTrackConstraints
        });
        if (cancelled) {
          cleanupStream();
          return;
        }
        const track = stream.getVideoTracks()[0];
        if (track) {
          track.onended = () => {
            if (!cancelled) {
              retryTimer = window.setTimeout(() => void startStream(), 2000);
            }
          };
        }
        video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.srcObject = stream;
        await video.play();
        if (cancelled) {
          cleanupStream();
          return;
        }

        const renderLoop = (now: number) => {
          if (cancelled) return;
          rafId = requestAnimationFrame(renderLoop);
          if (now - lastDraw < 42) return; // ~24 FPS cap
          lastDraw = now;
          if (!video || !canvasRef.current || video.readyState < 2) return;
          const vw = video.videoWidth;
          const vh = video.videoHeight;
          if (vw <= 0 || vh <= 0) return;
          const ctx = canvasRef.current.getContext('2d');
          if (!ctx) return;
          const cw = canvasRef.current.width;
          const ch = canvasRef.current.height;
          const crop =
            config.mode === 'full' ? { x: 0, y: 0, w: 100, h: 100 } : config;
          const sx = Math.max(0, Math.min(vw - 1, (crop.x / 100) * vw));
          const sy = Math.max(0, Math.min(vh - 1, (crop.y / 100) * vh));
          const sw = Math.max(10, Math.min(vw - sx, (crop.w / 100) * vw));
          const sh = Math.max(10, Math.min(vh - sy, (crop.h / 100) * vh));
          ctx.clearRect(0, 0, cw, ch);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(video, sx, sy, sw, sh, 0, 0, cw, ch);
        };
        rafId = requestAnimationFrame(renderLoop);
      } catch {
        if (!cancelled) {
          retryTimer = window.setTimeout(() => void startStream(), 3000);
        }
      }
    };

    void startStream();
    return () => {
      cancelled = true;
      if (retryTimer) window.clearTimeout(retryTimer);
      cleanupStream();
    };
  }, [characterName, config, enabled]);

  if (!enabled || config.mode === 'off') return null;
  return (
    <canvas
      ref={canvasRef}
      width={640}
      height={360}
      className={
        fillHeight
          ? 'mt-1.5 min-h-0 w-full flex-1 border border-eve-border bg-black object-contain'
          : 'mt-2 w-full border border-eve-border bg-black object-contain'
      }
    />
  );
}

interface HitInfo {
  characterName: string;
  damage: number;
  attacker: string;
  quality: string;
  timestamp: number;
}

export function HitDetectorTab() {
  const { characters } = useAccounts();
  const [selectedIds, setSelectedIds] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(SLOTS_KEY);
      return raw ? (JSON.parse(raw) as number[]) : [];
    } catch {
      return [];
    }
  });
  const [running, setRunning] = useState(false);
  const [soundId, setSoundId] = useState<AlertSoundId>(
    () => (localStorage.getItem(SOUND_KEY) as AlertSoundId) || 'chime'
  );
  const [volumePct, setVolumePct] = useState<number>(() => {
    const n = Number(localStorage.getItem(VOL_KEY));
    return Number.isFinite(n) && n >= 0 ? n : 65;
  });
  const [hitsByChar, setHitsByChar] = useState<Record<string, HitInfo>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [previewByChar, setPreviewByChar] = useState<Record<number, PreviewCropConfig>>(() =>
    loadPreviewConfigs()
  );
  const [pinnedIds, setPinnedIds] = useState<number[]>(() => loadPinnedIds());
  const [autoPromote, setAutoPromote] = useState<boolean>(() => loadAutoPromote());
  const [disabledIds, setDisabledIds] = useState<number[]>(() => loadDisabledIds());
  const [cropPicker, setCropPicker] = useState<{ charId: number; img: string } | null>(null);
  const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const cropImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    localStorage.setItem(PREVIEW_CFG_KEY, JSON.stringify(previewByChar));
    window.dispatchEvent(new Event('nel:hit-detector-preview'));
  }, [previewByChar]);

  useEffect(() => {
    localStorage.setItem(PINNED_KEY, JSON.stringify(pinnedIds));
    window.dispatchEvent(new Event('nel:hit-detector-pinned'));
  }, [pinnedIds]);

  useEffect(() => {
    localStorage.setItem(AUTO_PROMOTE_KEY, String(autoPromote));
    window.dispatchEvent(new Event('nel:hit-detector-autopromote'));
  }, [autoPromote]);

  useEffect(() => {
    localStorage.setItem(DISABLED_KEY, JSON.stringify(disabledIds));
    window.dispatchEvent(new Event('nel:hit-detector-disabled'));
  }, [disabledIds]);

  const toggleEnabled = (charId: number) => {
    setDisabledIds((prev) =>
      prev.includes(charId) ? prev.filter((id) => id !== charId) : [...prev, charId]
    );
  };

  const togglePin = (charId: number) => {
    setPinnedIds((prev) => {
      if (prev.includes(charId)) return prev.filter((id) => id !== charId);
      if (prev.length >= MAX_LIVE_PREVIEWS) return prev;
      return [...prev, charId];
    });
  };

  const getCharPreview = (charId: number): PreviewCropConfig =>
    previewByChar[charId] ?? DEFAULT_PREVIEW_CONFIG;

  const updateCharPreview = (charId: number, patch: Partial<PreviewCropConfig>) => {
    setPreviewByChar((prev) => ({
      ...prev,
      [charId]: { ...(prev[charId] ?? DEFAULT_PREVIEW_CONFIG), ...patch }
    }));
  };

  useEffect(() => {
    localStorage.setItem(SLOTS_KEY, JSON.stringify(selectedIds));
    window.dispatchEvent(new Event('nel:hit-detector-slots'));
  }, [selectedIds]);

  useEffect(() => {
    localStorage.setItem(SOUND_KEY, soundId);
  }, [soundId]);

  useEffect(() => {
    localStorage.setItem(VOL_KEY, String(volumePct));
  }, [volumePct]);

  useEffect(() => {
    void window.eveLens.hitDetector.getStatus().then((st) => {
      setRunning(st.running);
      setHitsByChar(st.hits ?? {});
    });
    const unsub = window.eveLens.hitDetector.onHit((evt) => {
      const key = evt.characterName.toLowerCase();
      setHitsByChar((prev) => ({ ...prev, [key]: evt }));
      if (soundId !== 'none') {
        playAlertSound(soundId, volumePct);
      }
    });
    const onRunningEvent = (e: Event) => {
      const next = (e as CustomEvent<boolean>).detail;
      setRunning(next);
    };
    const onStorageRunning = (e: StorageEvent) => {
      if (e.key === 'eveLens:hitDetectorRunning' && e.newValue !== null) {
        setRunning(e.newValue === 'true');
      }
    };
    window.addEventListener('nel:hit-detector-running', onRunningEvent);
    window.addEventListener('storage', onStorageRunning);
    const t = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => {
      unsub();
      window.removeEventListener('nel:hit-detector-running', onRunningEvent);
      window.removeEventListener('storage', onStorageRunning);
      window.clearInterval(t);
    };
  }, [soundId, volumePct]);

  const toggleRun = async () => {
    const res = running
      ? await window.eveLens.hitDetector.stop()
      : await window.eveLens.hitDetector.start(getGamelogsDir());
    setRunning(res.running);
    localStorage.setItem('eveLens:hitDetectorRunning', String(res.running));
    window.dispatchEvent(new CustomEvent('nel:hit-detector-running', { detail: res.running }));
  };

  const selectedChars = selectedIds
    .map((id) => characters.find((c) => c.characterId === id))
    .filter((c): c is NonNullable<typeof c> => Boolean(c));

  const availableToAdd = characters.filter((c) => !selectedIds.includes(c.characterId));

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-rose-400" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-eve-text">
              Multibox Hit Detector
            </div>
            <div className="text-[11px] text-eve-muted">
              Flashes red when incoming hits are logged. Click any pilot tile to switch to their EVE client.
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {availableToAdd.length > 0 && (
            <select
              value=""
              onChange={(e) => {
                if (!e.target.value) return;
                setSelectedIds((prev) => [...prev, Number(e.target.value)]);
              }}
              className="border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text"
            >
              <option value="">+ Add Pilot to Grid...</option>
              {availableToAdd.map((c) => (
                <option key={c.characterId} value={c.characterId}>
                  {c.characterName}
                </option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2 py-1 text-xs">
            <Volume2 className="h-3.5 w-3.5 text-eve-accent" />
            <select
              value={soundId}
              onChange={(e) => {
                const next = e.target.value as AlertSoundId;
                setSoundId(next);
                if (next !== 'none') playAlertSound(next, volumePct);
              }}
              className="bg-transparent text-xs text-eve-text outline-none"
            >
              {ALERT_SOUND_OPTIONS.map((o) => (
                <option key={o.id} value={o.id} className="bg-eve-panel">
                  {o.label}
                </option>
              ))}
            </select>
            <input
              type="range"
              min={0}
              max={100}
              value={volumePct}
              onChange={(e) => setVolumePct(Number(e.target.value))}
              className="w-16 accent-[var(--eve-accent)]"
            />
          </div>

          <button
            type="button"
            onClick={() => setAutoPromote((v) => !v)}
            title="When enabled, any non-previewed pilot taking damage is automatically promoted into one of the 4 live preview slots in the overlay."
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-medium ${
              autoPromote
                ? 'border-eve-accent/60 bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            Auto-Promote on Hit: {autoPromote ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => void toggleRun()}
            className={`inline-flex items-center gap-1.5 border px-3 py-1 text-xs font-semibold ${
              running
                ? 'border-rose-500/60 bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
            }`}
          >
            {running ? <Square className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {running ? 'Stop Detecting' : 'Start Detecting'}
          </button>
        </div>
      </div>

      {selectedChars.length === 0 ? (
        <div className="photon-panel flex flex-1 items-center justify-center p-8 text-xs text-eve-muted">
          Select one or more characters above to monitor them in the Hit Detector grid (also shown on the Overlay).
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {selectedChars.map((c) => {
            const hit = hitsByChar[c.characterName.toLowerCase()];
            const isDisabled = disabledIds.includes(c.characterId);
            const isFlashing = Boolean(!isDisabled && hit && nowMs - hit.timestamp < 5000);
            const charCfg = getCharPreview(c.characterId);
            return (
              <div
                key={c.characterId}
                className={`relative border-2 p-3 transition-all ${
                  isDisabled
                    ? 'border-eve-border bg-eve-panel opacity-55'
                    : isFlashing
                      ? 'animate-pulse border-rose-500 bg-rose-500/25 shadow-[0_0_16px_rgba(244,63,94,0.65)]'
                      : 'border-eve-border-strong bg-eve-panel hover:border-eve-accent'
                }`}
              >
                <div className="mb-2 flex items-center justify-between gap-1.5 border-b border-eve-border/60 pb-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => toggleEnabled(c.characterId)}
                      title={isDisabled ? 'Turn character ON for detection & overlay' : 'Turn character OFF'}
                      className={`border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        isDisabled
                          ? 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                          : 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      }`}
                    >
                      {isDisabled ? 'OFF' : 'ON'}
                    </button>
                    <select
                      value={charCfg.mode}
                      onChange={(e) => {
                        const nextMode = e.target.value as PreviewCropConfig['mode'];
                        updateCharPreview(c.characterId, { mode: nextMode });
                      }}
                      className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text outline-none"
                    >
                      <option value="off">Preview: Off</option>
                      <option value="full">Preview: Full</option>
                      <option value="custom">Preview: Crop</option>
                    </select>
                    {charCfg.mode === 'custom' && (
                      <button
                        type="button"
                        onClick={async () => {
                          const img = await window.eveLens.hitDetector.captureClient(c.characterName);
                          if (img) setCropPicker({ charId: c.characterId, img });
                        }}
                        className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                      >
                        Set Area
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => togglePin(c.characterId)}
                      disabled={!pinnedIds.includes(c.characterId) && pinnedIds.length >= MAX_LIVE_PREVIEWS}
                      title={
                        pinnedIds.includes(c.characterId)
                          ? 'Unpin from overlay live preview'
                          : pinnedIds.length >= MAX_LIVE_PREVIEWS
                            ? `Max ${MAX_LIVE_PREVIEWS} live previews can be pinned`
                            : 'Pin to overlay live preview (max 4)'
                      }
                      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-[10px] font-semibold ${
                        pinnedIds.includes(c.characterId)
                          ? 'border-amber-400/70 bg-amber-500/20 text-amber-300'
                          : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text disabled:opacity-40'
                      }`}
                    >
                      <Pin className="h-2.5 w-2.5" />
                      {pinnedIds.includes(c.characterId) ? 'Pinned' : 'Pin'}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedIds((prev) => prev.filter((id) => id !== c.characterId))}
                    title="Remove from grid"
                    className="text-xs text-eve-muted hover:text-eve-danger"
                  >
                    ×
                  </button>
                </div>
                <div
                  onClick={() => void window.eveLens.hitDetector.focusClient(c.characterName)}
                  title={`Click to switch to EVE - ${c.characterName}`}
                  className="cursor-pointer"
                >
                  <div className="flex items-center gap-2.5">
                    <EveIcon
                      path={`characters/${c.characterId}/portrait?size=64`}
                      size={36}
                      alt={c.characterName}
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-eve-text">{c.characterName}</div>
                      {isFlashing && hit ? (
                        <div className="mt-0.5 truncate text-[10px] text-rose-300">
                          -{hit.damage} ({hit.quality}) · {hit.attacker}
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[10px] text-eve-muted">
                          {running ? 'Watching...' : 'Idle (click to focus client)'}
                        </div>
                      )}
                    </div>
                  </div>
                  <ClientPreviewCanvas
                    characterName={c.characterName}
                    config={charCfg}
                    enabled={running && !isDisabled}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {cropPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4">
          <div className="photon-panel flex max-w-[95vw] flex-col gap-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                Click and drag over your Drone window (or desired region)
              </span>
              <button
                type="button"
                onClick={() => {
                  setCropPicker(null);
                  setDragBox(null);
                }}
                className="text-xs text-eve-muted hover:text-eve-text"
              >
                ✕
              </button>
            </div>
            <div
              className="relative cursor-crosshair select-none overflow-hidden border border-eve-border bg-black"
              onMouseDown={(e) => {
                const rect = (cropImgRef.current ?? e.currentTarget).getBoundingClientRect();
                const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                setDragBox({ x1: x, y1: y, x2: x, y2: y });
              }}
              onMouseMove={(e) => {
                if (!dragBox) return;
                const rect = (cropImgRef.current ?? e.currentTarget).getBoundingClientRect();
                const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                setDragBox((prev) => (prev ? { ...prev, x2: x, y2: y } : null));
              }}
              onMouseUp={() => {
                if (!dragBox) return;
                const x = Number(Math.min(dragBox.x1, dragBox.x2).toFixed(2));
                const y = Number(Math.min(dragBox.y1, dragBox.y2).toFixed(2));
                const w = Math.max(1, Number(Math.abs(dragBox.x2 - dragBox.x1).toFixed(2)));
                const h = Math.max(1, Number(Math.abs(dragBox.y2 - dragBox.y1).toFixed(2)));
                updateCharPreview(cropPicker.charId, { mode: 'custom', x, y, w, h });
                setCropPicker(null);
                setDragBox(null);
              }}
            >
              <img
                ref={cropImgRef}
                src={cropPicker.img}
                alt="EVE Client"
                draggable={false}
                className="block max-h-[82vh] max-w-full w-auto"
              />
              {dragBox && (
                <div
                  className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/20"
                  style={{
                    left: `${Math.min(dragBox.x1, dragBox.x2)}%`,
                    top: `${Math.min(dragBox.y1, dragBox.y2)}%`,
                    width: `${Math.abs(dragBox.x2 - dragBox.x1)}%`,
                    height: `${Math.abs(dragBox.y2 - dragBox.y1)}%`
                  }}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
