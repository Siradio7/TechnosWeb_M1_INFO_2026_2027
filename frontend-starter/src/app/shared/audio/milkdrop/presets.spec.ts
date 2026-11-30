import { describe, it, expect } from 'vitest';
import { MILKDROP_PRESETS } from './presets';
import { PRESET_BOUNDS, clampPreset } from './milkdrop-preset';

describe('MILKDROP_PRESETS', () => {
  it('6 presets', () => {
    expect(MILKDROP_PRESETS.length).toBe(6);
  });

  it('noms et libellés uniques et non vides', () => {
    const names = MILKDROP_PRESETS.map((p) => p.name);
    const labels = MILKDROP_PRESETS.map((p) => p.label);
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(labels).size).toBe(labels.length);
    for (const p of MILKDROP_PRESETS) {
      expect(p.name.trim()).not.toBe('');
      expect(p.label.trim()).not.toBe('');
    }
  });

  it.each(MILKDROP_PRESETS.map((p) => [p.name, p] as const))('%s : déjà dans PRESET_BOUNDS (clampPreset(p) = p)', (_n, p) => {
    expect(clampPreset(p)).toEqual(p);
  });

  it.each(MILKDROP_PRESETS.map((p) => [p.name, p] as const))('%s : decay < 1, beatFlash ≤ 0.25, waveMode valide', (_n, p) => {
    expect(p.decay).toBeLessThan(1);
    expect(p.beatFlash).toBeLessThanOrEqual(0.25);
    expect([0, 1, 2]).toContain(p.waveMode);
    for (const k of Object.keys(PRESET_BOUNDS) as (keyof typeof PRESET_BOUNDS)[]) {
      expect(Number.isFinite(p[k])).toBe(true);
    }
  });

  it('chroma non amplifiée d’une image à l’autre : (0.98 + 0.02·saturation) × decay < 1', () => {
    // Le shader de warp multiplie la chrominance par uSat = 0.98 + 0.02·saturation puis par decay.
    for (const p of MILKDROP_PRESETS) {
      expect((0.98 + 0.02 * p.saturation) * p.decay).toBeLessThan(1);
    }
  });
});
