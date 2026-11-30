import { describe, it, expect, vi } from 'vitest';
import { createImpulseResponse, generateImpulseSamples } from './impulse-response';
import { FakeAudioBuffer, FakeAudioContext } from '../../testing/fake-audio-context';

/** Générateur déterministe : suite 0, 1/n, 2/n, ... (cyclique). */
const seq = (n = 97) => {
  let i = 0;
  return () => (i++ % n) / n;
};
/** rng constant 0.75 → bruit (0.75·2 − 1) = 0.5. */
const half = () => 0.75;
/** rng constant 1 → bruit = 1 (amplitude max). */
const one = () => 1;

describe('generateImpulseSamples', () => {
  it('un Float32Array par canal (2 par défaut), longueur round((preDelay + duration)·sampleRate)', () => {
    const out = generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0.1, sampleRate: 1000 }, seq());
    expect(out).toHaveLength(2);
    for (const ch of out) {
      expect(ch).toBeInstanceOf(Float32Array);
      expect(ch.length).toBe(1100);
    }
    expect(generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: 1000, channels: 1 }, seq())).toHaveLength(1);
    expect(generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: 1000, channels: 4 }, seq())).toHaveLength(4);
  });

  it('longueur arrondie (pas tronquée)', () => {
    // (0.0013 + 0.1) · 10005 = 1013.5065 → 1014 ; troncature donnerait 1013
    const [ch] = generateImpulseSamples({ duration: 0.1, decay: 3, preDelay: 0.0013, sampleRate: 10005 }, seq());
    expect(ch.length).toBe(Math.round((0.0013 + 0.1) * 10005));
  });

  it('zéros avant preDelay, valeurs non nulles juste après', () => {
    const out = generateImpulseSamples({ duration: 1, decay: 2, preDelay: 0.2, sampleRate: 100 }, half);
    for (const ch of out) {
      expect(Array.from(ch.subarray(0, 20)).every((v) => v === 0)).toBe(true);
      expect(ch[20]).not.toBe(0);
    }
  });

  it('valeurs exactement calculables avec un rng déterministe', () => {
    const sr = 10;
    const [l, r] = generateImpulseSamples({ duration: 1, decay: 2, preDelay: 0.2, sampleRate: sr }, half);
    expect(l.length).toBe(12);
    for (let i = 2; i < 12; i++) {
      const t = (i - 2) / sr;
      const expected = 0.5 * Math.pow(1 - t, 2);
      expect(l[i]).toBeCloseTo(expected, 6);
      expect(r[i]).toBeCloseTo(expected, 6);
    }
    expect(l[2]).toBeCloseTo(0.5, 6);
    expect(l[11]).toBeCloseTo(0.005, 6);
  });

  it('bruit centré : rng 0 → −1, rng 0.5 → 0', () => {
    const [a] = generateImpulseSamples({ duration: 1, decay: 1, preDelay: 0, sampleRate: 10, channels: 1 }, () => 0);
    expect(a[0]).toBeCloseTo(-1, 6);
    const [b] = generateImpulseSamples({ duration: 1, decay: 1, preDelay: 0, sampleRate: 10, channels: 1 }, () => 0.5);
    expect(Array.from(b).every((v) => v === 0)).toBe(true);
  });

  it('canaux décorrélés : tirages distincts par canal', () => {
    const rng = vi.fn(seq(1009));
    const [l, r] = generateImpulseSamples({ duration: 0.5, decay: 3, preDelay: 0, sampleRate: 1000 }, rng);
    expect(rng).toHaveBeenCalledTimes(2 * 500);
    let diff = 0;
    for (let i = 0; i < l.length; i++) if (l[i] !== r[i]) diff++;
    expect(diff).toBeGreaterThan(l.length * 0.9);
  });

  it('Math.random par défaut : valeurs dans [−1, 1], canaux différents', () => {
    const [l, r] = generateImpulseSamples({ duration: 0.5, decay: 3, preDelay: 0, sampleRate: 2000 });
    expect(Array.from(l).every((v) => v >= -1 && v <= 1)).toBe(true);
    expect(Array.from(l)).not.toEqual(Array.from(r));
  });

  it('enveloppe décroissante : |valeur| ≤ enveloppe, dernière valeur ≈ 0', () => {
    const sr = 2000;
    const duration = 1.5;
    const decay = 3;
    const pre = 0.05;
    const out = generateImpulseSamples({ duration, decay, preDelay: pre, sampleRate: sr }, seq(331));
    const preS = Math.round(pre * sr);
    for (const ch of out) {
      for (let i = preS; i < ch.length; i++) {
        const env = Math.pow(Math.max(0, 1 - (i - preS) / sr / duration), decay);
        expect(Math.abs(ch[i])).toBeLessThanOrEqual(env + 1e-6);
      }
      expect(Math.abs(ch[ch.length - 1])).toBeLessThan(1e-6);
    }
    // avec bruit maximal, l'amplitude est monotone décroissante
    const [m] = generateImpulseSamples({ duration, decay, preDelay: 0, sampleRate: sr, channels: 1 }, one);
    for (let i = 1; i < m.length; i++) expect(m[i]).toBeLessThanOrEqual(m[i - 1]);
    expect(m[0]).toBe(1);
  });

  it('decay plus grand → queue plus courte (énergie plus faible à mi-parcours)', () => {
    const at = (decay: number) => generateImpulseSamples({ duration: 1, decay, preDelay: 0, sampleRate: 100, channels: 1 }, one)[0][50];
    expect(at(1)).toBeCloseTo(0.5, 5);
    expect(at(6)).toBeLessThan(at(2));
  });

  it.each([
    ['duration basse', { duration: 0.001, decay: 3, preDelay: 0 }, 0.1 * 1000],
    ['duration négative', { duration: -5, decay: 3, preDelay: 0 }, 0.1 * 1000],
    ['duration haute', { duration: 60, decay: 3, preDelay: 0 }, 10 * 1000],
    ['duration Infinity', { duration: Infinity, decay: 3, preDelay: 0 }, 10 * 1000],
    ['preDelay haut', { duration: 1, decay: 3, preDelay: 3 }, 1.5 * 1000],
    ['preDelay négatif', { duration: 1, decay: 3, preDelay: -1 }, 1 * 1000],
  ])('bornes (%s)', (_l, o, expectedLength) => {
    const [ch] = generateImpulseSamples({ ...o, sampleRate: 1000 }, half);
    expect(ch.length).toBe(expectedLength);
  });

  it('bornes de decay [0.5, 12]', () => {
    const v = (decay: number) => generateImpulseSamples({ duration: 1, decay, preDelay: 0, sampleRate: 10, channels: 1 }, one)[0][5];
    expect(v(0)).toBeCloseTo(Math.pow(0.5, 0.5), 6);
    expect(v(-3)).toBeCloseTo(Math.pow(0.5, 0.5), 6);
    expect(v(100)).toBeCloseTo(Math.pow(0.5, 12), 9);
    expect(v(Infinity)).toBeCloseTo(Math.pow(0.5, 12), 9);
  });

  it('NaN → défauts (duration 2, decay 3, preDelay 0.02)', () => {
    const sr = 1000;
    const a = generateImpulseSamples({ duration: NaN, decay: NaN, preDelay: NaN, sampleRate: sr, channels: 1 }, one);
    const b = generateImpulseSamples({ duration: 2, decay: 3, preDelay: 0.02, sampleRate: sr, channels: 1 }, one);
    expect(a[0].length).toBe(2020);
    expect(a[0]).toEqual(b[0]);
    expect(a[0][19]).toBe(0);
    expect(a[0][20]).toBe(1);
  });

  it.each([0, -44100, NaN])('sampleRate %s → 44100', (sr) => {
    const [ch] = generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: sr, channels: 1 }, half);
    expect(ch.length).toBe(44100);
  });

  it('au moins 1 échantillon', () => {
    const [ch] = generateImpulseSamples({ duration: 0.1, decay: 3, preDelay: 0, sampleRate: 1 }, half);
    expect(ch.length).toBe(1);
  });

  it.each([
    ['duration minimale, decay extrême', { duration: 1e-9, decay: 1e9, preDelay: 0 }],
    ['decay minimal', { duration: 0.1, decay: 1e-9, preDelay: 0.5 }],
    ['tout NaN', { duration: NaN, decay: NaN, preDelay: NaN }],
    ['Infinity', { duration: Infinity, decay: Infinity, preDelay: Infinity }],
    ['-Infinity', { duration: -Infinity, decay: -Infinity, preDelay: -Infinity }],
  ])('jamais de NaN/Infinity dans les échantillons (%s)', (_l, o) => {
    const out = generateImpulseSamples({ ...o, sampleRate: 8000 }, seq());
    for (const ch of out) {
      expect(ch.length).toBeGreaterThan(0);
      expect(ch.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
    }
  });

  it('channels 0 ou négatif → au moins 1 canal', () => {
    expect(generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: 100, channels: 0 }, half)).toHaveLength(1);
    expect(generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: 100, channels: -2 }, half)).toHaveLength(1);
  });

  it('channels NaN → au moins 1 canal (sinon createImpulseResponse plante sur samples[0])', () => {
    const out = generateImpulseSamples({ duration: 1, decay: 3, preDelay: 0, sampleRate: 100, channels: NaN }, half);
    expect(out.length).toBeGreaterThanOrEqual(1);
  });

  it('coût mémoire raisonnable pour la durée max de la réverbération (8 s + 0.2 s à 48 kHz)', () => {
    const out = generateImpulseSamples({ duration: 8, decay: 3, preDelay: 0.2, sampleRate: 48000 }, seq());
    const bytes = out.reduce((n, ch) => n + ch.byteLength, 0);
    expect(out[0].length).toBe(Math.round(8.2 * 48000));
    expect(bytes).toBeLessThan(4 * 1024 * 1024); // ≈ 3.1 Mo
  });
});

