import { describe, expect, it } from 'vitest';
import { dbToFraction, METER_FLOOR_DB, meterReading, smoothLevel, toDb } from './meter-level';

describe('meter-level', () => {
  it('silence : crête et RMS nulles, plancher en dB', () => {
    const r = meterReading(new Float32Array(128));
    expect(r).toEqual({ peak: 0, rms: 0 });
    expect(toDb(r.rms)).toBe(METER_FLOOR_DB);
    expect(dbToFraction(toDb(0))).toBe(0);
    expect(meterReading([])).toEqual({ peak: 0, rms: 0 });
  });

  it('signal carré ±0.5 : crête 0.5, RMS 0.5 (≈ −6 dB)', () => {
    const r = meterReading([0.5, -0.5, 0.5, -0.5]);
    expect(r.peak).toBe(0.5);
    expect(r.rms).toBeCloseTo(0.5);
    expect(toDb(r.rms)).toBeCloseTo(-6.02, 1);
  });

  it('sinus pleine échelle : RMS ≈ 0.707', () => {
    const s = Array.from({ length: 1000 }, (_, i) => Math.sin((2 * Math.PI * i) / 100));
    expect(meterReading(s).rms).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it('bornes : 0 dB → 1, plancher → 0, au-delà de 1 borné à 0 dB', () => {
    expect(dbToFraction(0)).toBe(1);
    expect(dbToFraction(-30)).toBeCloseTo(0.5);
    expect(toDb(2)).toBe(0);
    expect(toDb(Number.NaN)).toBe(METER_FLOOR_DB);
  });

  it('retombée : montée immédiate, descente limitée', () => {
    expect(smoothLevel(0.2, 0.8)).toBe(0.8);
    expect(smoothLevel(0.8, 0, 0.1)).toBeCloseTo(0.7);
    expect(smoothLevel(0.05, 0, 0.1)).toBe(0);
  });
});
