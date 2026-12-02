import { describe, it, expect } from 'vitest';
import { computeLevels, computePeaks, normalizePeaks, timeAtX, xAtTime } from './compute-peaks';

const f = (...v: number[]) => new Float32Array(v);
const arr = (a: Float32Array) => Array.from(a);

describe('computePeaks', () => {
  it('max |échantillon| par tranche régulière', () => {
    const p = computePeaks([f(0.1, -0.5, 0.2, 0.3, -0.9, 0.4)], 3);
    expect(arr(p)).toEqual([0.5, 0.3, 0.9].map((x) => Math.fround(x)));
  });

  it('maximum sur tous les canaux', () => {
    const p = computePeaks([f(0.1, 0.1, 0.1, 0.1), f(0, -0.8, 0.6, 0)], 2);
    expect(arr(p)).toEqual([Math.fround(0.8), Math.fround(0.6)]);
  });

  it('canaux de longueurs différentes : pas de lecture hors bornes', () => {
    const p = computePeaks([f(0.2, 0.2, 0.2, 0.7), f(0.5)], 2);
    expect(arr(p)).toEqual([Math.fround(0.5), Math.fround(0.7)]);
  });

  it('la dernière tranche prend le reste', () => {
    // 7 échantillons, 3 tranches de 2 → la dernière couvre les indices 4..6.
    const p = computePeaks([f(0, 0, 0, 0, 0, 0, 0.9)], 3);
    expect(p.length).toBe(3);
    expect(p[2]).toBeCloseTo(0.9);
    expect(p[0]).toBe(0);
  });

  it('plus de tranches que d’échantillons : longueur respectée, pas de NaN', () => {
    const p = computePeaks([f(0.5, -0.25)], 5);
    expect(p.length).toBe(5);
    expect(p[0]).toBe(0.5);
    expect(p[1]).toBe(0.25);
    for (const v of p) expect(Number.isNaN(v)).toBe(false);
    expect(arr(p.slice(2))).toEqual([0, 0, 0]);
  });

  it('buckets ≤ 0, NaN ou pas de données → tableau vide', () => {
    expect(computePeaks([f(0.5)], 0).length).toBe(0);
    expect(computePeaks([f(0.5)], -3).length).toBe(0);
    expect(computePeaks([f(0.5)], NaN).length).toBe(0);
    expect(computePeaks([], 10).length).toBe(0);
    expect(computePeaks([f()], 10).length).toBe(0);
  });

  it('buckets non entier → arrondi inférieur', () => {
    expect(computePeaks([f(1, 1, 1, 1)], 2.7).length).toBe(2);
  });

  it('NaN ignorés, jamais de NaN en sortie', () => {
    const p = computePeaks([f(NaN, 0.3, NaN, NaN)], 2);
    expect(p[0]).toBeCloseTo(0.3);
    expect(p[1]).toBe(0);
  });

  it('valeurs > 1 (et Infinity) bornées à 1', () => {
    const p = computePeaks([f(2, -3, Infinity, 0.5)], 2);
    expect(arr(p)).toEqual([1, 1]);
  });

  it('toutes les valeurs sont dans [0, 1]', () => {
    const data = new Float32Array(10007).map((_, i) => Math.sin(i) * 1.5);
    const p = computePeaks([data], 1000);
    expect(p.length).toBe(1000);
    for (const v of p) expect(v >= 0 && v <= 1).toBe(true);
  });
});

describe('normalizePeaks', () => {
  it('divise par le maximum', () => {
    expect(arr(normalizePeaks(f(0.25, 0.5, 0.125)))).toEqual([0.5, 1, 0.25]);
  });

  it('tableau nul inchangé, tableau vide accepté', () => {
    expect(arr(normalizePeaks(f(0, 0, 0)))).toEqual([0, 0, 0]);
    expect(normalizePeaks(f()).length).toBe(0);
  });

  it('ne modifie pas l’entrée et ne dépasse jamais 1', () => {
    const input = f(0.3, 0.6);
    const out = normalizePeaks(input);
    expect(out).not.toBe(input);
    expect(arr(input)).toEqual([Math.fround(0.3), Math.fround(0.6)]);
    for (const v of out) expect(v).toBeLessThanOrEqual(1);
  });

  it('NaN dans l’entrée → 0, pas de NaN en sortie', () => {
    const out = normalizePeaks(f(NaN, 0.5));
    expect(arr(out)).toEqual([0, 1]);
  });
});

