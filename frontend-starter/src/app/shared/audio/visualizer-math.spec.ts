import { describe, it, expect } from 'vitest';
import { computeBars, computeRms, dbToMeter, rmsToDb } from './visualizer-math';

/** Fréquence de la bin `b` pour `n` bins à `sampleRate`. */
const binFreq = (b: number, n: number, sampleRate = 44100) => (b * sampleRate) / (2 * n);
/** Index de la barre (échelle log 20 Hz – 20 kHz) contenant la fréquence `f`. */
const barIndexOf = (f: number, barCount: number, minHz = 20, maxHz = 20000) =>
  Math.floor((barCount * Math.log(f / minHz)) / Math.log(maxHz / minHz));

const singleBin = (n: number, b: number, v = 255) => {
  const d = new Uint8Array(n);
  d[b] = v;
  return d;
};

describe('computeBars', () => {
  it('renvoie barCount valeurs dans [0, 1]', () => {
    const data = new Uint8Array(1024).map((_, i) => (i * 37) % 256);
    const bars = computeBars(data, 48);
    expect(bars).toHaveLength(48);
    for (const v of bars) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });

  it('barCount <= 0 → []', () => {
    expect(computeBars(new Uint8Array(1024), 0)).toEqual([]);
    expect(computeBars(new Uint8Array(1024), -3)).toEqual([]);
  });

  it('données vides → barCount zéros', () => {
    expect(computeBars(new Uint8Array(0), 5)).toEqual([0, 0, 0, 0, 0]);
    expect(computeBars([], 3)).toEqual([0, 0, 0]);
  });

  it('tout à 255 → toutes les barres à 1 ; tout à 0 → toutes à 0', () => {
    expect(computeBars(new Uint8Array(1024).fill(255), 48).every((v) => v === 1)).toBe(true);
    expect(computeBars(new Uint8Array(1024), 48).every((v) => v === 0)).toBe(true);
  });

  it("une seule bin pleine (~1 kHz) ne remplit que la barre correspondante, moyennée sur ses bins", () => {
    const n = 1024;
    const b = 46; // 46 × 21,53 Hz ≈ 990,5 Hz
    const bars = computeBars(singleBin(n, b), 48);
    const idx = barIndexOf(binFreq(b, n), 48);
    expect(idx).toBe(27);
    const nonZero = bars.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0);
    expect(nonZero).toEqual([27]);
    // barre 27 : [974 Hz ; 1124,7 Hz[ → bins 46 à 52 (7 bins)
    expect(bars[27]).toBeCloseTo(1 / 7, 10);
  });

  it('moyenne des octets /255 des bins de la barre', () => {
    const d = new Uint8Array(1024);
    for (let b = 46; b <= 52; b++) d[b] = 51;
    expect(computeBars(d, 48)[27]).toBeCloseTo(0.2, 10);
  });

  it("barre sans bin → bin la plus proche de la fréquence centrale (basses fréquences)", () => {
    // bin 1 = 21,5 Hz ; barre 0 = [20 ; 23,1[ la contient, barre 1 = [23,1 ; 26,7[ n'en contient aucune
    const bars = computeBars(singleBin(1024, 1), 48);
    expect(bars[0]).toBe(1);
    expect(bars[1]).toBe(1);
    // les hautes fréquences ne sont pas touchées
    expect(bars.slice(20).every((v) => v === 0)).toBe(true);
  });

  it('les fréquences croissent avec l’index de barre (monotonie)', () => {
    const n = 1024;
    let previous = -1;
    for (const b of [3, 10, 25, 50, 100, 200, 400, 800]) {
      const bars = computeBars(singleBin(n, b), 48);
      const lastFull = bars.lastIndexOf(Math.max(...bars));
      expect(lastFull).toBeGreaterThan(previous);
      previous = lastFull;
    }
  });

  it('chaque bin (20 Hz–20 kHz) est comptée dans exactement une barre', () => {
    const n = 1024;
    for (let b = 1; b < n; b++) {
      const f = binFreq(b, n);
      if (f < 20 || f >= 20000) continue;
      const bars = computeBars(singleBin(n, b), 48);
      const idx = barIndexOf(f, 48);
      expect(bars[idx], `bin ${b}`).toBeGreaterThan(0);
    }
  });

  it('sampleRate 48000 : pas de NaN, valeurs bornées, mapping correct', () => {
    const n = 1024;
    const b = 43; // 43 × 23,44 Hz ≈ 1008 Hz
    const bars = computeBars(singleBin(n, b), 48, 48000);
    expect(bars.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
    expect(bars.map((v, i) => (v > 0 ? i : -1)).filter((i) => i >= 0)).toEqual([
      barIndexOf(binFreq(b, n, 48000), 48),
    ]);
  });

  it('maxHz au-delà de Nyquist (sampleRate 8000) : pas de NaN', () => {
    const bars = computeBars(new Uint8Array(256).fill(100), 48, 8000);
    expect(bars.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('petit nombre de bins (fftSize 32) : pas de NaN', () => {
    const bars = computeBars(new Uint8Array(16).fill(200), 48);
    expect(bars.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)).toBe(true);
  });

  it('minHz = 0 : aucune barre NaN (DÉFAUT attendu)', () => {
    const bars = computeBars(new Uint8Array(1024).fill(128), 8, 44100, 0, 20000);
    expect(bars).toHaveLength(8);
    expect(bars.every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe('computeRms', () => {
  it('signal carré ±64 → 0,5', () => {
    const d = new Uint8Array(1024).map((_, i) => (i % 2 ? 192 : 64));
    expect(computeRms(d)).toBeCloseTo(0.5, 12);
  });

  it('signal constant 128 → 0', () => {
    expect(computeRms(new Uint8Array(512).fill(128))).toBe(0);
  });

  it('vide → 0', () => {
    expect(computeRms(new Uint8Array(0))).toBe(0);
    expect(computeRms([])).toBe(0);
  });

  it('pleine échelle → borné à 1', () => {
    expect(computeRms(new Uint8Array(64).fill(0))).toBe(1);
    const r = computeRms(new Uint8Array(64).map((_, i) => (i % 2 ? 255 : 0)));
    expect(r).toBeGreaterThan(0.99);
    expect(r).toBeLessThanOrEqual(1);
  });
});

describe('rmsToDb', () => {
  it('20·log10 avec plancher −60', () => {
    expect(rmsToDb(1)).toBeCloseTo(0, 12);
    expect(rmsToDb(0.1)).toBeCloseTo(-20, 12);
    expect(rmsToDb(0.5)).toBeCloseTo(-6.0206, 4);
    expect(rmsToDb(0.0001)).toBe(-60);
    expect(rmsToDb(0)).toBe(-60);
    expect(rmsToDb(-1)).toBe(-60);
  });
});

describe('dbToMeter', () => {
  it('[−60, 0] → [0, 1] borné', () => {
    expect(dbToMeter(-60)).toBe(0);
    expect(dbToMeter(0)).toBe(1);
    expect(dbToMeter(-30)).toBeCloseTo(0.5, 12);
    expect(dbToMeter(-100)).toBe(0);
    expect(dbToMeter(10)).toBe(1);
  });
});
