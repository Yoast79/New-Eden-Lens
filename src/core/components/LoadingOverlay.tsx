import { RefreshCw } from 'lucide-react';
import { useLoadingDiagnostics } from '@/core/hooks/useLoadingDiagnostics';

export function LoadingOverlay({
  label = 'Loading data...',
  progressPct,
  variant = 'overlay',
  showSpinner = true
}: {
  label?: string;
  progressPct?: number | null;
  variant?: 'overlay' | 'panel';
  showSpinner?: boolean;
}) {
  const hasPct = typeof progressPct === 'number' && Number.isFinite(progressPct);
  const clamped = hasPct ? Math.max(0, Math.min(100, Math.round(progressPct!))) : null;
  const diag = useLoadingDiagnostics(true, `${label}:${clamped ?? ''}`, label);
  const isWarning = diag.tone === 'warning';

  const cardContent = (
    <>
      {showSpinner && (
        <RefreshCw className={`h-6 w-6 animate-spin ${isWarning ? 'text-eve-warning' : 'text-eve-accent'}`} />
      )}
      <div className="text-center text-xs font-semibold tracking-wide text-eve-text">
        {label}
      </div>
      <div className="h-1.5 w-full overflow-hidden border border-eve-border bg-eve-bg">
        {clamped !== null ? (
          <div
            className={`h-full transition-all duration-200 ${isWarning ? 'bg-eve-warning' : 'bg-eve-accent'}`}
            style={{ width: `${clamped}%` }}
          />
        ) : (
          <div className={`h-full w-1/2 animate-pulse ${isWarning ? 'bg-eve-warning/80' : 'bg-eve-accent/80'}`} />
        )}
      </div>
      {clamped !== null && (
        <div className="num-mono text-[10px] text-eve-muted">{clamped}%</div>
      )}
      <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px]">
        <span
          className={`border px-1.5 py-0.5 font-mono font-semibold uppercase tracking-wider ${
            isWarning
              ? 'border-eve-warning/60 bg-eve-warning/10 text-eve-warning'
              : 'border-eve-accent/40 bg-eve-accent-muted text-eve-accent'
          }`}
        >
          {diag.badge}
        </span>
        <span className="num-mono text-eve-muted">Elapsed: {diag.elapsedLabel}</span>
        {diag.queueSummary && (
          <span className="num-mono text-eve-muted">{diag.queueSummary}</span>
        )}
      </div>
      {diag.phase !== 'processing' && diag.phase !== 'idle' && (
        <div className="text-center text-[11px] text-eve-warning">{diag.detail}</div>
      )}
      {diag.lastError && (
        <div className="max-w-xs truncate text-center text-[10px] text-eve-danger" title={diag.lastError}>
          {diag.lastError}
        </div>
      )}
    </>
  );

  if (variant === 'panel') {
    return (
      <div className="photon-panel flex flex-1 flex-col items-center justify-center gap-3 p-10">
        <div className="flex w-72 max-w-md flex-col items-center gap-2.5">{cardContent}</div>
      </div>
    );
  }

  return (
    <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-eve-bg/75 backdrop-blur-[1px]">
      <div className="photon-panel flex min-w-[260px] max-w-sm flex-col items-center gap-2.5 px-6 py-4 shadow-2xl">
        {cardContent}
      </div>
    </div>
  );
}
