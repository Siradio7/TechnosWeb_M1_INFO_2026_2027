import { describe, it, expect } from 'vitest';
import { BeatDetector } from './beat-detector';

/** Alimente le détecteur avec un niveau constant pendant `n` images (60 i/s). */
const feed = (d: BeatDetector, energy: number, n: number, t0 = 0): number => {
  let t = t0;
  for (let i = 0; i < n; i++, t += 1000 / 60) d.update(energy, t);
  return t;
};

describe('BeatDetector', () => {
  it('valeurs par défaut : seuil 1.35', () => {
    expect(new BeatDetector().threshold).toBe(1.35);
  });

  it('première mesure (pas d’historique) → pas de battement', () => {
    expect(new BeatDetector().update(1, 0)).toBe(false);
  });

  it('pic au-dessus de 1.35 × moyenne → battement', () => {
    const d = new BeatDetector();
    const t = feed(d, 0.2, 43);
    expect(d.update(0.2 * 1.4, t)).toBe(true);
  });

  it('pic sous le seuil → pas de battement', () => {
    const d = new BeatDetector();
    const t = feed(d, 0.2, 43);
    expect(d.update(0.2 * 1.3, t)).toBe(false);
  });

  it('niveau constant → jamais de battement', () => {
    const d = new BeatDetector();
    let beats = 0;
    for (let i = 0; i < 300; i++) if (d.update(0.5, i * 16)) beats++;
    expect(beats).toBe(0);
  });

  it('énergie nulle (ou NaN, négative) → jamais de battement', () => {
    const d = new BeatDetector();
    const t = feed(d, 0.3, 43);
    expect(d.update(0, t)).toBe(false);
    expect(d.update(NaN, t + 500)).toBe(false);
    expect(d.update(-1, t + 1000)).toBe(false);
    const z = new BeatDetector();
    let beats = 0;
    for (let i = 0; i < 100; i++) if (z.update(0, i * 16)) beats++;
    expect(beats).toBe(0);
  });

  it('après un silence, la première note n’est pas un battement (moyenne nulle)', () => {
    const d = new BeatDetector();
    const t = feed(d, 0, 43);
    expect(d.update(1, t)).toBe(false);
  });

  it('période réfractaire respectée', () => {
    const d = new BeatDetector(1.35, 250);
    const t = feed(d, 0.1, 43);
    expect(d.update(1, t)).toBe(true);
    expect(d.update(1, t + 100)).toBe(false);
    expect(d.update(1, t + 249)).toBe(false);
    // Moyenne remontée : il faut un pic encore plus fort ; l'important est que ≥ 250 ms autorise.
    const d2 = new BeatDetector(1.35, 250);
    const t2 = feed(d2, 0.1, 43);
    expect(d2.update(1, t2)).toBe(true);
    expect(d2.update(1, t2 + 250)).toBe(true);
  });

  it('moyenne glissante d’environ 43 valeurs', () => {
    const d = new BeatDetector();
    let t = feed(d, 1, 43);
    // 43 valeurs faibles chassent complètement les fortes.
    t = feed(d, 0.1, 43, t);
    expect(d.update(0.14, t)).toBe(true);
  });

  it('reset() vide l’historique et la période réfractaire', () => {
    const d = new BeatDetector(1.35, 10_000);
    const t = feed(d, 0.1, 43);
    expect(d.update(1, t)).toBe(true);
    d.reset();
    expect(d.update(1, t + 10)).toBe(false); // historique vide
    expect(d.update(0.1, t + 20)).toBe(false);
    expect(d.update(1, t + 30)).toBe(true); // réfractaire réinitialisée
  });

  it('battement régulier à 10 Hz : au plus 1000/refractoryMs détections par seconde', () => {
    const d = new BeatDetector(1.35, 350);
    let beats = 0;
    for (let f = 0; f < 120; f++) {
      const t = f * (1000 / 60);
      const on = Math.floor(t / 50) % 2 === 0; // 10 Hz
      if (d.update(on ? 0.9 : 0.05, t)) beats++;
    }
    expect(beats).toBeGreaterThan(0);
    expect(beats).toBeLessThanOrEqual(6); // 2 s × ≤ 3/s
  });
});
