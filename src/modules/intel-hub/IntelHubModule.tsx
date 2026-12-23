import { useEffect, useState } from 'react';
import { Award, Radio, Radar, ShieldAlert, Skull } from 'lucide-react';
import type { ModuleProps } from '@shared/types/module';
import { LocalIntelModule } from '@/modules/local-intel/LocalIntelModule';
import { IntelTrackerModule } from '@/modules/intel-tracker/IntelTrackerModule';
import { KillboardHubModule } from '@/modules/killboard/KillboardHubModule';
import { StandingsModule } from '@/modules/standings/StandingsModule';
import { HitDetectorTab } from './HitDetectorTab';

type IntelTab = 'local' | 'chatlog' | 'killboard' | 'hits' | 'standings';

export function IntelHubModule(props: ModuleProps) {
  const [tab, setTab] = useState<IntelTab>(() => {
    try {
      const saved = localStorage.getItem('eveLens:intelHubTab');
      if (saved === 'local' || saved === 'chatlog' || saved === 'killboard' || saved === 'hits' || saved === 'standings') {
        return saved;
      }
    } catch {
      // ignore
    }
    return 'local';
  });

  useEffect(() => {
    try {
      localStorage.setItem('eveLens:intelHubTab', tab);
    } catch {
      // ignore
    }
  }, [tab]);

  useEffect(() => {
    const fmt = props.incomingClipboard?.format;
    if (fmt === 'local' || fmt === 'dscan') {
      setTab('local');
    }
  }, [props.incomingClipboard]);

  const tabClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs font-semibold ${
      active
        ? 'border-eve-accent bg-eve-accent-muted text-eve-accent'
        : 'border-eve-border bg-eve-bg text-eve-muted hover:text-eve-text'
    }`;

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-eve-border bg-eve-panel/60 px-4 py-2">
        <button type="button" onClick={() => setTab('local')} className={tabClass(tab === 'local')}>
          <Radar className="h-3.5 w-3.5" />
          Local &amp; D-scan
        </button>
        <button type="button" onClick={() => setTab('chatlog')} className={tabClass(tab === 'chatlog')}>
          <Radio className="h-3.5 w-3.5" />
          Live Chatlog Intel
        </button>
        <button type="button" onClick={() => setTab('killboard')} className={tabClass(tab === 'killboard')}>
          <Skull className="h-3.5 w-3.5" />
          Killboard
        </button>
        <button type="button" onClick={() => setTab('hits')} className={tabClass(tab === 'hits')}>
          <ShieldAlert className="h-3.5 w-3.5" />
          Multibox Monitor
        </button>
        <button type="button" onClick={() => setTab('standings')} className={tabClass(tab === 'standings')}>
          <Award className="h-3.5 w-3.5" />
          Standings
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-hidden">
        {tab === 'local' && <LocalIntelModule {...props} />}
        {tab === 'chatlog' && <IntelTrackerModule {...props} />}
        {tab === 'killboard' && <KillboardHubModule {...props} />}
        {tab === 'hits' && <HitDetectorTab />}
        {tab === 'standings' && <StandingsModule {...props} />}
      </div>
    </div>
  );
}