describe('createImpulseResponse', () => {
  it('AudioBuffer au sampleRate du contexte, 2 canaux, bonne longueur, données copiées', () => {
    const ctx = new FakeAudioContext();
    ctx.sampleRate = 48000;
    const spy = vi.spyOn(ctx, 'createBuffer');
    const opts = { duration: 0.5, decay: 4, preDelay: 0.01 };
    const buf = createImpulseResponse(ctx as unknown as BaseAudioContext, opts, seq()) as unknown as FakeAudioBuffer;
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(2, Math.round(0.51 * 48000), 48000);
    expect(buf.sampleRate).toBe(48000);
    expect(buf.numberOfChannels).toBe(2);
    expect(buf.length).toBe(24480);
    const expected = generateImpulseSamples({ ...opts, sampleRate: 48000 }, seq());
    expect(buf.getChannelData(0)).toEqual(expected[0]);
    expect(buf.getChannelData(1)).toEqual(expected[1]);
    expect(buf.getChannelData(0)).not.toBe(expected[0]);
  });

  it('respecte channels et le sampleRate du contexte (pas 44100 en dur)', () => {
    const ctx = new FakeAudioContext();
    ctx.sampleRate = 22050;
    const buf = createImpulseResponse(ctx as unknown as BaseAudioContext, { duration: 1, decay: 3, preDelay: 0, channels: 1 }, half);
    expect(buf.numberOfChannels).toBe(1);
    expect(buf.sampleRate).toBe(22050);
    expect(buf.length).toBe(22050);
    expect(buf.getChannelData(0)[0]).toBeCloseTo(0.5, 6);
  });

  it('Math.random utilisé par défaut', () => {
    const ctx = new FakeAudioContext();
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.75);
    const buf = createImpulseResponse(ctx as unknown as BaseAudioContext, { duration: 0.1, decay: 3, preDelay: 0 });
    expect(spy).toHaveBeenCalled();
    expect(buf.getChannelData(1)[0]).toBeCloseTo(0.5, 6);
    spy.mockRestore();
  });
});
