import { useRef, useState } from 'react';

export function MotdMakerSection() {
  const [title, setTitle] = useState('Message of the Day');
  const [html, setHtml] = useState('Welcome to <b>New Eden Lens</b>!');
  const [copied, setCopied] = useState(false);
  const [deployStatus, setDeployStatus] = useState<string | null>(null);
  const [deploying, setDeploying] = useState(false);
  const editorRef = useRef<HTMLDivElement | null>(null);

  const exec = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    if (editorRef.current) setHtml(editorRef.current.innerHTML);
  };

  const buildJson = () =>
    JSON.stringify(
      {
        id: `motd-${Date.now()}`,
        title: title || 'Message of the Day',
        message: html,
        updatedAt: new Date().toISOString()
      },
      null,
      2
    );

  const downloadJson = () => {
    const blob = new Blob([buildJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'motd.json';
    a.click();
  };

  const deployMotd = async () => {
    setDeploying(true);
    setDeployStatus(null);
    try {
      const res = await fetch('/api/admin/motd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title || 'Message of the Day', message: html })
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setDeployStatus(data.error || 'Failed to deploy MOTD.');
      } else {
        setDeployStatus('MOTD deployed live!');
      }
    } catch {
      setDeployStatus('Network error deploying MOTD.');
    } finally {
      setDeploying(false);
    }
  };

  return (
    <div className="mt-6 rounded-xl border border-slate-800 bg-[#0B111C]/90 p-5">
      <h2 className="mb-4 text-sm font-bold uppercase tracking-wider text-sky-400">
        MOTD Maker (App Startup Popup)
      </h2>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] uppercase text-slate-400">MOTD Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mb-3 w-full rounded border border-slate-700 bg-[#070B12] px-3 py-1.5 text-xs text-slate-100 outline-none focus:border-sky-400"
          />

          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => exec('bold')}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs font-bold text-slate-200 hover:border-sky-400"
            >
              B
            </button>
            <button
              type="button"
              onClick={() => exec('italic')}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs italic text-slate-200 hover:border-sky-400"
            >
              I
            </button>
            <button
              type="button"
              onClick={() => exec('underline')}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs underline text-slate-200 hover:border-sky-400"
            >
              U
            </button>
            <button
              type="button"
              onClick={() => exec('insertUnorderedList')}
              className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 hover:border-sky-400"
            >
              • List
            </button>
            <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
              <span>Color:</span>
              <input
                type="color"
                defaultValue="#38bdf8"
                onChange={(e) => exec('foreColor', e.target.value)}
                className="h-6 w-8 cursor-pointer bg-transparent"
              />
            </label>
          </div>

          <div
            ref={editorRef}
            contentEditable
            suppressContentEditableWarning
            onInput={(e) => setHtml(e.currentTarget.innerHTML)}
            className="min-h-[150px] rounded border border-slate-700 bg-[#070B12] p-3 text-xs leading-relaxed text-slate-100 outline-none focus:border-sky-400"
            dangerouslySetInnerHTML={{ __html: 'Welcome to <b>New Eden Lens</b>!' }}
          />

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={deploying}
              onClick={() => void deployMotd()}
              className="rounded border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
            >
              {deploying ? 'Deploying...' : 'Deploy MOTD'}
            </button>
            <button
              type="button"
              onClick={downloadJson}
              className="rounded border border-sky-400/60 bg-sky-500/15 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/25"
            >
              Download motd.json
            </button>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(buildJson());
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
              className="rounded border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:border-sky-400"
            >
              {copied ? 'Copied!' : 'Copy JSON'}
            </button>
            {deployStatus && <span className="text-xs text-emerald-300">{deployStatus}</span>}
          </div>
        </div>

        <div>
          <div className="mb-1 text-[11px] uppercase text-slate-400">Live App Preview</div>
          <div className="min-h-[190px] rounded border border-slate-700 bg-[#070B12] p-4">
            <div className="mb-2 border-b border-slate-800 pb-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
              {title || 'Message of the Day'}
            </div>
            <div
              className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
