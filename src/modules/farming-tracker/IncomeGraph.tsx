import { useEffect, useRef, useState } from 'react';

export interface IncomePoint {
  elapsedSec: number;
  totalIsk: number;
}

function formatAxisIsk(v: number): string {
  const abs = Math.abs(v);
  if (abs >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(v / 1_000).toFixed(0)}K`;
  return `${Math.round(v)}`;
}

function formatAxisMinutes(sec: number): string {
  const mins = sec / 60;
  if (mins === 0) return '0m';
  if (mins < 10 && Math.abs(mins - Math.round(mins)) >= 0.05) {
    return `${mins.toFixed(1)}m`;
  }
  return `${Math.round(mins)}m`;
}

export function IncomeGraph({
  history,
  emptyText = 'Add bounties or loot to plot progression',
  compact = false
}: {
  history: IncomePoint[];
  emptyText?: string;
  compact?: boolean;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ width: number; height: number }>({ width: 320, height: 110 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSize({ width: Math.floor(rect.width), height: Math.floor(rect.height) });
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  if (!history || history.length < 2) {
    return (
      <div
        ref={containerRef}
        className="flex h-full w-full items-center justify-center border border-eve-border bg-eve-bg p-2 text-center text-[11px] text-eve-muted"
      >
        {emptyText}
      </div>
    );
  }

  const { width, height } = size;
  const padLeft = compact ? 38 : 44;
  const padRight = 10;
  const padTop = 8;
  const padBottom = compact ? 16 : 18;
  const plotW = Math.max(20, width - padLeft - padRight);
  const plotH = Math.max(20, height - padTop - padBottom);

  const maxT = Math.max(...history.map((p) => p.elapsedSec), 60);
  const maxIsk = Math.max(...history.map((p) => p.totalIsk), 1);

  const coords = history.map((p) => {
    const x = padLeft + (p.elapsedSec / maxT) * plotW;
    const y = padTop + plotH - (Math.max(0, p.totalIsk) / maxIsk) * plotH;
    return { x, y };
  });

  const linePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPoints = `${padLeft},${(padTop + plotH).toFixed(1)} ${linePoints} ${coords[coords.length - 1].x.toFixed(1)},${(padTop + plotH).toFixed(1)}`;

  const yTicks = [0, 0.5, 1];
  const xTicks = [0, 0.5, 1];
  const fontSize = compact ? 8 : 9;

  return (
    <div ref={containerRef} className="h-full w-full overflow-hidden border border-eve-border bg-eve-bg">
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} className="block h-full w-full">
        {yTicks.map((ratio) => {
          const y = padTop + plotH - ratio * plotH;
          const val = maxIsk * ratio;
          return (
            <g key={`y-${ratio}`}>
              <line
                x1={padLeft}
                y1={y}
                x2={padLeft + plotW}
                y2={y}
                stroke="var(--eve-border)"
                strokeWidth="1"
              />
              <text
                x={padLeft - 4}
                y={y + fontSize * 0.35}
                textAnchor="end"
                fill="var(--eve-text-muted)"
                fontSize={fontSize}
                fontFamily="monospace"
              >
                {formatAxisIsk(val)}
              </text>
            </g>
          );
        })}

        {xTicks.map((ratio, idx) => {
          const x = padLeft + ratio * plotW;
          const tSec = maxT * ratio;
          const anchor = idx === 0 ? 'start' : idx === xTicks.length - 1 ? 'end' : 'middle';
          return (
            <g key={`x-${ratio}`}>
              <line
                x1={x}
                y1={padTop}
                x2={x}
                y2={padTop + plotH}
                stroke="var(--eve-border)"
                strokeWidth="1"
              />
              <text
                x={x}
                y={height - 4}
                textAnchor={anchor}
                fill="var(--eve-text-muted)"
                fontSize={fontSize}
                fontFamily="monospace"
              >
                {formatAxisMinutes(tSec)}
              </text>
            </g>
          );
        })}

        <polygon points={areaPoints} fill="var(--eve-accent-muted)" />
        <polyline fill="none" stroke="var(--eve-accent)" strokeWidth="2" points={linePoints} />
      </svg>
    </div>
  );
}
