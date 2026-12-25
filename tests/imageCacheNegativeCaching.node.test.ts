import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  net: { fetch: vi.fn() },
  protocol: { handle: vi.fn() }
}));

import { createEveImageHandler } from '@electron/services/image-cache';

const tempDirs: string[] = [];

function createCacheDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-img-cache-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe('eve-img protocol negative caching and deduplication', () => {
  it('returns 200 SVG fallback on upstream 404 and negative-caches subsequent requests', async () => {
    const cacheRoot = createCacheDir();
    const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
    const handler = createEveImageHandler(cacheRoot, fetchMock);

    const res1 = await handler({ url: 'eve-img://types/30486/icon?size=64' });
    expect(res1.status).toBe(200);
    expect(res1.headers.get('Content-Type')).toBe('image/svg+xml');
    expect(res1.headers.get('X-Eve-Img-Fallback')).toBe('1');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const res2 = await handler({ url: 'eve-img://types/30486/icon?size=64' });
    expect(res2.status).toBe(200);
    expect(res2.headers.get('X-Eve-Img-Fallback')).toBe('1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent in-flight requests for the same URL', async () => {
    const cacheRoot = createCacheDir();
    const fetchMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      return new Response(null, { status: 404 });
    });
    const handler = createEveImageHandler(cacheRoot, fetchMock);

    const [a, b, c] = await Promise.all([
      handler({ url: 'eve-img://corporations/1000130/logo?size=32' }),
      handler({ url: 'eve-img://corporations/1000130/logo?size=32' }),
      handler({ url: 'eve-img://corporations/1000130/logo?size=32' })
    ]);
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(c.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not negative-cache transient 503 errors', async () => {
    const cacheRoot = createCacheDir();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), { status: 200 }));
    const handler = createEveImageHandler(cacheRoot, fetchMock);

    const res1 = await handler({ url: 'eve-img://types/587/icon?size=64' });
    expect(res1.status).toBe(503);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const res2 = await handler({ url: 'eve-img://types/587/icon?size=64' });
    expect(res2.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('writes 200 images to disk cache and serves subsequent calls from disk', async () => {
    const cacheRoot = createCacheDir();
    const fetchMock = vi.fn(
      async () =>
        new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
          status: 200,
          headers: { 'Content-Type': 'image/png' }
        })
    );
    const handler = createEveImageHandler(cacheRoot, fetchMock);

    const res1 = await handler({ url: 'eve-img://types/17715/render?size=64' });
    expect(res1.status).toBe(200);
    expect(res1.headers.get('Content-Type')).toBe('image/png');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const res2 = await handler({ url: 'eve-img://types/17715/render?size=64' });
    expect(res2.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
