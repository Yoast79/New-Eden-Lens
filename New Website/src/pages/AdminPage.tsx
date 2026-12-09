import { useEffect, useRef, useState } from 'react';
import { Link2, Trash2, Upload } from 'lucide-react';
import { MODULE_LABELS } from '../types/site';
import type { PreviewItem } from './ModulesPage';

function RichTextEditor({
  value,
  onChange,
  placeholder
}: {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
}) {
  const editorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (editorRef.current && editorRef.current.innerHTML !== value) {
      editorRef.current.innerHTML = value;
    }
  }, [value]);

  const exec = (cmd: string, val?: string) => {
    document.execCommand(cmd, false, val);
    if (editorRef.current) onChange(editorRef.current.innerHTML);
  };

  const insertLink = () => {
    const url = window.prompt('Enter URL (https://...):', 'https://');
    if (!url) return;
    exec('createLink', url);
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-1.5">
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
        <button
          type="button"
          onClick={insertLink}
          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-sky-300 hover:border-sky-400"
        >
          <Link2 className="h-3 w-3" />
          Link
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
        onInput={(e) => onChange(e.currentTarget.innerHTML)}
        data-placeholder={placeholder}
        className="min-h-[140px] rounded-xl border border-slate-700 bg-[#070b1a] p-3 text-xs leading-relaxed text-slate-100 outline-none focus:border-sky-400 [&_a]:text-sky-300 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5"
      />
    </div>
  );
}

