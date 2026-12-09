import { getStoredReleases, jsonResponse, type Env } from './_shared';

async function hashVisitor(ip: string, ua: string): Promise<string> {
  const data = new TextEncoder().encode(`${ip}|${ua}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const onRequestGet = async (context: { env: Env }): Promise<Response> => {
  const releases = await getStoredReleases(context.env);
  let downloads = 0;
  let downloadsToday = 0;
  let downloadsWeek = 0;
  let recentDownloads: Array<{ at: number; version: string; file: string }> = [];
  let pageViews = 0;
  let uniqueTotal = 0;
  let uniqueToday = 0;
  const today = new Date().toISOString().slice(0, 10);

  if (context.env.LENS_KV) {
    const last7Days: string[] = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(Date.now() - i * 86400_000).toISOString().slice(0, 10);
      last7Days.push(`downloads_day:${d}`);
    }

    const [dlRaw, pvRaw, utRaw, uTodayRaw, recentRaw, ...dayRaws] = await Promise.all([
      context.env.LENS_KV.get('downloads'),
      context.env.LENS_KV.get('stats:pageviews'),
      context.env.LENS_KV.get('stats:unique_total'),
      context.env.LENS_KV.get(`stats:unique_today_${today}`),
      context.env.LENS_KV.get('downloads:recent'),
      ...last7Days.map((k) => context.env.LENS_KV!.get(k))
    ]);
    downloads = Number(dlRaw || '0') || 0;
    pageViews = Number(pvRaw || '0') || 0;
    uniqueTotal = Number(utRaw || '0') || 0;
    uniqueToday = Number(uTodayRaw || '0') || 0;
    downloadsToday = Number(dayRaws[0] || '0') || 0;
    downloadsWeek = dayRaws.reduce((sum, raw) => sum + (Number(raw || '0') || 0), 0);
    try {
      if (recentRaw) recentDownloads = JSON.parse(recentRaw);
    } catch {
      recentDownloads = [];
    }
  }

  return jsonResponse({
    downloads,
    downloadsToday,
    downloadsWeek,
    recentDownloads,
    pageViews,
    uniqueTotal,
    uniqueToday,
    releasesCount: releases.length,
    latestRelease: releases[0] ?? null
  });
};

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  if (!context.env.LENS_KV) {
    return jsonResponse({ ok: true });
  }
  try {
    const ip = context.request.headers.get('CF-Connecting-IP') || '0.0.0.0';
    const ua = context.request.headers.get('User-Agent') || 'unknown';
    const visitorHash = await hashVisitor(ip, ua);
    const today = new Date().toISOString().slice(0, 10);

    const pvRaw = await context.env.LENS_KV.get('stats:pageviews');
    const nextPv = (Number(pvRaw || '0') || 0) + 1;
    await context.env.LENS_KV.put('stats:pageviews', String(nextPv));

    const allKey = `uv_all:${visitorHash}`;
    const seenAll = await context.env.LENS_KV.get(allKey);
    if (!seenAll) {
      await context.env.LENS_KV.put(allKey, '1');
      const utRaw = await context.env.LENS_KV.get('stats:unique_total');
      await context.env.LENS_KV.put('stats:unique_total', String((Number(utRaw || '0') || 0) + 1));
    }

    const dayKey = `uv_day:${today}:${visitorHash}`;
    const seenDay = await context.env.LENS_KV.get(dayKey);
    if (!seenDay) {
      await context.env.LENS_KV.put(dayKey, '1', { expirationTtl: 86400 * 2 });
      const uTodayKey = `stats:unique_today_${today}`;
      const uTodayRaw = await context.env.LENS_KV.get(uTodayKey);
      await context.env.LENS_KV.put(uTodayKey, String((Number(uTodayRaw || '0') || 0) + 1), {
        expirationTtl: 86400 * 2
      });
    }
  } catch {
    // ignore KV errors
  }
  return jsonResponse({ ok: true });
};
