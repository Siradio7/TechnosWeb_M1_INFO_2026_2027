import { describe, it, expect } from 'vitest';
import { clampParam, EffectParamDef } from './effect-param';

const DEF: EffectParamDef = { key: 'k', label: 'K', min: -10, max: 5, step: 1, unit: 'dB', defaultValue: -2 };

describe('clampParam', () => {
  it('laisse passer une valeur dans les bornes', () => {
    expect(clampParam(DEF, 0)).toBe(0);
    expect(clampParam(DEF, -10)).toBe(-10);
    expect(clampParam(DEF, 5)).toBe(5);
  });

  it('borne au min et au max (y compris ±Infinity)', () => {
    expect(clampParam(DEF, -11)).toBe(-10);
    expect(clampParam(DEF, 99)).toBe(5);
    expect(clampParam(DEF, Infinity)).toBe(5);
    expect(clampParam(DEF, -Infinity)).toBe(-10);
  });

  it('NaN → defaultValue', () => {
    expect(clampParam(DEF, NaN)).toBe(-2);
  });

  it('une valeur non numérique (données externes) → defaultValue', () => {
    expect(clampParam(DEF, 'x' as unknown as number)).toBe(-2);
    expect(clampParam(DEF, undefined as unknown as number)).toBe(-2);
  });
});
