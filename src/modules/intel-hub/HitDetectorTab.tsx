import { useEffect, useRef, useState } from 'react';
import { Monitor, Pin, Play, ShieldAlert, Square, Volume2, X } from 'lucide-react';
import { ConfirmModal } from '@/core/components/ConfirmModal';
import { EveIcon } from '@/core/components/EveIcon';
import { getGamelogsDir } from '@/core/utils/eveLogs';
import { useAccounts } from '@/core/contexts/AccountContext';
import { ALERT_SOUND_OPTIONS, isTtsSound, playAlertSound } from '@/core/utils/alertSounds';
import type { AlertSoundId } from '@shared/types/modules-data';

const SLOTS_KEY = 'eveLens:hitDetectorSlots';
const SOUND_KEY = 'eveLens:hitDetectorSound';
const VOL_KEY = 'eveLens:hitDetectorVolume';
export const PREVIEW_CFG_KEY = 'eveLens:hitDetectorPreviewByChar';
export const PINNED_KEY = 'eveLens:hitDetectorPinned';
export const AUTO_PROMOTE_KEY = 'eveLens:hitDetectorAutoPromote';
export const DISABLED_KEY = 'eveLens:hitDetectorDisabled';
export const PREVIEW_MUTED_KEY = 'eveLens:hitDetectorPreviewMuted';
export const SAVED_AREAS_KEY = 'eveLens:hitDetectorSavedAreasByChar';
export const MAX_LIVE_PREVIEWS = 4;

export interface SavedPreviewArea {
  id: string;
  name: string;
  description: string;
  x: number;
  y: number;
  w: number;
  h: number;
  sourceAspect?: number;
}

