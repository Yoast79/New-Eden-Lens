import { getStoredReleases, jsonResponse, type Env } from './_shared';

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  const url = new URL(context.request.url);
  const requestedKey = url.searchParams.get('file');
  const releases = await getStoredReleases(context.env);
  const latest = releases[0];
  const r2Key = requestedKey || latest?.r2Key;

  if (context.env.LENS_KV) {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const dayKey = `downloads_day:${today}`;
      const [currentRaw, dayRaw, recentRaw] = await Promise.all([
        context.env.LENS_KV.get('downloads'),
        context.env.LENS_KV.get(dayKey),
        context.env.LENS_KV.get('downloads:recent')
      ]);
      const next = (Number(currentRaw || '0') || 0) + 1;
      const nextDay = (Number(dayRaw || '0') || 0) + 1;
      let recent: Array<{ at: number; version: string; file: string }> = [];
      try {
        if (recentRaw) recent = JSON.parse(recentRaw);
      } catch {
        recent = [];
      }
      recent.unshift({
        at: Date.now(),
        version: latest?.version || 'unknown',
        file: (r2Key || 'redirect').split('/').pop() || 'installer'
      });
      recent = recent.slice(0, 25);

      await Promise.all([
        context.env.LENS_KV.put('downloads', String(next)),
        context.env.LENS_KV.put(dayKey, String(nextDay), { expirationTtl: 86400 * 90 }),
        context.env.LENS_KV.put('downloads:recent', JSON.stringify(recent))
      ]);
    } catch {
      // do not block download on KV write error
    }
  }

  if (r2Key && context.env.LENS_R2) {
    const obj = await context.env.LENS_R2.get(r2Key);
    if (obj && obj.body) {
      const filename = r2Key.split('/').pop() || 'New-Eden-Lens-Setup.exe';
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Content-Length': String(obj.size),
          'Cache-Control': 'public, max-age=3600'
        }
      });
    }
  }

  if (latest?.downloadUrl && latest.downloadUrl !== '/api/download' && !latest.downloadUrl.startsWith('/api/download?')) {
    return Response.redirect(latest.downloadUrl, 302);
  }

  return jsonResponse(
    {
      error: 'No installer file has been uploaded to the R2 bucket yet. Upload an installer in /admin.'
    },
    404
  );
};
