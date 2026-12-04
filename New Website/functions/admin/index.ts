export const onRequestGet = async (context: { request: Request; next: () => Promise<Response> }): Promise<Response> => {
  const url = new URL(context.request.url);
  url.pathname = '/index.html';
  const res = await fetch(url.toString(), { cf: { cacheTtl: 0 } } as RequestInit);
  const headers = new Headers(res.headers);
  headers.set('Cache-Control', 'no-store, max-age=0');
  return new Response(res.body, { status: 200, headers });
};
