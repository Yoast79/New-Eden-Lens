import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { SafeRichText } from './SafeRichText';

interface MotdPayload {
  id: string;
  title: string;
  message: string;
  updatedAt?: string;
}

const DISMISSED_KEY = 'eveLens:dismissedMotdId';
const MOTD_URL = 'https://www.new-eden-lens.com/api/motd';

export function MotdModal() {
  const [motd, setMotd] = useState<MotdPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void fetch(`${MOTD_URL}?t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => (r.ok ? (r.json() as Promise<MotdPayload>) : null))
      .then((data) => {
        if (cancelled || !data?.id || !data?.message) return;
        const dismissed = localStorage.getItem(DISMISSED_KEY);
        if (dismissed !== data.id) {
          setMotd(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!motd) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="photon-panel w-full max-w-md space-y-3 p-4 shadow-2xl">
        <div className="flex items-center gap-2 border-b border-eve-border pb-2 text-xs font-semibold uppercase tracking-wider text-eve-accent">
          <Megaphone className="h-4 w-4" />
          <span>{motd.title || 'Message of the Day'}</span>
        </div>
        <SafeRichText
          html={motd.message}
          className="whitespace-pre-wrap text-xs leading-relaxed text-eve-text [&_li]:my-0.5 [&_ol]:list-decimal [&_ol]:pl-4 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-4"
        />
        <div className="flex justify-end gap-2 border-t border-eve-border pt-2">
          <button
            type="button"
            onClick={() => {
              localStorage.setItem(DISMISSED_KEY, motd.id);
              setMotd(null);
            }}
            className="border border-eve-border bg-eve-bg px-3 py-1 text-xs text-eve-muted hover:text-eve-text"
          >
            Don&apos;t Show Again
          </button>
          <button
            type="button"
            onClick={() => setMotd(null)}
            className="border border-eve-accent/60 bg-eve-accent-muted px-3 py-1 text-xs font-semibold text-eve-accent hover:bg-eve-accent/25"
          >
            Okay
          </button>
        </div>
      </div>
    </div>
  );
}
