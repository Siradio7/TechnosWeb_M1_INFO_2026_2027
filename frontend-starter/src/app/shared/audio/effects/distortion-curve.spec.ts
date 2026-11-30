import { describe, it, expect } from 'vitest';
import { makeDistortionCurve } from './distortion-curve';

describe('makeDistortionCurve', () => {
  it('longueur 2048 par défaut, ou samples', () => {
    expect(makeDistortionCurve(30)).toHaveLength(2048);
    expect(makeDistortionCurve(30, 513)).toHaveLength(513);
    expect(makeDistortionCurve(30)).toBeInstanceOf(Float32Array);
  });

  it('amount 0 → identité', () => {
    const c = makeDistortionCurve(0, 101);
    for (let i = 0; i < c.length; i++) {
      const x = (i * 2) / (c.length - 1) - 1;
      expect(c[i]).toBeCloseTo(x, 6);
    }
  });

  it.each([10, 30, 100])('amount %s : y = ((1+k/10)x)/(1+(k/10)|x|)', (k) => {
    const c = makeDistortionCurve(k, 257);
    const a = k / 10;
    for (let i = 0; i < c.length; i++) {
      const x = (i * 2) / (c.length - 1) - 1;
      expect(c[i]).toBeCloseTo(((1 + a) * x) / (1 + a * Math.abs(x)), 5);
    }
  });

  it.each([0, 1, 50, 100])('amount %s : impaire, bornée [-1, 1], extrémités ±1, monotone', (k) => {
    const c = makeDistortionCurve(k, 1001);
    const n = c.length;
    expect(c[0]).toBeCloseTo(-1, 6);
    expect(c[n - 1]).toBeCloseTo(1, 6);
    expect(c[(n - 1) / 2]).toBeCloseTo(0, 6);
    for (let i = 0; i < n; i++) {
      expect(c[i]).toBeGreaterThanOrEqual(-1);
      expect(c[i]).toBeLessThanOrEqual(1);
      expect(c[i]).toBeCloseTo(-c[n - 1 - i], 6);
      if (i > 0) expect(c[i]).toBeGreaterThanOrEqual(c[i - 1]);
    }
  });

  it('amount borné [0, 100] ; NaN → identité', () => {
    expect(Array.from(makeDistortionCurve(500, 64))).toEqual(Array.from(makeDistortionCurve(100, 64)));
    expect(Array.from(makeDistortionCurve(-5, 64))).toEqual(Array.from(makeDistortionCurve(0, 64)));
    expect(Array.from(makeDistortionCurve(NaN, 64))).toEqual(Array.from(makeDistortionCurve(0, 64)));
    expect(Array.from(makeDistortionCurve(NaN, 64)).some(Number.isNaN)).toBe(false);
  });

  it('plus de drive → courbe plus saturée', () => {
    const lo = makeDistortionCurve(10, 101);
    const hi = makeDistortionCurve(90, 101);
    expect(hi[60]).toBeGreaterThan(lo[60]);
  });
});
