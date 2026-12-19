import fs from 'fs';
import path from 'path';
import { net, protocol } from 'electron';
import { resolveSafeEveImageRequest } from '../utils/imageCacheValidation';

function detectImageMime(buf: Buffer): string {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
    return 'image/jpeg';
  }
  return 'image/png';
}

export function registerEveImageProtocol(userDataDir: string): void {
  const cacheRoot = path.join(userDataDir, 'cache', 'images');
  fs.mkdirSync(cacheRoot, { recursive: true });

  protocol.handle('eve-img', async (request) => {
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

      let remoteRes: globalThis.Response;
      try {
        remoteRes = await fetch(target.remoteUrl, {
          headers: { 'User-Agent': 'NewEdenLens/0.9.2' }
        });
      } catch {
        remoteRes = await net.fetch(target.remoteUrl);
      }

      if (!remoteRes.ok) {
        return new Response(null, { status: remoteRes.status });
      }

      const arrayBuf = await remoteRes.arrayBuffer();
      const buf = Buffer.from(arrayBuf);
      const contentType = remoteRes.headers.get('content-type') ?? detectImageMime(buf);
      fs.writeFileSync(target.localFile, buf);

      return new Response(new Uint8Array(buf), {
        status: 200,
        headers: { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=604800' }
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}
