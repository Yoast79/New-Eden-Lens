import { RefreshCw } from 'lucide-react';

export function LoadingOverlay({
  label = 'Loading data...',
  progressPct
}: {
  label?: string;
  progressPct?: number | null;
}) {
  const hasPct = typeof progressPct === 'number' && Number.isFinite(progressPct);
  const clamped = hasPct ? Math.max(0, Math.min(100, Math.round(progressPct!))) : null;

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-eve-bg/75 backdrop-blur-[1px]">
      <div className="photon-panel flex min-w-[240px] max-w-xs flex-col items-center gap-2.5 px-6 py-4 shadow-2xl">
        <RefreshCw className="h-6 w-6 animate-spin text-eve-accent" />
        <div className="text-center text-xs font-semibold tracking-wide text-eve-text">
          {label}
        </div>
        <div className="h-1.5 w-full overflow-hidden border border-eve-border bg-eve-bg">
          {clamped !== null ? (
            <div
              className="h-full bg-eve-accent transition-all duration-200"
              style={{ width: `${clamped}%` }}
            />
          ) : (
            <div className="h-full w-1/2 animate-pulse bg-eve-accent/80" />
          )}
        </div>
        {clamped !== null && (
          <div className="num-mono text-[10px] text-eve-muted">{clamped}%</div>
        )}
      </div>
    </div>
  );
}
