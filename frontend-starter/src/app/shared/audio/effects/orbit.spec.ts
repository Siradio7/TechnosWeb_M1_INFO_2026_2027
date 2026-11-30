import { describe, it, expect } from 'vitest';
import { orbitPosition } from './orbit';

describe('orbitPosition', () => {
  it('t = 0 : source devant (x 0, z −radius)', () => {
    const p = orbitPosition(0, 0.1, 2);
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.z).toBeCloseTo(-2, 12);
  });

  it('un quart de tour plus tard : à droite (x = radius, z ≈ 0)', () => {
    const p = orbitPosition(2.5, 0.1, 2); // 1/(4·0.1) = 2.5 s
    expect(p.x).toBeCloseTo(2, 12);
    expect(p.z).toBeCloseTo(0, 12);
  });

  it('demi-tour : derrière (x ≈ 0, z = +radius) ; trois quarts : à gauche', () => {
    const half = orbitPosition(5, 0.1, 2);
    expect(half.x).toBeCloseTo(0, 12);
    expect(half.z).toBeCloseTo(2, 12);
    const tq = orbitPosition(7.5, 0.1, 2);
    expect(tq.x).toBeCloseTo(-2, 12);
    expect(tq.z).toBeCloseTo(0, 12);
  });

  it('période = 1 / rate : retour au point de départ', () => {
    const p = orbitPosition(4, 0.25, 3);
    expect(p.x).toBeCloseTo(0, 10);
    expect(p.z).toBeCloseTo(-3, 10);
  });

  it('formule exacte x = r·sin(2π·f·t), z = −r·cos(2π·f·t)', () => {
    const [t, f, r] = [1.234, 0.37, 1.7];
    const a = 2 * Math.PI * f * t;
    expect(orbitPosition(t, f, r)).toEqual({ x: r * Math.sin(a), z: -r * Math.cos(a) });
  });

  it.each([
    [0, 0.1, 2],
    [0.7, 0.1, 2],
    [3.3, 0.5, 1.5],
    [12.9, 1, 5],
    [100.01, 0.02, 0.5],
  ])('t %s, rate %s, radius %s : distance au centre toujours = radius (volume constant)', (t, f, r) => {
    const { x, z } = orbitPosition(t, f, r);
    expect(Math.hypot(x, z)).toBeCloseTo(r, 12);
  });

  it('rate 0 : immobile devant', () => {
    const p = orbitPosition(42, 0, 2);
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.z).toBe(-2);
  });

  describe('NaN → 0', () => {
    it('radius NaN → { x: 0, z: 0 }', () => {
      expect(orbitPosition(1, 0.1, NaN)).toEqual({ x: 0, z: 0 });
    });

    it('rate NaN → { x: 0, z: 0 } (et non z = −radius : la source passe au centre)', () => {
      expect(orbitPosition(1, NaN, 2)).toEqual({ x: 0, z: 0 });
    });

    it('t NaN → { x: 0, z: 0 }', () => {
      expect(orbitPosition(NaN, 0.1, 2)).toEqual({ x: 0, z: 0 });
    });

    it('t ou rate infini → angle infini → { x: 0, z: 0 } (aucun NaN renvoyé)', () => {
      expect(orbitPosition(Infinity, 0.1, 2)).toEqual({ x: 0, z: 0 });
      expect(orbitPosition(1, Infinity, 2)).toEqual({ x: 0, z: 0 });
    });

    it('aucun NaN en sortie, quelle que soit la combinaison', () => {
      for (const a of [NaN, 0, 1]) {
        for (const b of [NaN, 0.1]) {
          for (const c of [NaN, 2]) {
            const p = orbitPosition(a, b, c);
            expect(Number.isNaN(p.x)).toBe(false);
            expect(Number.isNaN(p.z)).toBe(false);
          }
        }
      }
    });
  });
});
