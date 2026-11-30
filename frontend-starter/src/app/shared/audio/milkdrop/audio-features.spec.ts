import { describe, it, expect } from 'vitest';
import { computeBands, smoothBands, AudioBands } from './audio-features';

/** Remplit les bins dont la fréquence tombe dans [lo, hi[ avec `value`. */
const spectrum = (n: number, sampleRate: number, ranges: [number, number, number][]): Uint8Array => {
  const arr = new Uint8Array(n);
  const binHz = sampleRate / (2 * n);
  for (let i = 0; i < n; i++) {
    const f = i * binHz;
    for (const [lo, hi, v] of ranges) if (f >= lo && f < hi) arr[i] = v;
  }
  return arr;
};

describe('computeBands', () => {
  const SR = 44100;
  const N = 1024;

  it('tableau vide → zéros', () => {
    expect(computeBands(new Uint8Array(0), SR)).toEqual({ bass: 0, mid: 0, treb: 0 });
  });

  it('silence → zéros', () => {
    expect(computeBands(new Uint8Array(N), SR)).toEqual({ bass: 0, mid: 0, treb: 0 });
  });

  it('tout à 255 → 1 partout', () => {
    expect(computeBands(new Uint8Array(N).fill(255), SR)).toEqual({ bass: 1, mid: 1, treb: 1 });
  });

  it('isole chaque bande selon la fréquence i·sr/(2·n)', () => {
    expect(computeBands(spectrum(N, SR, [[20, 250, 255]]), SR)).toEqual({ bass: 1, mid: 0, treb: 0 });
    expect(computeBands(spectrum(N, SR, [[250, 4000, 255]]), SR)).toEqual({ bass: 0, mid: 1, treb: 0 });
    expect(computeBands(spectrum(N, SR, [[4000, 16000, 255]]), SR)).toEqual({ bass: 0, mid: 0, treb: 1 });
  });

  it('les bins < 20 Hz et ≥ 16 kHz sont ignorés', () => {
    const b = computeBands(spectrum(N, SR, [[0, 20, 255], [16000, 30000, 255]]), SR);
    expect(b).toEqual({ bass: 0, mid: 0, treb: 0 });
  });

  it('moyenne /255 des bins de la bande', () => {
    // Moitié des bins de grave à 255, moitié à 0 → 0.5 environ.
    const arr = new Uint8Array(N);
    const binHz = SR / (2 * N);
    const idx: number[] = [];
    for (let i = 0; i < N; i++) if (i * binHz >= 20 && i * binHz < 250) idx.push(i);
    idx.forEach((i, k) => (arr[i] = k % 2 === 0 ? 255 : 0));
    const expected = Math.ceil(idx.length / 2) / idx.length;
    expect(computeBands(arr, SR).bass).toBeCloseTo(expected, 10);
    const arr2 = spectrum(N, SR, [[250, 4000, 51]]);
    expect(computeBands(arr2, SR).mid).toBeCloseTo(0.2, 10);
  });

  it('jamais NaN : sampleRate nul, négatif, NaN, petit tableau sans bin dans la bande', () => {
    const arr = new Uint8Array(N).fill(200);
    for (const sr of [0, -1, NaN, Infinity]) {
      const b = computeBands(arr, sr);
      for (const v of Object.values(b)) {
        expect(Number.isNaN(v)).toBe(false);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
    // 2 bins à 44.1 kHz : 0 Hz et 11025 Hz → seule la bande aiguë a un bin.
    const b = computeBands(new Uint8Array([255, 255]), SR);
    expect(b).toEqual({ bass: 0, mid: 0, treb: 1 });
  });

  it('accepte un simple tableau de nombres, valeurs > 255 bornées à 1', () => {
    const b = computeBands(Array.from({ length: N }, () => 1000), SR);
    expect(b).toEqual({ bass: 1, mid: 1, treb: 1 });
  });
});

describe('smoothBands', () => {
  const z: AudioBands = { bass: 0, mid: 0, treb: 0 };
  const one: AudioBands = { bass: 1, mid: 1, treb: 1 };

  it('montée avec le coefficient attack (0.6 par défaut)', () => {
    const r = smoothBands(z, one);
    expect(r.bass).toBeCloseTo(0.6);
    expect(r.mid).toBeCloseTo(0.6);
    expect(r.treb).toBeCloseTo(0.6);
  });

  it('descente avec le coefficient release (0.15 par défaut)', () => {
    const r = smoothBands(one, z);
    expect(r.bass).toBeCloseTo(0.85);
  });

  it('coefficients personnalisés et bandes indépendantes', () => {
    const r = smoothBands({ bass: 0.5, mid: 0.5, treb: 0.5 }, { bass: 1, mid: 0, treb: 0.5 }, 0.5, 0.25);
    expect(r.bass).toBeCloseTo(0.75);
    expect(r.mid).toBeCloseTo(0.375);
    expect(r.treb).toBeCloseTo(0.5);
  });

  it('borné dans [0,1] même avec des coefficients ou valeurs hors bornes', () => {
    const r = smoothBands(z, { bass: 5, mid: -3, treb: NaN }, 2, 2);
    expect(r.bass).toBe(1);
    expect(r.mid).toBe(0);
    expect(Number.isNaN(r.treb)).toBe(false);
  });

  it('converge vers la cible', () => {
    let b = z;
    for (let i = 0; i < 50; i++) b = smoothBands(b, one);
    expect(b.bass).toBeCloseTo(1, 6);
  });
});
