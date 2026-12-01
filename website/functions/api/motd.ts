import { jsonResponse, type Env } from './_shared';

export const onRequestGet = async (context: { env: Env }): Promise<Response> => {
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store'
  };
  if (!context.env.LENS_KV) {
    return new Response(JSON.stringify({ id: '', title: '', message: '' }), { headers });
  }
  const raw = await context.env.LENS_KV.get('motd:current');
  if (!raw) {
    return new Response(JSON.stringify({ id: '', title: '', message: '' }), { headers });
  }
  return new Response(raw, { headers });
};