export interface PreviewCropConfig {
  mode: 'off' | 'full' | 'custom';
  x: number;
  y: number;
  w: number;
  h: number;
  sourceAspect?: number;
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

export function loadPreviewMutedIds(): number[] {
  try {
    const raw = localStorage.getItem(PREVIEW_MUTED_KEY);
    return raw ? (JSON.parse(raw) as number[]) : [];
  } catch {
    return [];
  }
}

export function useCharacterSystems(characterIds: number[], enabled: boolean): Record<number, string> {
  const [systems, setSystems] = useState<Record<number, string>>({});
  const idsKey = characterIds.join(',');

  useEffect(() => {
    if (!enabled || characterIds.length === 0) return;
    let cancelled = false;
    const fetchAll = async () => {
      const next: Record<number, string> = {};
      await Promise.all(
        characterIds.map(async (id) => {
          try {
            const loc = await window.eveLens.esi.request<{ solar_system_id?: number }>(
              `/characters/${id}/location/`,
              { characterId: id }
            );
            const sysId = loc?.solar_system_id;
            if (!sysId) return;
            const sys = await window.eveLens.esi.request<{ name?: string }>(
              `/universe/systems/${sysId}/`
            );
            if (sys?.name) next[id] = sys.name;
          } catch {
            // ignore
          }
        })
      );
      if (!cancelled && Object.keys(next).length > 0) {
        setSystems((prev) => ({ ...prev, ...next }));
      }
    };
    void fetchAll();
    const t = window.setInterval(() => void fetchAll(), 15000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [idsKey, enabled]);

  return systems;
}

type DwmSlotPayload = {
  key: string;
  characterName: string;
  rect: { left: number; top: number; right: number; bottom: number };
  crop?: { x: number; y: number; w: number; h: number };
};
const activeDwmSlots = new Map<string, DwmSlotPayload>();
let dwmFlushRaf = 0;
function scheduleDwmFlush() {
  if (dwmFlushRaf) return;
  dwmFlushRaf = requestAnimationFrame(() => {
    dwmFlushRaf = 0;
    void window.eveLens.hitDetector.dwmSync(Array.from(activeDwmSlots.values()));
  });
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
  const slotRef = useRef<HTMLDivElement | null>(null);
  const keyRef = useRef(`dwm-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    if (!enabled || config.mode === 'off') {
      activeDwmSlots.delete(keyRef.current);
      scheduleDwmFlush();
      return;
    }

    const updateRect = () => {
      const el = slotRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) {
        activeDwmSlots.delete(keyRef.current);
      } else {
        activeDwmSlots.set(keyRef.current, {
          key: keyRef.current,
          characterName,
          rect: {
            left: Math.round(r.left),
            top: Math.round(r.top),
            right: Math.round(r.right),
            bottom: Math.round(r.bottom)
          },
          crop: config.mode === 'custom' ? { x: config.x, y: config.y, w: config.w, h: config.h } : undefined
        });
      }
      scheduleDwmFlush();
    };

    const rafCheck = requestAnimationFrame(updateRect);
    const ro = new ResizeObserver(updateRect);
    if (slotRef.current) ro.observe(slotRef.current);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);

    return () => {
      cancelAnimationFrame(rafCheck);
      ro.disconnect();
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
      activeDwmSlots.delete(keyRef.current);
      scheduleDwmFlush();
    };
  }, [characterName, config.mode, config.x, config.y, config.w, config.h, config.sourceAspect, enabled]);

  if (!enabled || config.mode === 'off') return null;

  return (
    <div
      ref={slotRef}
      className={
        fillHeight
          ? 'mt-1.5 min-h-0 w-full flex-1 border border-eve-border bg-black/40'
          : 'mt-2 h-64 w-full border border-eve-border bg-black/40'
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
  const [previewMutedIds, setPreviewMutedIds] = useState<number[]>(() => loadPreviewMutedIds());
  const [cropPicker, setCropPicker] = useState<{ charId: number; img: string } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [dragBox, setDragBox] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [pendingBox, setPendingBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [areaName, setAreaName] = useState('');
  const [areaDesc, setAreaDesc] = useState('');
  const [confirmAction, setConfirmAction] = useState<
    | { kind: 'char'; charId: number; name: string }
    | { kind: 'area'; charId: number; areaId: string; name: string }
    | null
  >(null);
  const [savedAreasByChar, setSavedAreasByChar] = useState<Record<number, SavedPreviewArea[]>>(() => {
    try {
      const raw = localStorage.getItem(SAVED_AREAS_KEY);
      if (raw) return JSON.parse(raw) as Record<number, SavedPreviewArea[]>;
    } catch {
      // ignore
    }
    return {};
  });
  const saveAreasForChar = (charId: number, next: SavedPreviewArea[]) => {
    setSavedAreasByChar((prev) => {
      const updated = { ...prev, [charId]: next };
      localStorage.setItem(SAVED_AREAS_KEY, JSON.stringify(updated));
      return updated;
    });
  };
  const cropImgRef = useRef<HTMLImageElement | null>(null);
  const cropScrollRef = useRef<HTMLDivElement | null>(null);
  const dragBoxElRef = useRef<HTMLDivElement | null>(null);
  const dragCoordsRef = useRef<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const lastTtsAtRef = useRef<number>(0);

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

  useEffect(() => {
    localStorage.setItem(PREVIEW_MUTED_KEY, JSON.stringify(previewMutedIds));
  }, [previewMutedIds]);

  const togglePreviewMuted = (charId: number) => {
    setPreviewMutedIds((prev) =>
      prev.includes(charId) ? prev.filter((id) => id !== charId) : [...prev, charId]
    );
  };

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
        if (isTtsSound(soundId)) {
          const nowMs = Date.now();
          if (nowMs - lastTtsAtRef.current >= 7000) {
            lastTtsAtRef.current = nowMs;
            playAlertSound(soundId, volumePct, `${evt.characterName} hit by ${evt.attacker || 'unknown'}`);
          }
        } else {
          playAlertSound(soundId, volumePct);
        }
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
  const systemByChar = useCharacterSystems(
    selectedChars.filter((c) => !disabledIds.includes(c.characterId)).map((c) => c.characterId),
    selectedChars.length > 0
  );

  const availableToAdd = characters.filter((c) => !selectedIds.includes(c.characterId));

  return (
    <div className="flex h-full flex-col gap-3 overflow-y-auto p-4">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="h-4 w-4 text-rose-400" />
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-eve-text">
              Multibox Monitor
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
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            const img = await window.eveLens.hitDetector.captureClient(c.characterName);
                            if (img) {
                              setPendingBox(null);
                              setAreaName('');
                              setAreaDesc('');
                              setCropZoom(1);
                              setCropPicker({ charId: c.characterId, img });
                            }
                          }}
                          className="border border-eve-accent/60 bg-eve-accent-muted px-1.5 py-0.5 text-[10px] font-semibold text-eve-accent hover:bg-eve-accent/25"
                        >
                          Set Area
                        </button>
                        {(savedAreasByChar[c.characterId]?.length ?? 0) > 0 && (
                          <select
                            value=""
                            onChange={(e) => {
                              const area = (savedAreasByChar[c.characterId] ?? []).find((a) => a.id === e.target.value);
                              if (area) {
                                updateCharPreview(c.characterId, {
                                  mode: 'custom',
                                  x: area.x,
                                  y: area.y,
                                  w: area.w,
                                  h: area.h,
                                  sourceAspect: area.sourceAspect
                                });
                              }
                            }}
                            title="Apply a saved crop area for this character"
                            className="max-w-[120px] border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-text outline-none"
                          >
                            <option value="" disabled>
                              Saved Areas...
                            </option>
                            {(savedAreasByChar[c.characterId] ?? []).map((a) => (
                              <option key={a.id} value={a.id} title={a.description || a.name}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </>
                    )}
                    <div className="basis-full" />
                    {charCfg.mode !== 'off' && (
                      <button
                        type="button"
                        onClick={() => togglePreviewMuted(c.characterId)}
                        title="Turn this pilot's live preview ON or OFF without changing its Full/Crop setting"
                        className={`border px-1.5 py-0.5 text-[10px] font-semibold ${
                          !previewMutedIds.includes(c.characterId)
                            ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                            : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
                        }`}
                      >
                        {!previewMutedIds.includes(c.characterId) ? 'Preview: ON' : 'Preview: OFF'}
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
                    onClick={() =>
                      setConfirmAction({ kind: 'char', charId: c.characterId, name: c.characterName })
                    }
                    title="Remove from grid"
                    aria-label="Remove from grid"
                    className="text-eve-muted hover:text-eve-danger"
                  >
                    <X className="h-3 w-3" />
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
                      {systemByChar[c.characterId] && (
                        <div className="truncate text-[10px] text-eve-accent">
                          {systemByChar[c.characterId]}
                        </div>
                      )}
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
                    enabled={running && !isDisabled && !previewMutedIds.includes(c.characterId) && !cropPicker}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {cropPicker && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4">
          <div className="photon-panel flex max-w-[95vw] flex-col gap-3 p-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-eve-border pb-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-eve-accent">
                Click and drag over your Drone window (or desired region)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCropZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                  className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text hover:border-eve-accent"
                  title="Zoom out"
                >
                  -
                </button>
                <span className="num-mono w-10 text-center text-[11px] text-eve-accent">{cropZoom.toFixed(1)}x</span>
                <button
                  type="button"
                  onClick={() => setCropZoom((z) => Math.min(4, Number((z + 0.5).toFixed(1))))}
                  className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[11px] text-eve-text hover:border-eve-accent"
                  title="Zoom in"
                >
                  +
                </button>
                {cropZoom !== 1 && (
                  <button
                    type="button"
                    onClick={() => setCropZoom(1)}
                    className="border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] text-eve-muted hover:text-eve-text"
                  >
                    Reset
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCropPicker(null);
                    setDragBox(null);
                  }}
                  className="ml-2 text-xs text-eve-muted hover:text-eve-text"
                >
                  ✕
                </button>
              </div>
            </div>
            <div
              ref={cropScrollRef}
              className="max-h-[70vh] overflow-auto border border-eve-border bg-black"
              onWheel={(e) => {
                e.preventDefault();
                const scroller = cropScrollRef.current;
                const prevZoom = cropZoom;
                const nextZoom =
                  e.deltaY < 0
                    ? Math.min(4, Number((prevZoom + 0.25).toFixed(2)))
                    : Math.max(1, Number((prevZoom - 0.25).toFixed(2)));
                if (nextZoom === prevZoom) return;
                if (scroller) {
                  const rect = scroller.getBoundingClientRect();
                  const mx = e.clientX - rect.left;
                  const my = e.clientY - rect.top;
                  const ratio = nextZoom / prevZoom;
                  const nextLeft = (scroller.scrollLeft + mx) * ratio - mx;
                  const nextTop = (scroller.scrollTop + my) * ratio - my;
                  setCropZoom(nextZoom);
                  requestAnimationFrame(() => {
                    scroller.scrollLeft = nextLeft;
                    scroller.scrollTop = nextTop;
                  });
                } else {
                  setCropZoom(nextZoom);
                }
              }}
            >
              <div
                className="relative cursor-crosshair select-none"
                style={{ width: `${cropZoom * 100}%` }}
                onMouseDown={(e) => {
                  const rect = (cropImgRef.current ?? e.currentTarget).getBoundingClientRect();
                  const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                  const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                  setPendingBox(null);
                  dragCoordsRef.current = { x1: x, y1: y, x2: x, y2: y };
                  if (dragBoxElRef.current) {
                    dragBoxElRef.current.style.display = 'block';
                    dragBoxElRef.current.style.left = `${x}%`;
                    dragBoxElRef.current.style.top = `${y}%`;
                    dragBoxElRef.current.style.width = '0%';
                    dragBoxElRef.current.style.height = '0%';
                  }
                }}
                onMouseMove={(e) => {
                  const dc = dragCoordsRef.current;
                  if (!dc) return;
                  const rect = (cropImgRef.current ?? e.currentTarget).getBoundingClientRect();
                  const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
                  const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));
                  dc.x2 = x;
                  dc.y2 = y;
                  if (dragBoxElRef.current) {
                    dragBoxElRef.current.style.left = `${Math.min(dc.x1, dc.x2)}%`;
                    dragBoxElRef.current.style.top = `${Math.min(dc.y1, dc.y2)}%`;
                    dragBoxElRef.current.style.width = `${Math.abs(dc.x2 - dc.x1)}%`;
                    dragBoxElRef.current.style.height = `${Math.abs(dc.y2 - dc.y1)}%`;
                  }
                }}
                onMouseUp={() => {
                  const dc = dragCoordsRef.current;
                  if (!dc) return;
                  dragCoordsRef.current = null;
                  if (dragBoxElRef.current) dragBoxElRef.current.style.display = 'none';
                  const x = Number(Math.min(dc.x1, dc.x2).toFixed(2));
                  const y = Number(Math.min(dc.y1, dc.y2).toFixed(2));
                  const w = Math.max(1, Number(Math.abs(dc.x2 - dc.x1).toFixed(2)));
                  const h = Math.max(1, Number(Math.abs(dc.y2 - dc.y1).toFixed(2)));
                  setPendingBox({ x, y, w, h });
                }}
              >
                <img
                  ref={cropImgRef}
                  src={cropPicker.img}
                  alt="EVE Client"
                  draggable={false}
                  className="block w-full h-auto"
                />
                <div
                  ref={dragBoxElRef}
                  className="pointer-events-none absolute hidden border-2 border-emerald-400 bg-emerald-400/20"
                />
                {pendingBox && (
                  <div
                    className="pointer-events-none absolute border-2 border-emerald-400 bg-emerald-400/20"
                    style={{
                      left: `${pendingBox.x}%`,
                      top: `${pendingBox.y}%`,
                      width: `${pendingBox.w}%`,
                      height: `${pendingBox.h}%`
                    }}
                  />
                )}
              </div>
            </div>
            {pendingBox && (
              <div className="flex flex-wrap items-center gap-2 border-t border-eve-border pt-2 text-xs">
                <div
                  className="relative h-14 w-24 shrink-0 overflow-hidden border border-emerald-500/60 bg-black"
                  title="Preview of selected crop area"
                >
                  <div
                    className="h-full w-full bg-no-repeat"
                    style={{
                      backgroundImage: `url(${cropPicker.img})`,
                      backgroundSize: `${(100 / Math.max(1, pendingBox.w)) * 100}% ${(100 / Math.max(1, pendingBox.h)) * 100}%`,
                      backgroundPosition: `${pendingBox.w < 100 ? (pendingBox.x / (100 - pendingBox.w)) * 100 : 0}% ${pendingBox.h < 100 ? (pendingBox.y / (100 - pendingBox.h)) * 100 : 0}%`
                    }}
                  />
                </div>
                <input
                  type="text"
                  value={areaName}
                  onChange={(e) => setAreaName(e.target.value)}
                  placeholder="Area name (e.g. Drone Bay)"
                  className="w-44 border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
                <input
                  type="text"
                  value={areaDesc}
                  onChange={(e) => setAreaDesc(e.target.value)}
                  placeholder="Description (optional)"
                  className="min-w-[180px] flex-1 border border-eve-border bg-eve-bg px-2 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
                />
                <button
                  type="button"
                  disabled={!areaName.trim()}
                  onClick={() => {
                    const imgEl = cropImgRef.current;
                    const srcAspect =
                      imgEl && imgEl.naturalHeight > 0 ? imgEl.naturalWidth / imgEl.naturalHeight : 16 / 9;
                    const newArea: SavedPreviewArea = {
                      id: `${Date.now()}`,
                      name: areaName.trim(),
                      description: areaDesc.trim(),
                      ...pendingBox,
                      sourceAspect: srcAspect
                    };
                    const existing = savedAreasByChar[cropPicker.charId] ?? [];
                    saveAreasForChar(cropPicker.charId, [...existing, newArea]);
                    updateCharPreview(cropPicker.charId, { mode: 'custom', ...pendingBox, sourceAspect: srcAspect });
                    setCropPicker(null);
                    setPendingBox(null);
                  }}
                  className="border border-emerald-500/60 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40"
                >
                  Save &amp; Apply
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const imgEl = cropImgRef.current;
                    const srcAspect =
                      imgEl && imgEl.naturalHeight > 0 ? imgEl.naturalWidth / imgEl.naturalHeight : 16 / 9;
                    updateCharPreview(cropPicker.charId, { mode: 'custom', ...pendingBox, sourceAspect: srcAspect });
                    setCropPicker(null);
                    setPendingBox(null);
                  }}
                  className="border border-eve-accent/60 bg-eve-accent-muted px-2.5 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
                >
                  Apply Only
                </button>
              </div>
            )}
            {(savedAreasByChar[cropPicker.charId]?.length ?? 0) > 0 && (
              <div className="border-t border-eve-border pt-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-eve-muted">
                  Saved Areas
                </div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {(savedAreasByChar[cropPicker.charId] ?? []).map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center gap-1.5 border border-eve-border bg-eve-bg px-2 py-1 text-[11px]"
                      title={a.description || `${a.w}% × ${a.h}%`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          updateCharPreview(cropPicker.charId, {
                            mode: 'custom',
                            x: a.x,
                            y: a.y,
                            w: a.w,
                            h: a.h,
                            sourceAspect: a.sourceAspect
                          });
                          setCropPicker(null);
                          setPendingBox(null);
                        }}
                        className="text-left hover:text-eve-accent"
                      >
                        <span className="font-semibold text-eve-text">{a.name}</span>
                        {a.description && (
                          <span className="ml-1.5 text-[10px] text-eve-muted">({a.description})</span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmAction({
                            kind: 'area',
                            charId: cropPicker.charId,
                            areaId: a.id,
                            name: a.name
                          })
                        }
                        className="text-eve-muted hover:text-eve-danger"
                        title="Delete saved area"
                        aria-label="Delete saved area"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        open={confirmAction !== null}
        title={confirmAction?.kind === 'char' ? 'Remove Pilot From Grid' : 'Delete Saved Area'}
        message={
          confirmAction?.kind === 'char'
            ? `Remove ${confirmAction.name} from the Hit Detector grid?`
            : confirmAction
              ? `Delete saved crop area "${confirmAction.name}"?`
              : ''
        }
        confirmLabel={confirmAction?.kind === 'char' ? 'Remove' : 'Delete'}
        variant="danger"
        onConfirm={() => {
          if (!confirmAction) return;
          if (confirmAction.kind === 'char') {
            setSelectedIds((prev) => prev.filter((id) => id !== confirmAction.charId));
          } else {
            saveAreasForChar(
              confirmAction.charId,
              (savedAreasByChar[confirmAction.charId] ?? []).filter(
                (item) => item.id !== confirmAction.areaId
              )
            );
          }
          setConfirmAction(null);
        }}
        onCancel={() => setConfirmAction(null)}
      />
    </div>
  );
}
