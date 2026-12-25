import { useEffect, useState } from 'react';
import { Check, Copy, ShieldAlert } from 'lucide-react';

const HAULING_KEY = 'eveLens:haulingCalc';

export function HaulingCalculatorTab() {
  const saved = (() => {
    try {
      return JSON.parse(localStorage.getItem(HAULING_KEY) || '{}');
    } catch {
      return {};
    }
  })();

  const [volumeM3, setVolumeM3] = useState<string>(saved.volumeM3 ?? '10000');
  const [collateralIsk, setCollateralIsk] = useState<string>(saved.collateralIsk ?? '500000000');
  const [jumps, setJumps] = useState<string>(saved.jumps ?? '10');
  const [security, setSecurity] = useState<'highsec' | 'lowsec' | 'nullsec'>(saved.security ?? 'highsec');
  const [rush, setRush] = useState<boolean>(Boolean(saved.rush));
  const [copiedReward, setCopiedReward] = useState(false);

  const handleClear = () => {
    setVolumeM3('');
    setCollateralIsk('');
    setJumps('');
    setSecurity('highsec');
    setRush(false);
    setRewardIsk('');
    localStorage.removeItem(HAULING_KEY);
  };

  const handleCopySuggested = () => {
    void window.eveLens.clipboard.writeText(String(suggestedRewardIsk));
    setCopiedReward(true);
    setTimeout(() => setCopiedReward(false), 1500);
  };
  const [rewardIsk, setRewardIsk] = useState<string>(saved.rewardIsk ?? '15000000');

  useEffect(() => {
    localStorage.setItem(
      HAULING_KEY,
      JSON.stringify({ volumeM3, collateralIsk, rewardIsk, jumps, security, rush })
    );
  }, [volumeM3, collateralIsk, rewardIsk, jumps, security, rush]);

  const vol = Math.max(0, Number(volumeM3) || 0);
  const col = Math.max(0, Number(collateralIsk) || 0);
  const jmp = Math.max(1, Number(jumps) || 1);
  const rew = Math.max(0, Number(rewardIsk) || 0);

  const iskPerJump = rew / jmp;
  const rewardPct = col > 0 ? (rew / col) * 100 : 0;

  // Compute recommended ship, reward, and plain-English reasons
  let ship = 'Industrial / T1 Hauler';
  const reasons: Array<{ title: string; detail: string; tone: 'info' | 'warn' }> = [];

  if (security === 'highsec') {
    if (vol <= 12_000 && col >= 1_000_000_000) {
      ship = 'Blockade Runner';
      reasons.push({
        title: 'Ship: Blockade Runner',
        detail: `Volume is ${vol.toLocaleString()} m3 (under 12,000 m3) with ${col.toLocaleString()} ISK collateral. A Blockade Runner aligns fast and can cloak to avoid cargo scanners.`,
        tone: 'info'
      });
    } else if (vol <= 62_500) {
      ship = 'Deep Space Transport (DST)';
      reasons.push({
        title: 'Ship: Deep Space Transport (DST)',
        detail: `Volume is ${vol.toLocaleString()} m3 (under 62,500 m3). A DST has high tank and warp core stability for Highsec.`,
        tone: 'info'
      });
    } else {
      ship = 'Freighter';
      reasons.push({
        title: 'Ship: Freighter',
        detail: `Volume is ${vol.toLocaleString()} m3, which requires a Freighter (larger than a DST bay).`,
        tone: 'info'
      });
    }
  } else {
    if (vol <= 12_000) {
      ship = 'Blockade Runner';
      reasons.push({
        title: `Ship: Blockade Runner (${security === 'lowsec' ? 'Lowsec' : 'Nullsec'})`,
        detail: `Route enters ${security === 'lowsec' ? 'Lowsec' : 'Nullsec'} and fits under 12,000 m3. Covert-ops cloak is essential to bypass gatecamps.`,
        tone: 'info'
      });
    } else {
      ship = 'Jump Freighter';
      reasons.push({
        title: `Ship: Jump Freighter (${security === 'lowsec' ? 'Lowsec' : 'Nullsec'})`,
        detail: `Volume (${vol.toLocaleString()} m3) exceeds a Blockade Runner bay and the route enters ${security === 'lowsec' ? 'Lowsec' : 'Nullsec'}, so a Jump Freighter is required.`,
        tone: 'info'
      });
    }
  }

  // Suggested reward calculation (in full ISK)
  const basePerJump = security === 'highsec' ? 1_250_000 : security === 'lowsec' ? 3_500_000 : 5_000_000;
  const minBase = security === 'highsec' ? 5_000_000 : security === 'lowsec' ? 25_000_000 : 60_000_000;
  const colSurcharge = col > 1_000_000_000 ? (col - 1_000_000_000) * 0.005 : 0;
  const rawSuggested = Math.max(minBase, jmp * basePerJump) + colSurcharge;
  const suggestedRewardIsk = Math.round(rush ? rawSuggested * 1.35 : rawSuggested);

  reasons.push({
    title: `Suggested Reward: ${suggestedRewardIsk.toLocaleString()} ISK (${Math.round(suggestedRewardIsk / jmp).toLocaleString()} ISK/jump)`,
    detail:
      security === 'highsec'
        ? `Based on ~1,250,000 ISK/jump in Highsec${col > 1_000_000_000 ? ' + 0.5% surcharge for collateral over 1,000,000,000 ISK' : ''}${rush ? ' + 35% rush bonus' : ''}.`
        : security === 'lowsec'
          ? `Lowsec routes carry gatecamp and smartbomb risk, so ~3,500,000 ISK/jump (25,000,000 ISK minimum) is standard${rush ? ' + 35% rush bonus' : ''}.`
          : `Nullsec routes require Jump Freighter fuel and cyno alt support (~60,000,000 ISK base / 5,000,000 ISK per jump)${rush ? ' + 35% rush bonus' : ''}.`,
    tone: 'info'
  });

  if (security !== 'highsec' && vol > 340_000) {
    reasons.push({
      title: 'Split Contract Recommended (> 340,000 m3)',
      detail: 'Jump Freighters need room for jump fuel. Split this into multiple contracts of 340,000 m3 or less.',
      tone: 'warn'
    });
  } else if (security === 'highsec' && vol > 950_000) {
    reasons.push({
      title: 'Split Contract Recommended (> 950,000 m3)',
      detail: 'Even max-expanded Freighters cap around 1,000,000 m3. Split into smaller contracts so haulers can accept them.',
      tone: 'warn'
    });
  }

  if (security === 'highsec' && ship === 'Freighter' && col > 1_500_000_000) {
    reasons.push({
      title: 'High Collateral Gank Risk',
      detail: `Setting ${col.toLocaleString()} ISK collateral on a Freighter makes it a prime gank target in Highsec. Split the collateral across contracts or use a DST/JF.`,
      tone: 'warn'
    });
  }

  if (security === 'nullsec') {
    reasons.push({
      title: 'Nullsec Public Contract Note',
      detail: 'Public haulers rarely accept sov-nullsec contracts. Use your alliance/corp Jump Freighter service or haul to an NPC lowsec/nullsec border.',
      tone: 'warn'
    });
  }

  return (
    <div className="h-full space-y-3 overflow-y-auto p-4">
      {/* Questionnaire Form */}
      <div className="photon-panel space-y-3 p-3">
        <div className="flex items-center justify-between">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-eve-accent">
            Courier Contract Questionnaire
          </div>
          <button
            type="button"
            onClick={handleClear}
            className="border border-eve-border px-2 py-0.5 text-[10px] font-semibold uppercase text-eve-muted hover:border-eve-accent/60 hover:text-eve-text"
          >
            Clear
          </button>
        </div>
        <div className="flex max-w-xl flex-col gap-2.5">
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">1. How big is the cargo? (m3)</span>
            <input
              type="number"
              min={0}
              value={volumeM3}
              onChange={(e) => setVolumeM3(e.target.value)}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">2. Total item value / Collateral (ISK)</span>
            <input
              type="number"
              min={0}
              value={collateralIsk}
              onChange={(e) => setCollateralIsk(e.target.value)}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">3. How many jumps is the route?</span>
            <input
              type="number"
              min={1}
              value={jumps}
              onChange={(e) => setJumps(e.target.value)}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            />
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">4. Lowest security space on route</span>
            <select
              value={security}
              onChange={(e) => setSecurity(e.target.value as 'highsec' | 'lowsec' | 'nullsec')}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            >
              <option value="highsec">Highsec Only (0.5 - 1.0)</option>
              <option value="lowsec">Includes Lowsec (0.1 - 0.4)</option>
              <option value="nullsec">Includes Nullsec / Pochven</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">5. Delivery speed</span>
            <select
              value={rush ? 'rush' : 'standard'}
              onChange={(e) => setRush(e.target.value === 'rush')}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
            >
              <option value="standard">Standard (3-7d accept / 1-3d complete)</option>
              <option value="rush">Rush (1d accept / 24h complete)</option>
            </select>
          </label>
          <label className="space-y-1 text-xs">
            <span className="text-[10px] uppercase text-eve-muted">6. Your Reward (ISK)</span>
            <input
              type="number"
              min={0}
              step={100000}
              value={rewardIsk}
              onChange={(e) => setRewardIsk(e.target.value)}
              className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-emerald-300 outline-none focus:border-eve-accent"
            />
          </label>
        </div>
      </div>

      {/* Recommendations & Explanations */}
      <div className="photon-panel space-y-2.5 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-eve-border pb-2">
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-eve-text">
            <span>Recommended Setup:</span>
            <span className="text-eve-accent">{ship}</span> ·{' '}
            <span className="text-emerald-300">{suggestedRewardIsk.toLocaleString()} ISK</span>
            <button
              type="button"
              onClick={handleCopySuggested}
              className="inline-flex items-center gap-1 border border-eve-border bg-eve-bg px-1.5 py-0.5 text-[10px] font-medium text-eve-muted hover:border-eve-accent/60 hover:text-eve-text"
              title="Copy suggested reward number"
            >
              {copiedReward ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              <span>{copiedReward ? 'Copied' : 'Copy'}</span>
            </button>
            · <span className="text-eve-muted">{rush ? '1d / 24h timers' : '3-7d / 1-3d timers'}</span>
          </div>
          <div className="text-[11px] text-eve-muted">
            Current: <strong className="num-mono text-emerald-300">{Math.round(iskPerJump).toLocaleString()} ISK/jump</strong> ({rewardPct.toFixed(2)}% of collateral)
          </div>
        </div>
        <div className="space-y-1.5">
          {reasons.map((r, i) => (
            <div
              key={i}
              className={`border p-2 text-xs ${
                r.tone === 'warn'
                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                  : 'border-eve-border bg-eve-bg/60 text-eve-text'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold">
                {r.tone === 'warn' && <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />}
                <span>{r.title}</span>
              </div>
              <div className="mt-0.5 text-[11px] text-eve-muted">{r.detail}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