describe('timeAtX / xAtTime', () => {
  it('conversion linéaire', () => {
    expect(timeAtX(50, 200, 120)).toBe(30);
    expect(xAtTime(30, 200, 120)).toBe(50);
  });

  it('bornés', () => {
    expect(timeAtX(-10, 200, 120)).toBe(0);
    expect(timeAtX(500, 200, 120)).toBe(120);
    expect(xAtTime(-5, 200, 120)).toBe(0);
    expect(xAtTime(999, 200, 120)).toBe(200);
  });

  it('largeur 0, durée 0 / NaN / Infinity, x NaN → 0 sans division par zéro', () => {
    for (const [a, w, d] of [
      [10, 0, 120],
      [10, 200, 0],
      [10, 200, NaN],
      [NaN, 200, 120],
      [10, NaN, 120],
    ]) {
      const t = timeAtX(a, w, d);
      const x = xAtTime(a, w, d);
      expect(Number.isFinite(t)).toBe(true);
      expect(Number.isFinite(x)).toBe(true);
    }
    expect(timeAtX(10, 0, 120)).toBe(0);
    expect(xAtTime(10, 200, 0)).toBe(0);
    expect(xAtTime(10, 200, Infinity)).toBe(0);
  });

  it('non-régression : timeAtX avec une durée Infinity renvoie Infinity (non borné)', () => {
    expect(Number.isFinite(timeAtX(10, 200, Infinity))).toBe(true);
  });
});

describe('computeLevels (RMS)', () => {
  it('niveau RMS par tranche : signal carré ±0,5 → 0,5 ; silence → 0', () => {
    const square = Float32Array.from({ length: 400 }, (_, i) => (i % 2 ? 0.5 : -0.5));
    const silence = new Float32Array(400);
    const levels = computeLevels([Float32Array.from([...square, ...silence])], 2);
    expect(levels[0]).toBeCloseTo(0.5, 6);
    expect(levels[1]).toBe(0);
  });

  it('garde du relief là où le maximum sature (morceau très compressé)', () => {
    // Deux tranches qui atteignent toutes deux la pleine échelle, mais avec des énergies différentes.
    const loud = Float32Array.from({ length: 100 }, (_, i) => (i === 0 ? 1 : 0.8));
    const quiet = Float32Array.from({ length: 100 }, (_, i) => (i === 0 ? 1 : 0.1));
    const channels = [Float32Array.from([...loud, ...quiet])];
    const peaks = computePeaks(channels, 2);
    const levels = computeLevels(channels, 2);
    expect(peaks[0]).toBe(peaks[1]);
    expect(levels[0]).toBeGreaterThan(levels[1] * 3);
  });

  it('tous les canaux comptent, NaN ignorés, jamais de NaN, bornes et entrées vides', () => {
    const l = new Float32Array([1, NaN, 1, 1]);
    const r = new Float32Array([0, 0, 0, 0]);
    const levels = computeLevels([l, r], 1);
    expect(levels[0]).toBeCloseTo(Math.sqrt(3 / 7), 6);
    expect(computeLevels([], 10).length).toBe(0);
    expect(computeLevels([l], 0).length).toBe(0);
    expect(computeLevels([new Float32Array([5, -5])], 1)[0]).toBe(1);
  });

  it('les tranches couvrent tout le signal même si sa longueur n’est pas un multiple', () => {
    const s = Float32Array.from({ length: 1003 }, () => 0.5);
    const levels = computeLevels([s], 1000);
    expect(levels.length).toBe(1000);
    for (const v of levels) expect(v).toBeCloseTo(0.5, 6);
  });
});
