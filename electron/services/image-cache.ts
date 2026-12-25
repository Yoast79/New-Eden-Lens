import fs from 'fs';
import path from 'path';
import { net, protocol } from 'electron';
import { resolveSafeEveImageRequest } from '../utils/imageCacheValidation';

export const NEGATIVE_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_NEGATIVE_CACHE_ENTRIES = 5000;

export const FALLBACK_ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">' +
  '<rect x="0.5" y="0.5" width="31" height="31" fill="#1a2130" stroke="#232d3f"/>' +
  '<path d="M16 9l6 3.5v7L16 23l-6-3.5v-7L16 9zm0 7l6-3.5M16 16v7M16 16l-6-3.5" fill="none" stroke="#8b9bb4" stroke-width="1.5" stroke-linejoin="round"/>' +
  '</svg>';

function detectImageMime(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
    return 'image/jpeg';
  }
  return 'image/png';
}

function makeFallbackResponse(): Response {
  return new Response(FALLBACK_ICON_SVG, {
    status: 200,
    headers: {
      'Content-Type': 'image/svg+xml',
      'Cache-Control': 'public, max-age=86400',
      'X-Eve-Img-Fallback': '1'
    }
  });
}

type FetchResult =
  | { kind: 'ok'; buffer: Buffer; contentType: string }
  | { kind: 'missing' }
  | { kind: 'error'; status: number };

export function createEveImageHandler(
  cacheRoot: string,
  fetchImpl?: (url: string, init?: RequestInit) => Promise<globalThis.Response>
): (request: { url: string }) => Promise<Response> {
  const missingCache = new Map<string, number>();
  const inFlight = new Map<string, Promise<FetchResult>>();

  const recordMissing = (key: string) => {
    if (missingCache.size >= MAX_NEGATIVE_CACHE_ENTRIES) {
      const oldest = missingCache.keys().next().value;
      if (oldest !== undefined) missingCache.delete(oldest);
    }
    missingCache.set(key, Date.now() + NEGATIVE_CACHE_TTL_MS);
  };

  return async (request: { url: string }): Promise<Response> => {
    try {
      const target = resolveSafeEveImageRequest(request.url, cacheRoot);
      if (!target) {
        return new Response(null, { status: 400 });
      }

      if (fs.existsSync(target.localFile)) {
        const buf = fs.readFileSync(target.localFile);
        return new Response(new Uint8Array(buf), {
          status: 200,
          headers: {
            'Content-Type': detectImageMime(buf),
            'Cache-Control': 'public, max-age=604800'
          }
        });
      }

      const cachedMissingUntil = missingCache.get(target.remoteUrl);
      if (cachedMissingUntil !== undefined) {
        if (cachedMissingUntil > Date.now()) {
          return makeFallbackResponse();
        }
        missingCache.delete(target.remoteUrl);
      }

      let pending = inFlight.get(target.remoteUrl);
      if (!pending) {
        pending = (async (): Promise<FetchResult> => {
          let remoteRes: globalThis.Response;
          if (fetchImpl) {
            remoteRes = await fetchImpl(target.remoteUrl, {
              headers: { 'User-Agent': 'NewEdenLens/0.9.3' }
            });
          } else {
            try {
              remoteRes = await fetch(target.remoteUrl, {
                headers: { 'User-Agent': 'NewEdenLens/0.9.3' }
              });
            } catch {
              remoteRes = await net.fetch(target.remoteUrl);
            }
          }

          if (remoteRes.status === 404 || remoteRes.status === 410) {
            recordMissing(target.remoteUrl);
            return { kind: 'missing' };
          }

          if (!remoteRes.ok) {
            return { kind: 'error', status: remoteRes.status };
          }

          const arrayBuf = await remoteRes.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          const contentType = remoteRes.headers.get('content-type') ?? detectImageMime(buf);
          fs.mkdirSync(path.dirname(target.localFile), { recursive: true });
          fs.writeFileSync(target.localFile, buf);
          return { kind: 'ok', buffer: buf, contentType };
        })().finally(() => {
          inFlight.delete(target.remoteUrl);
        });
        inFlight.set(target.remoteUrl, pending);
      }

      const result = await pending;
      if (result.kind === 'missing') {
        return makeFallbackResponse();
      }
      if (result.kind === 'error') {
        return new Response(null, { status: result.status });
      }
      return new Response(new Uint8Array(result.buffer), {
        status: 200,
        headers: {
          'Content-Type': result.contentType,
          'Cache-Control': 'public, max-age=604800'
        }
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}

export function registerEveImageProtocol(userDataDir: string): void {
  const cacheRoot = path.join(userDataDir, 'cache', 'images');
  fs.mkdirSync(cacheRoot, { recursive: true });
  protocol.handle('eve-img', createEveImageHandler(cacheRoot));
}
