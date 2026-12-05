import { useEffect, useState } from 'react';
import { Download, Github, ShieldCheck, Tag } from 'lucide-react';
import { GITHUB_URL } from '../types/site';

interface ReleaseEntry {
  version: string;
  title: string;
  date: string;
  fileSize?: string;
  virusTotalUrl?: string;
  notes: string;
}

export function ChangelogPage() {
  const [releases, setReleases] = useState<ReleaseEntry[]>([]);

  useEffect(() => {
    void fetch('/api/releases')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const list = Array.isArray(data) ? data : Array.isArray(data?.releases) ? data.releases : [];
        setReleases(list as ReleaseEntry[]);
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="space-y-6">
      <div className="nel-glass-neon rounded-2xl p-6">
        <div className="text-[11px] font-bold uppercase tracking-widest text-purple-300">
          Downloads &amp; Patch Notes
        </div>
        <h1 className="mt-1 text-2xl font-extrabold text-white sm:text-3xl">Download New Eden Lens</h1>
        <p className="mt-2 text-sm text-slate-300">
          Latest Windows installer at the top, along with VirusTotal scan links and automatic patch notes for every release.
        </p>
      </div>

      {releases.length === 0 ? (
        <div className="nel-glass rounded-2xl p-10 text-center text-sm text-slate-300">
          No releases published yet.
        </div>
      ) : (
        releases.map((rel, idx) => {
        const isLatest = idx === 0;
        return (
          <article
            key={`${rel.version}-${idx}`}
            className={`rounded-2xl p-6 ${isLatest ? 'nel-glass-neon border border-sky-400/50' : 'nel-glass'}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-md border border-sky-400/40 bg-sky-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-sky-200">
                    <Tag className="h-3 w-3" />
                    {rel.version}
                  </span>
                  {isLatest && (
                    <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      Latest Release
                    </span>
                  )}
                  <span className="font-mono text-xs text-slate-400">{rel.date}</span>
                  {rel.fileSize && <span className="font-mono text-xs text-slate-400">({rel.fileSize})</span>}
                </div>
                <h2 className="text-lg font-bold text-white">{rel.title}</h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {rel.virusTotalUrl && (
                  <a
                    href={rel.virusTotalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 hover:bg-emerald-500/25"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    VirusTotal
                  </a>
                )}
                {isLatest && (
                  <>
                    <a
                      href={GITHUB_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-600/70 bg-slate-900/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/60 hover:text-white"
                    >
                      <Github className="h-3.5 w-3.5" />
                      GitHub
                    </a>
                    <a
                      href="/api/download"
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-purple-600 px-4 py-2.5 text-xs font-bold text-white shadow-[0_0_20px_rgba(56,189,248,0.3)] transition hover:brightness-110"
                    >
                      <Download className="h-4 w-4" />
                      Download {rel.version}
                    </a>
                  </>
                )}
              </div>
            </div>

            <div
              className="prose prose-invert prose-sm mt-4 max-w-none text-slate-300 prose-strong:text-white prose-ul:list-disc prose-ul:pl-5"
              dangerouslySetInnerHTML={{ __html: rel.notes }}
            />
          </article>
        );
      }))}
    </div>
  );
}
