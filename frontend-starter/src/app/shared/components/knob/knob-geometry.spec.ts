import { describe, it, expect } from 'vitest';
import { KNOB_STROKE, knobGeometry } from './knob-geometry';

const SIZE = 52;
const C = SIZE / 2;
const R = C - KNOB_STROKE / 2 - 1; // 23
const NEEDLE = R * 0.55;
const at = (deg: number, radius: number) => {
  const a = (deg * Math.PI) / 180;
  return [C + radius * Math.cos(a), C + radius * Math.sin(a)];
};
/** Extrait les nombres d'un tracé SVG. */
const nums = (d: string) => d.match(/-?\d+(\.\d+)?/g)!.map(Number);
/** Angle de l'aiguille, ramené dans [135, 405]. */
const needleDeg = (g: { pointerX: number; pointerY: number }) => {
  let deg = (Math.atan2(g.pointerY - C, g.pointerX - C) * 180) / Math.PI;
  while (deg < 135 - 0.5) deg += 360;
  return deg;
};

describe('knobGeometry', () => {
  it('piste : arc de 270° de 135° à 405° (grand arc, sens horaire)', () => {
    const g = knobGeometry(0.5, 0, 1, SIZE);
    const [mx, my, rx, ry, rot, large, sweep, ex, ey] = nums(g.trackPath);
    const [sx, sy] = at(135, R);
    const [x2, y2] = at(405, R);
    expect(mx).toBeCloseTo(sx, 1);
    expect(my).toBeCloseTo(sy, 1);
    expect([rx, ry, rot, large, sweep]).toEqual([R, R, 0, 1, 1]);
    expect(ex).toBeCloseTo(x2, 1);
    expect(ey).toBeCloseTo(y2, 1);
    // Ouverture en bas : les deux extrémités sont sous le centre, symétriques.
    expect(my).toBeGreaterThan(C);
    expect(ex - C).toBeCloseTo(C - mx, 1);
  });

  it('valeur au minimum : arc de valeur vide, aiguille à 135°', () => {
    const g = knobGeometry(0, 0, 1, SIZE);
    expect(g.valuePath).toBe('');
    expect(needleDeg(g)).toBeCloseTo(135, 0);
  });

  it('valeur au maximum : aiguille à 405° (45°), grand arc', () => {
    const g = knobGeometry(1, 0, 1, SIZE);
    expect(needleDeg(g)).toBeCloseTo(405, 0);
    expect(nums(g.valuePath)[5]).toBe(1);
  });

  it('milieu : aiguille verticale vers le haut (270°), arc de 135° → petit arc', () => {
    const g = knobGeometry(50, 0, 100, SIZE);
    expect(g.pointerX).toBeCloseTo(C, 1);
    expect(g.pointerY).toBeCloseTo(C - NEEDLE, 1);
    const [, , , , , large, sweep, vx, vy] = nums(g.valuePath);
    expect(large).toBe(0);
    expect(sweep).toBe(1);
    expect(vx).toBeCloseTo(C, 1);
    expect(vy).toBeCloseTo(C - R, 1);
  });

  it('drapeau grand arc à partir de 2/3 de la plage (> 180°)', () => {
    expect(nums(knobGeometry(0.66, 0, 1, SIZE).valuePath)[5]).toBe(0);
    expect(nums(knobGeometry(0.67, 0, 1, SIZE).valuePath)[5]).toBe(1);
  });

  it("l'aiguille suit l'angle de la valeur (plage quelconque, négative)", () => {
    for (const [v, deg] of [
      [-60, 135],
      [-45, 202.5],
      [-30, 270],
      [-15, 337.5],
      [0, 405],
    ] as const) {
      const g = knobGeometry(v, -60, 0, SIZE);
      const [x, y] = at(deg, NEEDLE);
      expect(g.pointerX).toBeCloseTo(x, 1);
      expect(g.pointerY).toBeCloseTo(y, 1);
    }
  });

  it('valeur bornée : hors plage = extrémités', () => {
    expect(knobGeometry(-10, 0, 1, SIZE)).toEqual(knobGeometry(0, 0, 1, SIZE));
    expect(knobGeometry(10, 0, 1, SIZE)).toEqual(knobGeometry(1, 0, 1, SIZE));
  });

  it('min = max ou min > max : position 0, pas de NaN', () => {
    for (const g of [knobGeometry(5, 5, 5, SIZE), knobGeometry(3, 5, 1, SIZE)]) {
      expect(g.valuePath).toBe('');
      expect(needleDeg(g)).toBeCloseTo(135, 0);
      expect(JSON.stringify(g)).not.toContain('NaN');
    }
  });

  it('valeur non finie : traitée comme le minimum, pas de NaN', () => {
    for (const v of [NaN, Infinity, -Infinity]) {
      const g = knobGeometry(v, 0, 1, SIZE);
      expect(JSON.stringify(g)).not.toContain('NaN');
      expect(g.valuePath).toBe('');
    }
  });

  it("s'adapte à la taille et arrondit les coordonnées au centième", () => {
    const g = knobGeometry(0.3, 0, 1, 100);
    for (const n of [...nums(g.trackPath), ...nums(g.valuePath), g.pointerX, g.pointerY]) {
      expect(Math.round(n * 100) / 100).toBe(n);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(100);
    }
    expect(nums(g.trackPath)[2]).toBe(50 - KNOB_STROKE / 2 - 1);
  });
});
