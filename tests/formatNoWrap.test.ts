import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatIsk, formatSp, formatVolume } from '../src/core/utils/format';

const ROOT_DIR = path.resolve(__dirname, '..');

describe('Non-breaking formatting and numeric nowrap rules', () => {
  it('uses non-breaking space before ISK, m3, and SP units', () => {
    expect(formatIsk(123.22)).toBe('123.22\u00A0ISK');
    expect(formatIsk(1_500_000_000, true)).toBe('1.50B\u00A0ISK');
    expect(formatIsk(Number.NaN)).toBe('0.00\u00A0ISK');
    expect(formatVolume(1250.5)).toBe('1,250.5\u00A0m³');
    expect(formatSp(5_000_000)).toBe('5,000,000\u00A0SP');
  });

  it('enforces white-space: nowrap on .num-mono in photon.css', () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/photon.css'), 'utf8');
    expect(css).toContain('.num-mono');
    expect(css).toContain('white-space: nowrap;');
    expect(css).toContain('textarea.num-mono');
  });
});
