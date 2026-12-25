import { useEffect, useState } from 'react';
import { Building2, Compass, Crosshair, Disc, Map as MapIcon, Sparkles, UserCheck, Waypoints } from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import { useNavigationState } from '@/core/contexts/NavigationStateContext';
import { RoutePlannerModule } from '@/modules/route-planner/RoutePlannerModule';
import { TheraTurnurModule } from '@/modules/thera-turnur/TheraTurnurModule';
import { WormholeMapperModule } from '@/modules/wormhole-mapper/WormholeMapperModule';
import { CynoJumpPlannerTab } from './CynoJumpPlannerTab';
import { StructureBrowserTab } from './StructureBrowserTab';
import { AgentFinderTab } from './AgentFinderTab';
import { SightseeingTourTab } from './SightseeingTourTab';
import { TacticalMapModule } from './TacticalMapModule';

export function NavigationHubModule(props: ModuleProps) {
  const { pendingMapTarget } = useNavigationState();
  const [tab, setTab] = useState<'map' | 'route' | 'cyno' | 'thera' | 'wormhole' | 'structures' | 'agents' | 'tour'>(() => {
    try {
      if (window.localStorage.getItem('nel:structuresLpFilter')) {
        return 'map';
      }
      const saved = localStorage.getItem('eveLens:navHubTab');
      if (
        saved === 'map' ||
        saved === 'route' ||
        saved === 'cyno' ||
        saved === 'thera' ||
        saved === 'wormhole' ||
        saved === 'structures' ||
        saved === 'agents' ||
        saved === 'tour'
      ) {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'map';
  });

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:navHubTab', tab);
    } catch {
      // ignore
    }
  }, [tab]);

  useEffect(() => {
    if (props.incomingClipboard?.format === 'route') {
      setTab('route');
    }
  }, [props.incomingClipboard]);

  useEffect(() => {
    if (pendingMapTarget) {
      setTab('map');
    }
  }, [pendingMapTarget]);

  useEffect(() => {
    const onOpenStructuresForLp = (e: Event) => {
      const detail = (e as CustomEvent<{ corpIds?: number[]; itemName?: string }>).detail;
      if (detail?.corpIds?.length) {
        setTab('map');
      }
    };
    window.addEventListener('eveLens:openStructuresForLp', onOpenStructuresForLp);
    return () => window.removeEventListener('eveLens:openStructuresForLp', onOpenStructuresForLp);
  }, []);

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-eve-border bg-eve-panel/60 px-4 py-2">
        <button
          type="button"
          onClick={() => setTab('map')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'map'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <MapIcon className="h-3.5 w-3.5" />
          Tactical Map
        </button>
        <button
          type="button"
          onClick={() => setTab('route')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'route'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Waypoints className="h-3.5 w-3.5" />
          Route Planner
        </button>
        <button
          type="button"
          onClick={() => setTab('cyno')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'cyno'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5" />
          Cyno Jump Planner
        </button>
        <button
          type="button"
          onClick={() => setTab('thera')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'thera'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Compass className="h-3.5 w-3.5" />
          Thera / Turnur
        </button>
        <button
          type="button"
          onClick={() => setTab('wormhole')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'wormhole'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Disc className="h-3.5 w-3.5" />
          Wormhole Mapper
        </button>
        <button
          type="button"
          onClick={() => setTab('structures')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'structures'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Building2 className="h-3.5 w-3.5" />
          Structure Browser
        </button>
        <button
          type="button"
          onClick={() => setTab('agents')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'agents'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <UserCheck className="h-3.5 w-3.5" />
          Agent Finder
        </button>
        <button
          type="button"
          onClick={() => setTab('tour')}
          className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
            tab === 'tour'
              ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
              : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" />
          Sightseeing Tour
        </button>
      </div>

      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className={`h-full w-full ${tab === 'map' ? '' : 'hidden'}`}>
          <TacticalMapModule {...props} />
        </div>
        <div className={`h-full w-full ${tab === 'route' ? '' : 'hidden'}`}>
          <RoutePlannerModule {...props} />
        </div>
        {tab === 'cyno' && <CynoJumpPlannerTab {...props} />}
        {tab === 'thera' && <TheraTurnurModule {...props} />}
        {tab === 'wormhole' && <WormholeMapperModule {...props} />}
        {tab === 'structures' && <StructureBrowserTab {...props} />}
        {tab === 'agents' && <AgentFinderTab {...props} />}
        {tab === 'tour' && <SightseeingTourTab activeCharacterId={props.activeCharacterId} />}
      </div>
    </div>
  );
}

