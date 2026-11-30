import { describe, it, expect } from 'vitest';
import { formatTime } from './format-time';

describe('formatTime', () => {
  it('renvoie 0:00 pour NaN, Infinity ou une valeur négative', () => {
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatTime(Number.POSITIVE_INFINITY)).toBe('0:00');
    expect(formatTime(-1)).toBe('0:00');
  });

  it('formate en m:ss avec zéro de remplissage', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(5)).toBe('0:05');
    expect(formatTime(59.9)).toBe('0:59');
    expect(formatTime(65)).toBe('1:05');
    expect(formatTime(600)).toBe('10:00');
  });

  it('ne passe pas en heures', () => {
    expect(formatTime(3600)).toBe('60:00');
    expect(formatTime(3725)).toBe('62:05');
  });
});
