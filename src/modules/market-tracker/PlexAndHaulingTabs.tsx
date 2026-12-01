import { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

const HUBS = [
  { id: 10000002, name: 'Jita' },
  { id: 10000043, name: 'Amarr' },
  { id: 10000032, name: 'Dodixie' },
  { id: 10000030, name: 'Rens' },
  { id: 10000042, name: 'Hek' }
];

const PLEX_TYPE_ID = 44992;

function fmtIsk(v: number): string {
  if (v >= 1_000_000_000) return `${(v / 1_000_000_000).toFixed(2)} B`;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)} M`;
  return v.toLocaleString();
}

export function PlexConverterTab() {
  const [plexAmount, setPlexAmount] = useState('500');
  const [prices, setPrices] = useState<Record<number, { buyMax: number; sellMin: number }>>({});
  const [loading, setLoading] = useState(false);

  const loadPrices = async () => {
    setLoading(true);
    try {
      const next: Record<number, { buyMax: number; sellMin: number }> = {};
      await Promise.all(
        HUBS.map(async (h) => {
          const quotes = await window.eveLens.market.getQuotesForTypes(h.id, [PLEX_TYPE_ID]);
          const q = quotes[PLEX_TYPE_ID];
          next[h.id] = { buyMax: q?.buyMax ?? 0, sellMin: q?.sellMin ?? 0 };
        })
      );
      setPrices(next);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPrices();
  }, []);

  const qty = Math.max(0, Number(plexAmount) || 0);

  return (
    <div className="space-y-3 p-3">
      <div className="photon-panel flex flex-wrap items-center justify-between gap-3 p-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-eve-text">PLEX Amount:</span>
          <input
            type="number"
            value={plexAmount}
            onChange={(e) => setPlexAmount(e.target.value)}
            className="w-28 border border-eve-border bg-eve-bg px-2.5 py-1 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
          {[100, 500, 1000, 2500].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setPlexAmount(String(preset))}
              className="border border-eve-border bg-eve-bg px-2 py-1 text-[11px] text-eve-muted hover:text-eve-accent"
            >
              {preset}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => void loadPrices()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent"
        >
          <RefreshCw className={`h-3 w-3 ${loading ? 'animate-spin' : ''}`} />
          Refresh 5 Hubs
        </button>
      </div>

      <div className="photon-panel overflow-hidden">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="bg-eve-panel text-[10px] uppercase tracking-wider text-eve-muted">
            <tr className="border-b border-eve-border">
              <th className="px-3 py-2">Trade Hub</th>
              <th className="px-3 py-2 text-right">1 PLEX (Instant Sell)</th>
              <th className="px-3 py-2 text-right">1 PLEX (Sell Order)</th>
              <th className="px-3 py-2 text-right">{qty.toLocaleString()} PLEX (Instant)</th>
              <th className="px-3 py-2 text-right">{qty.toLocaleString()} PLEX (Sell Order)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-eve-border/50">
            {HUBS.map((h) => {
              const p = prices[h.id];
              return (
                <tr key={h.id} className="hover:bg-eve-elevated/60">
                  <td className="px-3 py-2 font-semibold text-eve-text">{h.name}</td>
                  <td className="num-mono px-3 py-2 text-right text-eve-muted">
                    {p?.buyMax ? fmtIsk(p.buyMax) : '-'}
                  </td>
                  <td className="num-mono px-3 py-2 text-right text-eve-muted">
                    {p?.sellMin ? fmtIsk(p.sellMin) : '-'}
                  </td>
                  <td className="num-mono px-3 py-2 text-right font-semibold text-amber-300">
                    {p?.buyMax ? fmtIsk(p.buyMax * qty) : '-'}
                  </td>
                  <td className="num-mono px-3 py-2 text-right font-semibold text-emerald-300">
                    {p?.sellMin ? fmtIsk(p.sellMin * qty) : '-'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const HAULING_KEY = 'eveLens:haulingCalc';

export function HaulingCalculatorTab() {
  const [volumeM3, setVolumeM3] = useState(() => {
    try { return JSON.parse(localStorage.getItem(HAULING_KEY) || '{}').volumeM3 ?? '0'; } catch { return '0'; }
  });
  const [collateralM, setCollateralM] = useState(() => {
    try { return JSON.parse(localStorage.getItem(HAULING_KEY) || '{}').collateralM ?? '0'; } catch { return '0'; }
  });
  const [rewardM, setRewardM] = useState(() => {
    try { return JSON.parse(localStorage.getItem(HAULING_KEY) || '{}').rewardM ?? '0'; } catch { return '0'; }
  });
  const [jumps, setJumps] = useState(() => {
    try { return JSON.parse(localStorage.getItem(HAULING_KEY) || '{}').jumps ?? '0'; } catch { return '0'; }
  });

  useEffect(() => {
    localStorage.setItem(HAULING_KEY, JSON.stringify({ volumeM3, collateralM, rewardM, jumps }));
  }, [volumeM3, collateralM, rewardM, jumps]);

  const col = Math.max(0, Number(collateralM) || 0);
  const rew = Math.max(0, Number(rewardM) || 0);
  const jmp = Math.max(1, Number(jumps) || 1);

  const iskPerJump = rew / jmp;
  const rewardPct = col > 0 ? (rew / col) * 100 : 0;

  return (
    <div className="space-y-3 p-3">
      <div className="photon-panel grid grid-cols-2 gap-3 p-3 md:grid-cols-3">
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Cargo Volume (m3)</span>
          <input
            type="number"
            value={volumeM3}
            onChange={(e) => setVolumeM3(e.target.value)}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Collateral (Million ISK)</span>
          <input
            type="number"
            value={collateralM}
            onChange={(e) => setCollateralM(e.target.value)}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Route Jumps</span>
          <input
            type="number"
            min={1}
            value={jumps}
            onChange={(e) => setJumps(e.target.value)}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Total Reward (Million ISK)</span>
          <input
            type="number"
            step="0.1"
            value={rewardM}
            onChange={(e) => setRewardM(e.target.value)}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-text outline-none focus:border-eve-accent"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Reward / Jump (Million ISK)</span>
          <input
            type="number"
            step="0.1"
            value={Number(iskPerJump.toFixed(2))}
            onChange={(e) => {
              const perJ = Math.max(0, Number(e.target.value) || 0);
              setRewardM((perJ * jmp).toFixed(2));
            }}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-emerald-300 outline-none focus:border-eve-accent"
          />
        </label>
        <label className="space-y-1 text-xs">
          <span className="text-[10px] uppercase text-eve-muted">Reward vs Collateral (%)</span>
          <input
            type="number"
            step="0.1"
            value={Number(rewardPct.toFixed(2))}
            onChange={(e) => {
              const pct = Math.max(0, Number(e.target.value) || 0);
              if (col > 0) setRewardM(((pct / 100) * col).toFixed(2));
            }}
            className="w-full border border-eve-border bg-eve-bg px-2.5 py-1.5 text-xs text-eve-accent outline-none focus:border-eve-accent"
          />
        </label>
      </div>

      <div className="photon-panel flex items-center justify-between p-3">
        <div className="text-xs text-eve-muted">
          Contract Summary:{' '}
          <strong className="num-mono text-eve-text">{Number(volumeM3 || 0).toLocaleString()} m3</strong> ·{' '}
          <strong className="num-mono text-emerald-300">{rew.toFixed(2)} M ISK</strong> reward ({iskPerJump.toFixed(2)} M/jump, {rewardPct.toFixed(2)}% of collateral)
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
            <ShieldAlert className="h-4 w-4" />
            {col >= 1500 ? 'High Collateral - Use Scout / BR / JF' : 'Standard Collateral'}
          </div>
          <button
            type="button"
            onClick={() => {
              setVolumeM3('0');
              setCollateralM('0');
              setRewardM('0');
              setJumps('0');
            }}
            className="border border-eve-border bg-eve-bg px-2.5 py-1 text-[11px] text-eve-muted hover:border-eve-accent hover:text-eve-text"
          >
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
