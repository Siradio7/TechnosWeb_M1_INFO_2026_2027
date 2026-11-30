import { describe, it, expect } from 'vitest';
import { eqCurvePath } from './eq-curve';

/** Extrait les points [x, y] d'un tracé « M x y L x y … ». */
const points = (d: string): [number, number][] => {
  const tokens = d.trim().split(/\s+/);
  const pts: [number, number][] = [];
  for (let i = 0; i < tokens.length; i += 3) {
    expect(tokens[i]).toBe(i === 0 ? 'M' : 'L');
    pts.push([Number(tokens[i + 1]), Number(tokens[i + 2])]);
  }
  return pts;
};

describe('eqCurvePath', () => {
  it('tableau vide → ligne médiane', () => {
    expect(eqCurvePath([], 280, 56)).toBe('M 0 28 L 280 28');
  });

  it('gains nuls → points sur la ligne médiane', () => {
    expect(eqCurvePath([0, 0, 0], 100, 40)).toBe('M 0 20 L 50 20 L 100 20');
  });

  it('valeurs exactes : +12 en haut, −12 en bas, répartition régulière', () => {
    expect(eqCurvePath([0, 12, -12], 280, 56)).toBe('M 0 28 L 140 0 L 280 56');
  });

  it('y = h/2 − gain·(h/2)/12', () => {
    expect(eqCurvePath([6, -6, 3], 200, 56)).toBe('M 0 14 L 100 42 L 200 21');
    expect(eqCurvePath([3, -3], 10, 10)).toBe('M 0 3.75 L 10 6.25');
  });

  it('un point par gain, x régulièrement répartis de 0 à la largeur', () => {
    const gains = [6, 5, 4, 2, 0, 0, 0, 0, 0, 0];
    const pts = points(eqCurvePath(gains, 90, 56));
    expect(pts.length).toBe(10);
    expect(pts.map((p) => p[0])).toEqual([0, 10, 20, 30, 40, 50, 60, 70, 80, 90]);
    expect(pts[0][1]).toBe(14);
  });

  it('x non entiers arrondis au centième', () => {
    const pts = points(eqCurvePath([0, 0, 0, 0], 100, 20));
    expect(pts.map((p) => p[0])).toEqual([0, 33.33, 66.67, 100]);
  });

  it('gains bornés à ±12', () => {
    expect(eqCurvePath([24, -30], 100, 56)).toBe('M 0 0 L 100 56');
  });

  it('un seul gain → segment horizontal sur toute la largeur', () => {
    expect(eqCurvePath([6], 280, 56)).toBe('M 0 14 L 280 14');
  });

  it('pas de NaN avec des gains non finis', () => {
    const d = eqCurvePath([Number.NaN, 0, Number.POSITIVE_INFINITY], 100, 56);
    expect(d).not.toContain('NaN');
    expect(d).not.toContain('Infinity');
    expect(points(d).every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
  });

  it('commence par M et ne contient que des L ensuite', () => {
    const d = eqCurvePath([1, 2, 3, 4], 300, 60);
    expect(d.startsWith('M ')).toBe(true);
    expect((d.match(/M/g) ?? []).length).toBe(1);
    expect((d.match(/L/g) ?? []).length).toBe(3);
  });
});
