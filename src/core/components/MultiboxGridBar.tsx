import { useEffect, useRef, useState } from 'react';
import { Plus, RefreshCw, Users, X } from 'lucide-react';
import { useAccounts } from '@/core/contexts/AccountContext';

interface MultiboxGridBarProps {
  storageKey: string;
  activeCharacterId: number | null;
  modeLabel: string;
  hideToggle?: boolean;
  isRunning?: boolean;
  onAppraiseLoot?: (text: string) => Promise<number>;
  onAddLoot?: (charId: number | null, isk: number) => void;
  onAdjustRuns?: (charId: number | null, delta: number) => void;
  slotStats?: Record<
    number,
    {
      net?: string;
      rate?: string;
      hoursToPlex?: string;
      bounties?: string;
      missions?: string;
      lp?: string;
      loot?: string;
      runs?: string;
      maxHit?: string;
      maxTaken?: string;
      kills?: string;
      jumps?: string;
      effectiveRate?: string;
      holdFill?: string;
      rawIskHr?: string;
      compIskHr?: string;
      ores?: Array<{ typeName: string; volumeM3: number; quantity: number }>;
      primary?: string;
      secondary?: string;
    }
  >;
}

interface MultiboxState {
  enabled: boolean;
  slots: Array<number | null>;
}

