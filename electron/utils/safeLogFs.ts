import fs from 'fs';
import path from 'path';

export const MAX_LOG_CHUNK_BYTES = 2 * 1024 * 1024;
export const MAX_FULL_LOG_BYTES = 10 * 1024 * 1024;

export interface RegularTxtFileEntry {
  name: string;
  full: string;
  size: number;
  mtimeMs: number;
}

/**
 * Returns true if `dir` exists and is a readable directory (not a regular file).
 */
export function isReadableDirectory(dir: string | null | undefined): boolean {
  if (!dir) return false;
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Lists regular `.txt` files directly inside `dir`, skipping symlinks and non-regular files.
 */
export function listRegularTxtFiles(dir: string): RegularTxtFileEntry[] {
  if (!isReadableDirectory(dir)) return [];
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const out: RegularTxtFileEntry[] = [];
  for (const name of names) {
    if (!name.toLowerCase().endsWith('.txt')) continue;
    const full = path.join(dir, name);
    try {
      const lstat = fs.lstatSync(full);
      if (!lstat.isFile()) continue;
      out.push({ name, full, size: lstat.size, mtimeMs: lstat.mtimeMs });
    } catch {
      // ignore inaccessible or transiently removed files
    }
  }
  return out;
}

/**
 * Reads up to `maxBytes` from a regular file starting at `offset`.
 * Respects actual `bytesRead` and enforces even byte alignment for UTF-16LE.
 */
export function readFileChunkCapped(
  filePath: string,
  offset: number,
  encoding: 'utf8' | 'utf16le',
  maxBytes = MAX_LOG_CHUNK_BYTES
): { text: string; nextOffset: number } | null {
  try {
    const lstat = fs.lstatSync(filePath);
    if (!lstat.isFile()) return null;

    const fd = fs.openSync(filePath, 'r');
    try {
      const liveSize = fs.fstatSync(fd).size;
      if (liveSize <= offset) {
        return { text: '', nextOffset: liveSize < offset ? liveSize : offset };
      }

      let toRead = Math.min(liveSize - offset, maxBytes);
      if (encoding === 'utf16le') {
        toRead = toRead & ~1;
      }
      if (toRead <= 0) {
        return { text: '', nextOffset: offset };
      }

      const buf = Buffer.alloc(toRead);
      const bytesRead = fs.readSync(fd, buf, 0, toRead, offset);
      const usableBytes = encoding === 'utf16le' ? bytesRead & ~1 : bytesRead;
      if (usableBytes <= 0) {
        return { text: '', nextOffset: offset };
      }

      return {
        text: buf.subarray(0, usableBytes).toString(encoding),
        nextOffset: offset + usableBytes
      };
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/**
 * Reads a regular UTF-8 text file up to `maxBytes` (tailing the last `maxBytes` if larger).
 */
export function readRegularFileCapped(
  filePath: string,
  maxBytes = MAX_FULL_LOG_BYTES
): string | null {
  try {
    const lstat = fs.lstatSync(filePath);
    if (!lstat.isFile()) return null;

    const fd = fs.openSync(filePath, 'r');
    try {
      const size = fs.fstatSync(fd).size;
      if (size <= 0) return '';
      const start = size > maxBytes ? size - maxBytes : 0;
      const toRead = size - start;
      const buf = Buffer.alloc(toRead);
      const bytesRead = fs.readSync(fd, buf, 0, toRead, start);
      return buf.subarray(0, bytesRead).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}
