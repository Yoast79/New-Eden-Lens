import { jsonResponse, type Env } from './_shared';

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  try {
    const body = (await context.request.json()) as {
      category?: 'general' | 'bug' | 'feature';
      name?: string;
      contact?: string;
      message?: string;
    };

    const name = (body.name ?? '').trim().slice(0, 80);
    const contact = (body.contact ?? '').trim().slice(0, 120);
    const message = (body.message ?? '').trim().slice(0, 1800);
    const category = body.category === 'bug' || body.category === 'feature' ? body.category : 'general';

    if (!message || message.length < 3) {
      return jsonResponse({ ok: false, error: 'Please enter a message.' }, 400);
    }

    const envWithHooks = context.env as Env & {
      DISCORD_CONTACT_WEBHOOK_URL?: string;
      DISCORD_BUG_WEBHOOK_URL?: string;
      DISCORD_FEATURE_WEBHOOK_URL?: string;
    };

    const webhookUrl =
      category === 'bug'
        ? envWithHooks.DISCORD_BUG_WEBHOOK_URL
        : category === 'feature'
          ? envWithHooks.DISCORD_FEATURE_WEBHOOK_URL
          : envWithHooks.DISCORD_CONTACT_WEBHOOK_URL;

    if (!webhookUrl) {
      return jsonResponse(
        { ok: false, error: 'Contact webhook is not configured on the server.' },
        503
      );
    }

    const titleMap = {
      general: 'General Contact Message',
      bug: 'Bug Report',
      feature: 'Feature Request'
    };
    const colorMap = {
      general: 0x38bdf8,
      bug: 0xf43f5e,
      feature: 0xa855f7
    };

    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        embeds: [
          {
            title: titleMap[category],
            description: message,
            color: colorMap[category],
            fields: [
              { name: 'Pilot / Name', value: name || 'Anonymous', inline: true },
              { name: 'Contact', value: contact || 'Not provided', inline: true }
            ],
            footer: { text: 'New Eden Lens • Website Contact' },
            timestamp: new Date().toISOString()
          }
        ]
      })
    });

    if (!res.ok) {
      return jsonResponse({ ok: false, error: `Discord returned ${res.status}` }, 502);
    }
    return jsonResponse({ ok: true });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: err instanceof Error ? err.message : 'Failed to send message.' },
      500
    );
  }
};
