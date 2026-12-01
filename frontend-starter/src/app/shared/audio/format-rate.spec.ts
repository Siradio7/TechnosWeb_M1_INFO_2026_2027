import { describe, it, expect } from 'vitest';
import { formatRate } from './format-rate';

describe('formatRate', () => {
  it.each([
    [0.85, '×0,85'],
    [1, '×1'],
    [1.25, '×1,25'],
    [0.5, '×0,5'],
    [1.5, '×1,5'],
    [1.1, '×1,1'],
    [0.95, '×0,95'],
  ])('%s → %s', (rate, expected) => {
    expect(formatRate(rate)).toBe(expected);
  });

  it('virgule française, jamais de point', () => {
    for (let i = 10; i <= 30; i++) {
      const text = formatRate(i / 20);
      expect(text.startsWith('×')).toBe(true);
      expect(text).not.toContain('.');
    }
  });

  it('au plus deux décimales (erreur de flottant masquée)', () => {
    expect(formatRate(0.8500000000000001)).toBe('×0,85');
    expect(formatRate(17 * 0.05)).toBe('×0,85');
  });
});
