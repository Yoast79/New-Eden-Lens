import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MODULE_COLORS_STORAGE_KEY,
  MODULE_COLORS_UPDATED_EVENT,
  applyModuleColorUpdate,
  clearModuleColors,
  loadModuleColors
} from '@/core/components/ModuleManagerModal';

function installStorageMock() {
  const store = new Map<string, string>();
  const dispatchEvent = vi.fn();

  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear()
  });
  vi.stubGlobal('window', { dispatchEvent });
  vi.stubGlobal('Event', class MockEvent {
    type: string;
    constructor(type: string) {
      this.type = type;
    }
  });

  return { store, dispatchEvent };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ModuleManagerModal color helpers and hook safety', () => {
  beforeEach(() => {
    installStorageMock();
  });

  it('adds, preserves, and deletes module color entries without mutating input', () => {
    const initial = { market: { iconColor: '#ff3b30', textColor: '#38bdf8' } };
    const updated = applyModuleColorUpdate(initial, 'market', 'iconColor', '#00e676');
    expect(updated.market).toEqual({ iconColor: '#00e676', textColor: '#38bdf8' });
    expect(initial.market.iconColor).toBe('#ff3b30');

    const clearedIcon = applyModuleColorUpdate(updated, 'market', 'iconColor', '');
    expect(clearedIcon.market).toEqual({ iconColor: undefined, textColor: '#38bdf8' });

    const clearedBoth = applyModuleColorUpdate(clearedIcon, 'market', 'textColor', '');
    expect(clearedBoth).toEqual({});
  });

  it('loads valid/invalid JSON safely and clears moduleColors on reset', () => {
    localStorage.setItem(MODULE_COLORS_STORAGE_KEY, JSON.stringify({ intel: { iconColor: '#ff9500' } }));
    expect(loadModuleColors()).toEqual({ intel: { iconColor: '#ff9500' } });

    localStorage.setItem(MODULE_COLORS_STORAGE_KEY, '{broken json');
    expect(loadModuleColors()).toEqual({});

    clearModuleColors();
    expect(localStorage.getItem(MODULE_COLORS_STORAGE_KEY)).toBeNull();
    expect((window.dispatchEvent as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]?.type).toBe(
      MODULE_COLORS_UPDATED_EVENT
    );
  });

  it('never calls useState inside displayedModules.map', () => {
    const source = fs.readFileSync(
      path.resolve(__dirname, '../src/core/components/ModuleManagerModal.tsx'),
      'utf8'
    );
    const mapIdx = source.indexOf('displayedModules.map(');
    expect(mapIdx).toBeGreaterThan(-1);
    const afterMap = source.slice(mapIdx);
    expect(afterMap).not.toMatch(/\buseState\s*[<(]/);
  });
});
