import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { MODULE_LABELS } from '../types/site';
import type { PreviewItem } from './ModulesPage';

export function GalleryPage({
  initialLabel,
  onClearInitialLabel
}: {
  initialLabel: string | null;
  onClearInitialLabel: () => void;
}) {
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [activeFilter, setActiveFilter] = useState<string>(initialLabel ?? 'ALL');
  const [lightboxState, setLightboxState] = useState<{ list: PreviewItem[]; index: number } | null>(null);

  useEffect(() => {
    if (initialLabel) {
      setActiveFilter(initialLabel);
      onClearInitialLabel();
    }
  }, [initialLabel, onClearInitialLabel]);

  useEffect(() => {
    void fetch('/api/screenshots')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        const list = Array.isArray(data) ? data : (data as { screenshots?: PreviewItem[] } | null)?.screenshots;
        if (Array.isArray(list)) setItems(list);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!lightboxState) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxState(null);
      else if (e.key === 'ArrowLeft') {
        setLightboxState((prev) =>
          prev ? { ...prev, index: (prev.index - 1 + prev.list.length) % prev.list.length } : null
        );
      } else if (e.key === 'ArrowRight') {
        setLightboxState((prev) =>
          prev ? { ...prev, index: (prev.index + 1) % prev.list.length } : null
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxState]);

  const resolveLabelName = (item: PreviewItem): string => {
    const raw = (item.label || item.destination || item.badge || 'General / Overview').trim();
    const match = MODULE_LABELS.find(
      (m) => m.id.toLowerCase() === raw.toLowerCase() || m.label.toLowerCase() === raw.toLowerCase()
    );
    return match ? match.label : raw;
  };

  const grouped = useMemo(() => {
    const map = new Map<string, PreviewItem[]>();
    for (const it of items) {
      const lbl = resolveLabelName(it);
      if (activeFilter !== 'ALL' && lbl !== activeFilter) continue;
      const arr = map.get(lbl) ?? [];
      arr.push(it);
      map.set(lbl, arr);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items, activeFilter]);

  const activeShot = lightboxState ? lightboxState.list[lightboxState.index] : null;

  return (
    <div className="space-y-8">
      <div className="nel-glass-neon rounded-2xl p-6">
        <div className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
          Screenshots Gallery
        </div>
        <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">Sorted by Module</h1>
        <p className="mt-2 text-sm text-slate-300">
          Click any screenshot to inspect it full-size. Filter by module below.
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setActiveFilter('ALL')}
            className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
              activeFilter === 'ALL'
                ? 'border-sky-400 bg-sky-500/20 text-white'
                : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
            }`}
          >
            All Modules
          </button>
          {MODULE_LABELS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActiveFilter(m.label)}
              className={`rounded-lg border px-3 py-1 text-xs font-semibold transition ${
                activeFilter === m.label
                  ? 'border-sky-400 bg-sky-500/20 text-white'
                  : 'border-slate-700 bg-slate-900/70 text-slate-300 hover:border-slate-500'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {grouped.length === 0 ? (
        <div className="nel-glass rounded-2xl p-10 text-center text-sm text-slate-300">
          No screenshots uploaded for this selection yet.
        </div>
      ) : (
        grouped.map(([label, shots]) => (
          <section key={label} className="nel-glass rounded-2xl border border-sky-400/25 p-6">
            <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-2">
              <h2 className="text-lg font-bold text-white">{label}</h2>
              <span className="font-mono text-xs text-sky-300">{shots.length}</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {shots.map((s, idx) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setLightboxState({ list: shots, index: idx })}
                  className="group overflow-hidden rounded-xl border border-slate-700/80 bg-[#070b1a] text-left transition hover:border-sky-400"
                >
                  {s.imageUrl && (
                    <img
                      src={s.imageUrl}
                      alt={s.title}
                      className="h-32 w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  )}
                  <div className="p-2.5">
                    <div className="truncate text-xs font-bold text-white">{s.title}</div>
                    {s.description && (
                      <div className="mt-0.5 line-clamp-1 text-[11px] text-slate-400">{s.description}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </section>
        ))
      )}

      {lightboxState && activeShot && createPortal(
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => setLightboxState(null)}
        >
          <div
            className="nel-glass-neon relative flex max-h-[90vh] w-full max-w-[92vw] flex-col space-y-3 rounded-2xl p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-3">
                <span className="text-sm font-bold text-white">{activeShot.title}</span>
                {lightboxState.list.length > 1 && (
                  <span className="font-mono text-xs text-sky-300">
                    {lightboxState.index + 1} / {lightboxState.list.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => setLightboxState(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative flex items-center justify-center">
              {lightboxState.list.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxState((prev) =>
                      prev ? { ...prev, index: (prev.index - 1 + prev.list.length) % prev.list.length } : null
                    )
                  }
                  className="absolute left-2 z-10 rounded-full border border-sky-400/40 bg-[#050816]/85 p-2.5 text-white shadow-lg transition hover:border-sky-400 hover:bg-sky-500/30"
                  title="Previous"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}

              {activeShot.imageUrl && (
                <img
                  src={activeShot.imageUrl}
                  alt={activeShot.title}
                  className="max-h-[75vh] w-full rounded-xl object-contain"
                />
              )}

              {lightboxState.list.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxState((prev) =>
                      prev ? { ...prev, index: (prev.index + 1) % prev.list.length } : null
                    )
                  }
                  className="absolute right-2 z-10 rounded-full border border-sky-400/40 bg-[#050816]/85 p-2.5 text-white shadow-lg transition hover:border-sky-400 hover:bg-sky-500/30"
                  title="Next"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              )}
            </div>

            {activeShot.description && <p className="text-xs text-slate-300">{activeShot.description}</p>}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
