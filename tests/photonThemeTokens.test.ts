import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import tailwindConfig from '../tailwind.config';

const ROOT_DIR = path.resolve(__dirname, '..');

const SOLID_TOKENS = [
  'eve-bg',
  'eve-panel',
  'eve-panel-elevated',
  'eve-border',
  'eve-border-strong',
  'eve-accent',
  'eve-warning',
  'eve-danger',
  'eve-success',
  'eve-text',
  'eve-text-muted'
] as const;

const THEME_IDS = [
  'photon',
  'caldari',
  'amarr',
  'gallente',
  'minmatar',
  'triglavian',
  'soe'
] as const;

function hexToRgbTriplet(hex: string): string {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (/\.(tsx?|html)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe('Photon theme RGB tokens & Tailwind alpha config', () => {
  it('defines matching RGB triplets and accent-muted alpha for all 7 faction themes in photon.css', () => {
    const css = fs.readFileSync(path.join(ROOT_DIR, 'src/styles/photon.css'), 'utf8');

    for (const theme of THEME_IDS) {
      const selectorPattern =
        theme === 'photon'
          ? /:root,\s*\[data-theme='photon'\]\s*\{([^}]*)\}/
          : new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]*)\\}`);
      const blockMatch = css.match(selectorPattern);
      expect(blockMatch, `Missing CSS block for theme ${theme}`).not.toBeNull();
      const block = blockMatch![1];

      const vars = new Map<string, string>();
      for (const match of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) {
        vars.set(match[1], match[2].trim());
      }

      for (const token of SOLID_TOKENS) {
        const hex = vars.get(token);
        const rgb = vars.get(`${token}-rgb`);
        expect(hex, `Missing --${token} in ${theme}`).toBeDefined();
        expect(rgb, `Missing --${token}-rgb in ${theme}`).toBeDefined();
        expect(rgb).toBe(hexToRgbTriplet(hex!));
      }

      const mutedRgba = vars.get('eve-accent-muted');
      const mutedAlpha = vars.get('eve-accent-muted-alpha');
      expect(mutedRgba, `Missing --eve-accent-muted in ${theme}`).toBeDefined();
      expect(mutedAlpha, `Missing --eve-accent-muted-alpha in ${theme}`).toBeDefined();
      const rgbaMatch = mutedRgba!.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)$/);
      expect(rgbaMatch, `Unexpected rgba format for --eve-accent-muted in ${theme}`).not.toBeNull();
      expect(mutedAlpha).toBe(rgbaMatch![1]);
    }
  });

  it('configures every eve.* color in tailwind.config.ts with <alpha-value>', () => {
    const eveColors = (tailwindConfig.theme?.extend?.colors as Record<string, Record<string, string>>)?.eve;
    expect(eveColors).toBeDefined();

    const expectedKeys = [
      'bg',
      'panel',
      'elevated',
      'border',
      'border-strong',
      'accent',
      'accent-muted',
      'warning',
      'danger',
      'success',
      'text',
      'muted'
    ];

    for (const key of expectedKeys) {
      expect(eveColors[key], `Missing eve.${key} in tailwind.config.ts`).toBeDefined();
      expect(eveColors[key]).toContain('<alpha-value>');
    }
  });

  it('contains zero invalid py-0.2 spacing classes in src/ and index.html', () => {
    const files = [...collectSourceFiles(path.join(ROOT_DIR, 'src')), path.join(ROOT_DIR, 'index.html')];
    const offending: string[] = [];

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/\bpy-0\.2\b/.test(content)) {
        offending.push(path.relative(ROOT_DIR, file));
      }
    }

    expect(offending).toEqual([]);
  });
});
