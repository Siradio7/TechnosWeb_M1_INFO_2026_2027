import { describe, it, expect } from 'vitest';
import { MilkdropPreset, PRESET_BOUNDS, clampPreset, lerpPreset } from './milkdrop-preset';

const base: MilkdropPreset = {
  name: 'a',
  label: 'A',
  decay: 0.9,
  zoom: 1,
  rotation: 0,
  warpAmount: 0.01,
  warpSpeed: 1,
  hueSpeed: 0.1,
  saturation: 1,
  waveMode: 0,
  waveScale: 1,
  kaleidoSegments: 0,
  bassZoom: 0.02,
  beatFlash: 0.1,
};
const other: MilkdropPreset = {
  ...base,
  name: 'b',
  label: 'B',
  decay: 0.99,
  zoom: 1.1,
  rotation: 0.04,
  warpAmount: 0.05,
  warpSpeed: 3,
  hueSpeed: 0.5,
  saturation: 1.5,
  waveMode: 2,
  waveScale: 2,
  kaleidoSegments: 8,
  bassZoom: 0.1,
  beatFlash: 0.2,
};
const NUMERIC = Object.keys(PRESET_BOUNDS) as (keyof typeof PRESET_BOUNDS)[];

describe('PRESET_BOUNDS', () => {
  it('chaque borne est [min ≤ max] et decay < 1, beatFlash ≤ 0.25', () => {
    for (const k of NUMERIC) {
      const [lo, hi] = PRESET_BOUNDS[k];
      expect(lo).toBeLessThanOrEqual(hi);
    }
    expect(PRESET_BOUNDS.decay[1]).toBeLessThan(1);
    expect(PRESET_BOUNDS.beatFlash[1]).toBeLessThanOrEqual(0.25);
    expect(PRESET_BOUNDS.kaleidoSegments).toEqual([0, 12]);
  });

  it('couvre tous les champs numériques du preset', () => {
    const numericFields = Object.keys(base).filter((k) => !['name', 'label', 'waveMode'].includes(k));
    expect(NUMERIC.sort()).toEqual(numericFields.sort());
  });
});

describe('clampPreset', () => {
  it('preset valide inchangé', () => {
    expect(clampPreset(base)).toEqual(base);
  });

  it('ne modifie pas l’objet d’origine', () => {
    const p = { ...base, decay: 5 };
    clampPreset(p);
    expect(p.decay).toBe(5);
  });

  it('borne chaque champ au min/max', () => {
    const big = Object.fromEntries(NUMERIC.map((k) => [k, 1e6])) as unknown as MilkdropPreset;
    const small = Object.fromEntries(NUMERIC.map((k) => [k, -1e6])) as unknown as MilkdropPreset;
    const hi = clampPreset({ ...base, ...big });
    const lo = clampPreset({ ...base, ...small });
    for (const k of NUMERIC) {
      expect(hi[k]).toBe(PRESET_BOUNDS[k][1]);
      expect(lo[k]).toBe(PRESET_BOUNDS[k][0]);
    }
  });

  it('NaN / Infinity → valeur finie dans les bornes', () => {
    const p = clampPreset({ ...base, decay: NaN, zoom: Infinity, rotation: -Infinity });
    for (const k of NUMERIC) {
      expect(Number.isFinite(p[k])).toBe(true);
      expect(p[k]).toBeGreaterThanOrEqual(PRESET_BOUNDS[k][0]);
      expect(p[k]).toBeLessThanOrEqual(PRESET_BOUNDS[k][1]);
    }
  });

  it('kaleidoSegments arrondi ; < 3 → 0', () => {
    expect(clampPreset({ ...base, kaleidoSegments: 5.6 }).kaleidoSegments).toBe(6);
    expect(clampPreset({ ...base, kaleidoSegments: 5.4 }).kaleidoSegments).toBe(5);
    expect(clampPreset({ ...base, kaleidoSegments: 2.4 }).kaleidoSegments).toBe(0);
    expect(clampPreset({ ...base, kaleidoSegments: 2.6 }).kaleidoSegments).toBe(3);
    expect(clampPreset({ ...base, kaleidoSegments: 1 }).kaleidoSegments).toBe(0);
    expect(clampPreset({ ...base, kaleidoSegments: 40 }).kaleidoSegments).toBe(12);
    expect(clampPreset({ ...base, kaleidoSegments: -4 }).kaleidoSegments).toBe(0);
  });

  it('waveMode invalide → 0', () => {
    expect(clampPreset({ ...base, waveMode: 7 as unknown as 0 }).waveMode).toBe(0);
    expect(clampPreset({ ...base, waveMode: 2 }).waveMode).toBe(2);
  });
});

describe('lerpPreset', () => {
  it('t = 0 → a ; t = 1 → b', () => {
    expect(lerpPreset(base, other, 0)).toEqual(base);
    expect(lerpPreset(base, other, 1)).toEqual(other);
  });

  it('champs numériques interpolés linéairement', () => {
    const m = lerpPreset(base, other, 0.25);
    expect(m.decay).toBeCloseTo(0.9 + 0.09 * 0.25);
    expect(m.zoom).toBeCloseTo(1.025);
    expect(m.warpSpeed).toBeCloseTo(1.5);
    expect(m.beatFlash).toBeCloseTo(0.125);
  });

  it('waveMode, kaleidoSegments, name et label basculent à t ≥ 0.5', () => {
    const early = lerpPreset(base, other, 0.49);
    expect(early.waveMode).toBe(0);
    expect(early.kaleidoSegments).toBe(0);
    expect(early.name).toBe('a');
    const late = lerpPreset(base, other, 0.5);
    expect(late.waveMode).toBe(2);
    expect(late.kaleidoSegments).toBe(8);
    expect(late.name).toBe('b');
  });

  it('t borné dans [0,1] ; NaN → 0', () => {
    expect(lerpPreset(base, other, -3)).toEqual(base);
    expect(lerpPreset(base, other, 7)).toEqual(other);
    expect(lerpPreset(base, other, NaN)).toEqual(base);
  });

  it('ne modifie pas les presets d’entrée', () => {
    const a = { ...base };
    const b = { ...other };
    lerpPreset(a, b, 0.7);
    expect(a).toEqual(base);
    expect(b).toEqual(other);
  });
});
