import { jsonResponse, type Env } from './_shared';

export const onRequestGet = async (context: { env: Env }): Promise<Response> => {
  if (!context.env.LENS_KV) {
    return jsonResponse({ id: '', title: '', message: '' });
  }
  const raw = await context.env.LENS_KV.get('motd:current');
  if (!raw) {
    return jsonResponse({ id: '', title: '', message: '' });
  }
  try {
    return jsonResponse(JSON.parse(raw));
  } catch {
    return jsonResponse({ id: '', title: '', message: '' });
  }
};