export function MultiboxGridBar({ storageKey, activeCharacterId, modeLabel, hideToggle, isRunning, onAppraiseLoot, onAddLoot, onAdjustRuns, slotStats }: MultiboxGridBarProps) {
  const { characters } = useAccounts();
  const [lootTexts, setLootTexts] = useState<Record<number, string>>({});
  const [lootEstimates, setLootEstimates] = useState<Record<number, number>>({});
  const [lootAdded, setLootAdded] = useState<Record<number, number>>({});
  const [appraising, setAppraising] = useState<Record<number, boolean>>({});
  const [slotHulls, setSlotHulls] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningPilotHulls') || '{}');
    } catch {
      return {};
    }
  });
  const [slotBoosts, setSlotBoosts] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(localStorage.getItem('eveLens:miningPilotBoosts') || '{}');
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:miningPilotHulls', JSON.stringify(slotHulls));
    } catch {
      // ignore
    }
  }, [slotHulls]);

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:miningPilotBoosts', JSON.stringify(slotBoosts));
    } catch {
      // ignore
    }
  }, [slotBoosts]);
  const appraiseTimersRef = useRef<Record<number, number>>({});

  useEffect(() => {
    if (slotStats && Object.keys(slotStats).length === 0) {
      setLootAdded({});
    }
  }, [slotStats]);
  const [state, setState] = useState<MultiboxState>(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<MultiboxState>;
        if (typeof parsed.enabled === 'boolean' && Array.isArray(parsed.slots)) {
          return { enabled: parsed.enabled, slots: parsed.slots };
        }
      }
    } catch {
      // ignore
    }
    return { enabled: false, slots: [activeCharacterId ?? null, null] };
  });

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [storageKey, state]);

  useEffect(() => {
    const onSync = (e: Event) => {
      const detail = (e as CustomEvent<{ key: string; enabled: boolean }>).detail;
      if (detail?.key === storageKey) {
        setState((s) => ({ ...s, enabled: detail.enabled }));
      }
    };
    window.addEventListener('nel:multibox-sync', onSync);
    return () => window.removeEventListener('nel:multibox-sync', onSync);
  }, [storageKey]);

  if (hideToggle && !state.enabled) return null;

  const setCount = (count: number) => {
    const clamped = Math.max(1, Math.min(12, count));
    setState((prev) => {
      const next = [...prev.slots];
      while (next.length < clamped) next.push(null);
      return { ...prev, slots: next.slice(0, clamped) };
    });
  };

  return (
    <div className="border-b border-eve-border bg-eve-panel/50 px-4 py-2">
      <div className="flex flex-wrap items-center gap-2">
        {!hideToggle && (
          <button
            type="button"
            onClick={() => setState((s) => ({ ...s, enabled: !s.enabled }))}
            className={`inline-flex items-center gap-1.5 border px-2.5 py-1 text-xs font-semibold ${
              state.enabled
                ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
                : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Multibox {state.enabled ? 'On' : 'Off'}
          </button>
        )}

        {state.enabled && (
          <>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-eve-muted">
              <span>Characters:</span>
              <input
                type="number"
                min={1}
                max={12}
                value={state.slots.length}
                onChange={(e) => setCount(Number(e.target.value) || 1)}
                className="w-14 border border-eve-border bg-eve-bg px-2 py-0.5 text-xs text-eve-text"
              />
            </label>
            <button
              type="button"
              onClick={() => setCount(state.slots.length + 1)}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-text hover:border-eve-accent hover:text-eve-accent"
            >
              <Plus className="h-3 w-3" />
              Add Character
            </button>
          </>
        )}
      </div>

      {state.enabled && (
        <div
          className={`mt-2 grid gap-2 ${
            state.slots.length <= 4
              ? 'grid-cols-1 md:grid-cols-2'
              : state.slots.length <= 9
                ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4'
          }`}
        >
          {state.slots.map((charId, idx) => {
            const char = characters.find((c) => c.characterId === charId);
            const st = char ? slotStats?.[char.characterId] : undefined;
            return (
              <div
                key={`mb-slot-${idx}`}
                className="flex flex-col gap-2 border border-eve-border bg-eve-bg p-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase text-eve-muted">
                    {modeLabel} #{idx + 1}
                  </span>
                  {state.slots.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setState((prev) => ({
                          ...prev,
                          slots: prev.slots.filter((_, i) => i !== idx)
                        }))
                      }
                      className="text-eve-muted hover:text-rose-400"
                      title="Remove slot"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <select
                    value={charId ? String(charId) : ''}
                    disabled={Boolean(isRunning)}
                    onChange={(e) => {
                      const val = e.target.value ? Number(e.target.value) : null;
                      setState((prev) => ({
                        ...prev,
                        slots: prev.slots.map((s, i) => (i === idx ? val : s))
                      }));
                    }}
                    className="min-w-0 flex-1 border border-eve-border bg-eve-panel px-2 py-1 text-xs text-eve-text disabled:opacity-60"
                  >
                    <option value="">Select character...</option>
                    {characters.map((c) => (
                      <option key={c.characterId} value={c.characterId}>
                        {c.characterName}
                      </option>
                    ))}
                  </select>
                  {modeLabel === 'Miner' && (() => {
                    const shipKey = charId ? `char:${charId}` : `slot:${idx}`;
                    const hullName = slotHulls[shipKey] ?? 'Hulk';
                    const boostName = slotBoosts[shipKey] ?? 'No Boost';
                    const HULL_STATS: Record<string, { m3Min: number; hold: number }> = {
                      Hulk: { m3Min: 1850, hold: 11500 },
                      Mackinaw: { m3Min: 1450, hold: 44000 },
                      Skiff: { m3Min: 1380, hold: 18500 },
                      Covetor: { m3Min: 1400, hold: 9000 },
                      Retriever: { m3Min: 1100, hold: 27500 },
                      Procurer: { m3Min: 1050, hold: 15000 },
                      Venture: { m3Min: 360, hold: 5000 },
                      Prospect: { m3Min: 480, hold: 10000 },
                      Endurance: { m3Min: 580, hold: 15000 },
                      Perseverance: { m3Min: 820, hold: 28000 },
                      Porpoise: { m3Min: 600, hold: 62500 },
                      Orca: { m3Min: 900, hold: 187500 },
                      Rorqual: { m3Min: 4500, hold: 300000 }
                    };
                    const BOOST_MULT: Record<string, number> = {
                      'No Boost': 1.0,
                      'Porpoise Boost': 1.25,
                      'Orca Boost': 1.38,
                      'Rorqual Boost': 1.55
                    };
                    const hs = HULL_STATS[hullName] ?? HULL_STATS.Hulk;
                    const mult = BOOST_MULT[boostName] ?? 1.0;
                    const effM3Min = hs.m3Min * mult;
                    const effM3Hr = Math.round(effM3Min * 60);
                    const fillMin = (hs.hold / effM3Min).toFixed(1);
                    return (
                      <div className="shrink-0 border border-eve-border/60 bg-eve-panel/60 px-2 py-0.5 text-right text-[9px]">
                        <div className="uppercase text-eve-muted">Effective Rate</div>
                        <div className="font-mono font-bold text-eve-accent">{effM3Hr.toLocaleString()} m³/hr</div>
                        <div className="text-eve-muted">Fills {hullName} ({hs.hold.toLocaleString()} m³) every {fillMin} min</div>
                      </div>
                    );
                  })()}
                </div>

                {modeLabel === 'Miner' ? (
                  <>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <select
                        value={slotHulls[charId ? `char:${charId}` : `slot:${idx}`] ?? 'Hulk'}
                        onChange={(e) => {
                          const key = charId ? `char:${charId}` : `slot:${idx}`;
                          setSlotHulls((prev) => ({ ...prev, [key]: e.target.value }));
                        }}
                        className="border border-eve-border bg-eve-panel px-1.5 py-1 text-[10px] text-eve-text"
                      >
                        {['Hulk', 'Mackinaw', 'Skiff', 'Covetor', 'Retriever', 'Procurer', 'Venture', 'Prospect', 'Endurance', 'Perseverance', 'Porpoise', 'Orca', 'Rorqual'].map((h) => (
                          <option key={h} value={h}>{h}</option>
                        ))}
                      </select>
                      <select
                        value={slotBoosts[charId ? `char:${charId}` : `slot:${idx}`] ?? 'No Boost'}
                        onChange={(e) => {
                          const key = charId ? `char:${charId}` : `slot:${idx}`;
                          setSlotBoosts((prev) => ({ ...prev, [key]: e.target.value }));
                        }}
                        className="border border-eve-border bg-eve-panel px-1.5 py-1 text-[10px] text-eve-text"
                      >
                        {['No Boost', 'Porpoise Boost', 'Orca Boost', 'Rorqual Boost'].map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Mined</div>
                        <div className="font-mono font-bold text-eve-text">{st?.bounties ?? '0 m³'} ({st?.runs ?? '0'} units)</div>
                      </div>
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Mined / HR</div>
                        <div className="font-mono font-bold text-emerald-300">{st?.rate ?? '0 m³/hr'}</div>
                      </div>
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Est ISK (Uncompressed)</div>
                        <div className="font-mono font-bold text-eve-text">{st?.loot ?? '0.00 ISK'}</div>
                      </div>
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Est ISK (Compressed)</div>
                        <div className="font-mono font-bold text-eve-accent">{st?.missions ?? '0.00 ISK'}</div>
                      </div>
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Est ISK/HR (Uncompressed)</div>
                        <div className="font-mono font-bold text-eve-text">{st?.rawIskHr ?? '0 ISK/hr'}</div>
                      </div>
                      <div className="border border-eve-border/60 bg-eve-panel/60 p-1.5">
                        <div className="text-[9px] uppercase text-eve-muted">Est ISK/HR (Compressed)</div>
                        <div className="font-mono font-bold text-eve-accent">{st?.compIskHr ?? '0 ISK/hr'}</div>
                      </div>
                    </div>
                    <div className="border-t border-eve-border/60 pt-1.5 text-[10px]">
                      <div className="mb-1 text-[9px] font-semibold uppercase text-eve-muted">Resources Mined</div>
                      {st?.ores && st.ores.length > 0 ? (
                        <div className="max-h-24 space-y-0.5 overflow-y-auto">
                          {st.ores.map((o) => (
                            <div key={o.typeName} className="flex items-center justify-between gap-2">
                              <span className="truncate text-eve-text">{o.typeName}</span>
                              <span className="num-mono shrink-0 text-emerald-300">
                                {o.volumeM3.toLocaleString()} m³ ({o.quantity.toLocaleString()} units)
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-[10px] text-eve-muted">No ore mined yet.</div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-4 gap-1 text-[10px]">
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">{modeLabel === 'Miner' ? 'EST. ISK' : 'NET ISK'}</div>
                    <div className="font-mono font-bold text-eve-text">{st?.net ?? st?.primary ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">ISK / HR</div>
                    <div className="font-mono font-bold text-eve-accent">{st?.rate ?? st?.secondary ?? '0/hr'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">HRS TO 500 PLEX</div>
                    <div className="font-mono font-bold text-eve-muted">{st?.hoursToPlex ?? '-'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">{modeLabel === 'Miner' ? 'VOLUME M³' : 'BOUNTIES'}</div>
                    <div className="font-mono font-bold text-emerald-300">{st?.bounties ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">MISSIONS</div>
                    <div className="font-mono font-bold text-eve-text">{st?.missions ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">LP EARNED</div>
                    <div className="font-mono font-bold text-amber-300">{st?.lp ?? '0 LP'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">LOOT BOX</div>
                    <div className="font-mono font-bold text-sky-300">{st?.loot ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="flex items-center justify-between">
                      <span className="truncate text-[9px] text-eve-muted">{modeLabel === 'Miner' ? 'M³ / MIN' : 'RUNS / SITES'}</span>
                      {onAdjustRuns && (
                        <span className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onAdjustRuns(charId ?? activeCharacterId, 1)}
                            className="border border-eve-border bg-eve-bg px-2 py-0.5 text-xs font-bold text-eve-accent hover:bg-eve-accent-muted"
                          >
                            +
                          </button>
                          <button
                            type="button"
                            onClick={() => onAdjustRuns(charId ?? activeCharacterId, -1)}
                            className="border border-eve-border bg-eve-bg px-2 py-0.5 text-xs font-bold text-eve-muted hover:text-eve-text"
                          >
                            -
                          </button>
                        </span>
                      )}
                    </div>
                    <div className="font-mono font-bold text-sky-300">{st?.runs ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">MAX HIT</div>
                    <div className="font-mono font-bold text-emerald-300">{st?.maxHit ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">MAX TAKEN</div>
                    <div className="font-mono font-bold text-rose-300">{st?.maxTaken ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">KILLS</div>
                    <div className="font-mono font-bold text-eve-accent">{st?.kills ?? '0'}</div>
                  </div>
                  <div className="border border-eve-border/60 bg-eve-panel/60 p-1">
                    <div className="truncate text-[9px] text-eve-muted">JUMPS</div>
                    <div className="font-mono font-bold text-eve-text">{st?.jumps ?? '0'}</div>
                  </div>
                </div>
                )}

                {modeLabel !== 'Miner' && (
                  <div className="border-t border-eve-border/50 pt-1.5">
                    <div className="mb-1 flex items-center justify-between text-[9px] font-semibold uppercase text-eve-muted">
                      <span>Loot Box (Paste Cargo)</span>
                      {lootAdded[idx] ? (
                        <span className="text-emerald-400">Added: {lootAdded[idx].toLocaleString()} ISK</span>
                      ) : null}
                    </div>
                    <textarea
                      rows={2}
                      value={lootTexts[idx] ?? ''}
                      onChange={(e) => {
                        const text = e.target.value;
                        setLootTexts((prev) => ({ ...prev, [idx]: text }));
                        if (appraiseTimersRef.current[idx]) {
                          window.clearTimeout(appraiseTimersRef.current[idx]);
                        }
                        if (!text.trim()) {
                          setLootEstimates((prev) => ({ ...prev, [idx]: 0 }));
                          setAppraising((prev) => ({ ...prev, [idx]: false }));
                          return;
                        }
                        if (onAppraiseLoot) {
                          setAppraising((prev) => ({ ...prev, [idx]: true }));
                          appraiseTimersRef.current[idx] = window.setTimeout(async () => {
                            try {
                              const total = await onAppraiseLoot(text);
                              setLootEstimates((prev) => ({ ...prev, [idx]: total }));
                            } catch {
                              // ignore
                            } finally {
                              setAppraising((prev) => ({ ...prev, [idx]: false }));
                            }
                          }, 350);
                        }
                      }}
                      placeholder="Paste cargo items here (Ctrl+C from EVE)..."
                      className="w-full resize-none border border-eve-border bg-eve-panel p-1.5 text-[10px] text-eve-text placeholder:text-eve-muted outline-none focus:border-eve-accent"
                    />
                    <div className="mt-1 flex items-center justify-between text-[10px]">
                      <span className="inline-flex items-center gap-1 text-eve-muted">
                        {appraising[idx] ? (
                          <>
                            <RefreshCw className="h-3 w-3 animate-spin text-eve-accent" />
                            <span className="text-eve-accent">Appraising...</span>
                          </>
                        ) : (
                          <>
                            Est: <strong className="text-sky-300">{(lootEstimates[idx] ?? 0).toLocaleString()} ISK</strong>
                          </>
                        )}
                      </span>
                      <button
                        type="button"
                        disabled={!((lootEstimates[idx] ?? 0) > 0)}
                        onClick={() => {
                          const est = lootEstimates[idx] ?? 0;
                          if (est <= 0) return;
                          setLootAdded((prev) => ({ ...prev, [idx]: (prev[idx] ?? 0) + est }));
                          onAddLoot?.(charId ?? activeCharacterId, est);
                          setLootTexts((prev) => ({ ...prev, [idx]: '' }));
                          setLootEstimates((prev) => ({ ...prev, [idx]: 0 }));
                        }}
                        className={`border px-2 py-0.5 text-[10px] font-semibold transition-colors ${
                          (lootEstimates[idx] ?? 0) > 0
                            ? 'border-emerald-500/70 bg-emerald-500/25 text-emerald-300 hover:bg-emerald-500/35'
                            : 'border-eve-border bg-eve-panel text-eve-muted opacity-40'
                        }`}
                      >
                        Add loot
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