export function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [siteStats, setSiteStats] = useState<{
    downloads: number;
    downloadsToday?: number;
    downloadsWeek?: number;
    recentDownloads?: Array<{ at: number; version: string; file: string }>;
    pageViews: number;
    uniqueTotal: number;
    uniqueToday: number;
    releasesCount: number;
    latestRelease: { version?: string } | null;
  } | null>(null);
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // Release form
  const [version, setVersion] = useState('v0.8.0');
  const [relTitle, setRelTitle] = useState('');
  const [relNotes, setRelNotes] = useState('');
  const [virusTotalUrl, setVirusTotalUrl] = useState('');
  const [relFile, setRelFile] = useState<File | null>(null);
  const [relMsg, setRelMsg] = useState<string | null>(null);
  const [relProgress, setRelProgress] = useState<string | null>(null);
  const [relBusy, setRelBusy] = useState(false);
  const relFileRef = useRef<HTMLInputElement | null>(null);

  // MOTD form
  const [motdTitle, setMotdTitle] = useState('Message of the Day');
  const [motdMessage, setMotdMessage] = useState('Welcome to <b>New Eden Lens</b>!');
  const [motdMsg, setMotdMsg] = useState<string | null>(null);
  const [motdBusy, setMotdBusy] = useState(false);

  // Screenshot form (bottom)
  const [shotLabel, setShotLabel] = useState<string>(MODULE_LABELS[0]!.label);
  const [shotTitle, setShotTitle] = useState('');
  const [shotDesc, setShotDesc] = useState('');
  const [shotFile, setShotFile] = useState<File | null>(null);
  const [shotMsg, setShotMsg] = useState<string | null>(null);
  const [shotBusy, setShotBusy] = useState(false);
  const [shots, setShots] = useState<PreviewItem[]>([]);
  const shotFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!authed) return;
    void fetch('/api/stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && typeof data === 'object') {
          setSiteStats(data);
        }
      })
      .catch(() => undefined);
  }, [authed]);

  const loadShots = async () => {
    try {
      const r = await fetch('/api/screenshots');
      if (r.ok) {
        const d = await r.json();
        const list = Array.isArray(d) ? d : (d as { screenshots?: PreviewItem[] } | null)?.screenshots;
        if (Array.isArray(list)) setShots(list);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void fetch('/api/admin/session')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && (d as { authenticated?: boolean }).authenticated) {
          setAuthed(true);
          void loadShots();
        }
      })
      .catch(() => undefined);
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const res = await fetch('/api/admin/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password })
    });
    if (res.ok) {
      setAuthed(true);
      setPassword('');
    } else {
      setAuthError('Invalid admin password.');
    }
  };

  const uploadInstallerMultipart = async (file: File): Promise<{ r2Key: string; downloadUrl: string }> => {
    const startRes = await fetch(`/api/admin/upload?action=start&filename=${encodeURIComponent(file.name)}`, {
      method: 'POST'
    });
    const startData = (await startRes.json()) as { ok?: boolean; r2Key?: string; uploadId?: string; error?: string };
    if (!startRes.ok || !startData.ok || !startData.r2Key || !startData.uploadId) {
      throw new Error(startData.error || 'Failed to start multipart upload');
    }

    const CHUNK_SIZE = 25 * 1024 * 1024;
    const totalParts = Math.ceil(file.size / CHUNK_SIZE);
    const parts: Array<{ partNumber: number; etag: string }> = [];

    for (let i = 0; i < totalParts; i++) {
      const partNumber = i + 1;
      setRelProgress(`Uploading part ${partNumber}/${totalParts}...`);
      const chunk = file.slice(i * CHUNK_SIZE, Math.min(file.size, (i + 1) * CHUNK_SIZE));
      const putRes = await fetch(
        `/api/admin/upload?action=part&r2Key=${encodeURIComponent(startData.r2Key)}&uploadId=${encodeURIComponent(startData.uploadId)}&partNumber=${partNumber}`,
        { method: 'PUT', body: chunk }
      );
      const putData = (await putRes.json()) as { ok?: boolean; etag?: string; error?: string };
      if (!putRes.ok || !putData.ok || !putData.etag) {
        throw new Error(putData.error || `Part ${partNumber} failed`);
      }
      parts.push({ partNumber, etag: putData.etag });
    }

    setRelProgress('Finalizing upload...');
    const compRes = await fetch(
      `/api/admin/upload?action=complete&r2Key=${encodeURIComponent(startData.r2Key)}&uploadId=${encodeURIComponent(startData.uploadId)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ parts })
      }
    );
    const compData = (await compRes.json()) as { ok?: boolean; r2Key?: string; downloadUrl?: string; error?: string };
    if (!compRes.ok || !compData.ok || !compData.r2Key || !compData.downloadUrl) {
      throw new Error(compData.error || 'Failed to complete upload');
    }
    return { r2Key: compData.r2Key, downloadUrl: compData.downloadUrl };
  };

  const handleReleaseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRelBusy(true);
    setRelMsg(null);
    setRelProgress(null);
    try {
      let fileSize = '';
      let r2Key: string | undefined;
      let downloadUrl: string | undefined;
      if (relFile) {
        const up = await uploadInstallerMultipart(relFile);
        r2Key = up.r2Key;
        downloadUrl = up.downloadUrl;
        fileSize = `${(relFile.size / (1024 * 1024)).toFixed(1)} MB`;
      }
      const res = await fetch('/api/admin/releases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          version,
          title: relTitle || `Release ${version}`,
          date: new Date().toISOString().slice(0, 10),
          fileSize: fileSize || undefined,
          r2Key,
          downloadUrl,
          virusTotalUrl: virusTotalUrl.trim() || undefined,
          notes: relNotes,
          postToDiscord: true
        })
      });
      const data = (await res.json()) as { ok?: boolean; error?: string; discordPosted?: boolean };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to save release');
      setRelMsg(data.discordPosted ? 'Release published & posted to Discord!' : 'Release published!');
      setRelTitle('');
      setRelNotes('');
      setVirusTotalUrl('');
      setRelFile(null);
    } catch (err) {
      setRelMsg(err instanceof Error ? err.message : 'Error publishing release.');
    } finally {
      setRelBusy(false);
      setRelProgress(null);
    }
  };

  const handleMotdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMotdBusy(true);
    setMotdMsg(null);
    try {
      const res = await fetch('/api/admin/motd', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: motdTitle, message: motdMessage })
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update MOTD');
      setMotdMsg('MOTD deployed live!');
    } catch (err) {
      setMotdMsg(err instanceof Error ? err.message : 'Error deploying MOTD.');
    } finally {
      setMotdBusy(false);
    }
  };

  const handleShotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shotFile) {
      setShotMsg('Please select an image file.');
      return;
    }
    setShotBusy(true);
    setShotMsg(null);
    try {
      const form = new FormData();
      form.append('file', shotFile);
      form.append('label', shotLabel);
      form.append('badge', shotLabel);
      form.append('title', shotTitle || shotLabel);
      form.append('description', shotDesc);
      const res = await fetch('/api/admin/screenshots', { method: 'POST', body: form });
      const data = (await res.json()) as { ok?: boolean; error?: string; screenshots?: PreviewItem[] };
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to upload screenshot');
      if (Array.isArray(data.screenshots)) setShots(data.screenshots);
      else void loadShots();
      setShotMsg('Screenshot uploaded and assigned to ' + shotLabel);
      setShotTitle('');
      setShotDesc('');
      setShotFile(null);
    } catch (err) {
      setShotMsg(err instanceof Error ? err.message : 'Error uploading screenshot.');
    } finally {
      setShotBusy(false);
    }
  };

  if (!authed) {
    return (
      <div className="mx-auto max-w-md">
        <form onSubmit={(e) => void handleLogin(e)} className="nel-glass-neon space-y-4 rounded-2xl p-6">
          <h1 className="text-lg font-bold text-white">Admin Login</h1>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin Password"
            className="w-full rounded-xl border border-slate-700 bg-[#070b1a] px-3.5 py-2.5 text-xs text-white outline-none focus:border-sky-400"
          />
          {authError && <p className="text-xs text-rose-300">{authError}</p>}
          <button
            type="submit"
            className="w-full rounded-xl bg-gradient-to-r from-sky-500 to-purple-600 py-2.5 text-xs font-bold text-white"
          >
            Sign In
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="nel-glass-neon flex items-center justify-between rounded-2xl p-6">
        <h1 className="text-xl font-bold text-white">New Eden Lens Admin</h1>
        <button
          type="button"
          onClick={async () => {
            await fetch('/api/admin/logout', { method: 'POST' });
            setAuthed(false);
          }}
          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
        >
          Logout
        </button>
      </div>

      {/* Site Analytics */}
      {siteStats && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Unique Visitors</div>
            <div className="mt-1 font-mono text-xl font-bold text-sky-300">
              {siteStats.uniqueTotal.toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Unique Today</div>
            <div className="mt-1 font-mono text-xl font-bold text-cyan-300">
              {siteStats.uniqueToday.toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Page Views</div>
            <div className="mt-1 font-mono text-xl font-bold text-slate-200">
              {siteStats.pageViews.toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Downloads Total</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-300">
              {siteStats.downloads.toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Downloads Today</div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-200">
              {(siteStats.downloadsToday ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Downloads (7d)</div>
            <div className="mt-1 font-mono text-xl font-bold text-teal-300">
              {(siteStats.downloadsWeek ?? 0).toLocaleString()}
            </div>
          </div>
          <div className="nel-glass rounded-xl p-4">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Latest Version</div>
            <div className="mt-1 font-mono text-xl font-bold text-amber-300">
              {siteStats.latestRelease?.version ?? '-'} ({siteStats.releasesCount})
            </div>
          </div>
        </div>
      )}

      {siteStats?.recentDownloads && siteStats.recentDownloads.length > 0 && (
        <div className="nel-glass rounded-2xl p-4">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-emerald-300">
            Recent Downloads (Latest {siteStats.recentDownloads.length})
          </div>
          <div className="max-h-40 space-y-1 overflow-y-auto text-xs">
            {siteStats.recentDownloads.map((d, i) => (
              <div
                key={`${d.at}-${i}`}
                className="flex items-center justify-between gap-2 border-b border-slate-800/70 py-1 text-[11px]"
              >
                <span className="font-mono text-slate-400">{new Date(d.at).toLocaleString()}</span>
                <span className="font-mono text-sky-300">{d.version}</span>
                <span className="truncate text-slate-300">{d.file}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 1. Publish Release */}
      <form onSubmit={(e) => void handleReleaseSubmit(e)} className="nel-glass space-y-4 rounded-2xl p-6">
        <h2 className="text-base font-bold text-sky-300">Publish Release &amp; Changelog</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <input
            type="text"
            value={version}
            onChange={(e) => setVersion(e.target.value)}
            placeholder="Version (e.g. v0.8.0)"
            required
            className="rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
          />
          <input
            type="text"
            value={relTitle}
            onChange={(e) => setRelTitle(e.target.value)}
            placeholder="Release Title"
            required
            className="rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
          />
        </div>
        <input
          type="url"
          value={virusTotalUrl}
          onChange={(e) => setVirusTotalUrl(e.target.value)}
          placeholder="VirusTotal Scan URL (optional, e.g. https://www.virustotal.com/gui/file/...)"
          className="w-full rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
        />
        <RichTextEditor value={relNotes} onChange={setRelNotes} placeholder="Changelog notes..." />
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={relFileRef}
            type="file"
            accept=".exe,.zip"
            onChange={(e) => setRelFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => relFileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-sky-400/50 bg-sky-500/15 px-4 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25"
          >
            <Upload className="h-3.5 w-3.5" />
            Choose Installer File
          </button>
          <span className="text-xs text-slate-300">
            {relFile ? `${relFile.name} (${(relFile.size / (1024 * 1024)).toFixed(1)} MB)` : 'No file selected'}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={relBusy}
            className="rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {relBusy ? relProgress || 'Publishing...' : 'Publish Release'}
          </button>
          {relMsg && <span className="text-xs text-emerald-300">{relMsg}</span>}
        </div>
      </form>

      {/* 2. MOTD Builder */}
      <form onSubmit={(e) => void handleMotdSubmit(e)} className="nel-glass space-y-4 rounded-2xl p-6">
        <h2 className="text-base font-bold text-emerald-300">Update App MOTD</h2>
        <input
          type="text"
          value={motdTitle}
          onChange={(e) => setMotdTitle(e.target.value)}
          placeholder="MOTD Title"
          className="w-full rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
        />
        <RichTextEditor value={motdMessage} onChange={setMotdMessage} placeholder="MOTD message..." />
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={motdBusy}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {motdBusy ? 'Deploying...' : 'Deploy MOTD'}
          </button>
          {motdMsg && <span className="text-xs text-emerald-300">{motdMsg}</span>}
        </div>
      </form>

      {/* 3. Upload Gallery Screenshot (Bottom) */}
      <form onSubmit={(e) => void handleShotSubmit(e)} className="nel-glass space-y-4 rounded-2xl p-6">
        <h2 className="text-base font-bold text-purple-300">Upload Gallery Screenshot</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <select
            value={shotLabel}
            onChange={(e) => setShotLabel(e.target.value)}
            className="rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
          >
            {MODULE_LABELS.map((m) => (
              <option key={m.id} value={m.label}>
                {m.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={shotTitle}
            onChange={(e) => setShotTitle(e.target.value)}
            placeholder="Screenshot Title"
            required
            className="rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
          />
        </div>
        <textarea
          rows={2}
          value={shotDesc}
          onChange={(e) => setShotDesc(e.target.value)}
          placeholder="Short description..."
          className="w-full rounded-xl border border-slate-700 bg-[#070b1a] px-3 py-2 text-xs text-white"
        />
        <div className="flex flex-wrap items-center gap-3">
          <input
            ref={shotFileRef}
            type="file"
            accept="image/*"
            onChange={(e) => setShotFile(e.target.files?.[0] ?? null)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => shotFileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-xl border border-purple-400/50 bg-purple-500/15 px-4 py-2 text-xs font-semibold text-purple-200 hover:bg-purple-500/25"
          >
            <Upload className="h-3.5 w-3.5" />
            Choose Image File
          </button>
          <span className="text-xs text-slate-300">{shotFile ? shotFile.name : 'No file selected'}</span>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={shotBusy}
            className="rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
          >
            {shotBusy ? 'Uploading...' : 'Upload Screenshot'}
          </button>
          {shotMsg && <span className="text-xs text-emerald-300">{shotMsg}</span>}
        </div>
      </form>

      {/* 4. Screenshot Manager */}
      <div className="nel-glass space-y-4 rounded-2xl p-6">
        <h2 className="text-base font-bold text-purple-300">Manage Screenshots ({shots.length})</h2>
        {shots.length === 0 ? (
          <p className="text-xs text-slate-400">No screenshots uploaded yet.</p>
        ) : (
          <div className="space-y-3">
            {shots.map((s) => (
              <div
                key={s.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-800 bg-[#070b1a] p-3 sm:flex-row sm:items-center"
              >
                {s.imageUrl && (
                  <img src={s.imageUrl} alt={s.title} className="h-16 w-28 shrink-0 rounded-lg object-cover" />
                )}
                <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-3">
                  <select
                    value={s.destination || s.label || MODULE_LABELS[0]!.label}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShots((prev) => prev.map((x) => (x.id === s.id ? { ...x, destination: val, label: val } : x)));
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0b1128] px-2.5 py-1.5 text-xs text-white"
                  >
                    {MODULE_LABELS.map((m) => (
                      <option key={m.id} value={m.label}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={s.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setShots((prev) => prev.map((x) => (x.id === s.id ? { ...x, title: val } : x)));
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0b1128] px-2.5 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={s.description || ''}
                    placeholder="Description"
                    onChange={(e) => {
                      const val = e.target.value;
                      setShots((prev) => prev.map((x) => (x.id === s.id ? { ...x, description: val } : x)));
                    }}
                    className="rounded-lg border border-slate-700 bg-[#0b1128] px-2.5 py-1.5 text-xs text-white"
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch('/api/admin/screenshots', {
                        method: 'PUT',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          id: s.id,
                          title: s.title,
                          description: s.description,
                          label: s.destination || s.label
                        })
                      });
                      if (r.ok) setShotMsg(`Saved "${s.title}"`);
                    }}
                    className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const r = await fetch(`/api/admin/screenshots?id=${encodeURIComponent(s.id)}`, {
                        method: 'DELETE'
                      });
                      if (r.ok) {
                        setShots((prev) => prev.filter((x) => x.id !== s.id));
                        setShotMsg(`Deleted "${s.title}"`);
                      }
                    }}
                    className="rounded-lg border border-rose-500/40 bg-rose-500/15 p-1.5 text-rose-300 hover:bg-rose-500/30"
                    title="Delete screenshot"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
