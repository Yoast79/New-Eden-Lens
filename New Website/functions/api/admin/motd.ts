import { jsonResponse, verifyAdminRequest, type Env } from '../_shared';

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  const authed = await verifyAdminRequest(context.request, context.env);
  if (!authed) return jsonResponse({ error: 'Unauthorized' }, 401);
  if (!context.env.LENS_KV) {
    return jsonResponse({ error: 'LENS_KV must be bound in Cloudflare Pages.' }, 503);
  }

  try {
    const body = (await context.request.json()) as { title?: string; message?: string };
    const message = String(body.message ?? '').trim();
    if (!message) {
      return jsonResponse({ error: 'Message is required.' }, 400);
    }
    const payload = {
      id: `motd-${Date.now()}`,
      title: String(body.title ?? '').trim() || 'Message of the Day',
      message,
      updatedAt: new Date().toISOString()
    };
    await context.env.LENS_KV.put('motd:current', JSON.stringify(payload));
    return jsonResponse({ ok: true, motd: payload });
  } catch (err) {
    return jsonResponse({ error: err instanceof Error ? err.message : 'Failed to save MOTD' }, 500);
  }
};
