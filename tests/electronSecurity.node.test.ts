import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { resolveSafeEveImageRequest } from '@electron/utils/imageCacheValidation';
import { parseFlatBufferIndexBuffer } from '@electron/services/sde-hardware-tree';
import {
  isReadableDirectory,
  listRegularTxtFiles,
  readFileChunkCapped,
  readRegularFileCapped
} from '@electron/utils/safeLogFs';

describe('resolveSafeEveImageRequest', () => {
  const cacheRoot = path.join(os.tmpdir(), 'nel-img-cache-test');

  it('allows valid EVE image server requests and normalizes paths', () => {
    const res = resolveSafeEveImageRequest('eve-img://types/34/icon?size=64', cacheRoot);
    expect(res).not.toBeNull();
    expect(res?.remoteUrl).toBe('https://images.evetech.net/types/34/icon?size=64');
    expect(res?.localFile.startsWith(path.resolve(cacheRoot) + path.sep)).toBe(true);
  });

  it('blocks path traversal in size, invalid categories, and invalid paths', () => {
    const blocked = [
      'eve-img://types/34/icon?size=/../../../../evil',
      'eve-img://types/34/icon?size=..%2F..%2Fevil',
      'eve-img://types/34/icon?size=9999',
      'eve-img://evil.com/34/icon?size=64',
      'eve-img://types/../../etc/passwd?size=64',
      'eve-img://types/notanumber/icon?size=64',
      'https://images.evetech.net/types/34/icon?size=64'
    ];
    for (const u of blocked) {
      expect(resolveSafeEveImageRequest(u, cacheRoot), `should reject: ${u}`).toBeNull();
    }
  });
});

describe('parseFlatBufferIndexBuffer bounds checking', () => {
  it('rejects truncated or malformed buffers cleanly without hanging', () => {
    expect(() => parseFlatBufferIndexBuffer(Buffer.alloc(4))).toThrow();
    const badOffset = Buffer.alloc(32);
    badOffset.writeInt32LE(999_999, 0);
    expect(() => parseFlatBufferIndexBuffer(badOffset)).toThrow();
  });
});

describe('safeLogFs', () => {
  it('validates directories, caps chunk reads, and preserves UTF-16LE even byte alignment', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nel-safelog-'));
    try {
      const txtPath = path.join(tmpDir, 'chat.txt');
      fs.writeFileSync(txtPath, Buffer.from('Hello EVE', 'utf16le'));

      expect(isReadableDirectory(tmpDir)).toBe(true);
      expect(isReadableDirectory(txtPath)).toBe(false);

      const files = listRegularTxtFiles(tmpDir);
      expect(files).toHaveLength(1);
      expect(files[0].name).toBe('chat.txt');

      // Odd maxBytes (5) must round down to 4 bytes (2 UTF-16LE code units: "He")
      const chunk = readFileChunkCapped(txtPath, 0, 'utf16le', 5);
      expect(chunk).toEqual({ text: 'He', nextOffset: 4 });

      // Tail-capped full read
      const utf8Path = path.join(tmpDir, 'game.txt');
      fs.writeFileSync(utf8Path, '0123456789', 'utf8');
      expect(readRegularFileCapped(utf8Path, 4)).toBe('6789');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
