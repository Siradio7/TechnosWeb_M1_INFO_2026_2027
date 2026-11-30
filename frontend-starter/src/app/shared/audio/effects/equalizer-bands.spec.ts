import { describe, it, expect } from 'vitest';
import { clampDb, EQ_BANDS, EQ_MAX_DB, EQ_MIN_DB, EQ_PEAKING_Q, EQ_PRESETS } from './equalizer-bands';

describe('equalizer-bands', () => {
  it('définit 10 bandes aux fréquences standard', () => {
    expect(EQ_BANDS.map((b) => b.frequency)).toEqual([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
  });

  it('31 Hz en lowshelf, 16 kHz en highshelf, le reste en peaking', () => {
    expect(EQ_BANDS[0].type).toBe('lowshelf');
    expect(EQ_BANDS[9].type).toBe('highshelf');
    expect(EQ_BANDS.slice(1, 9).every((b) => b.type === 'peaking')).toBe(true);
  });

  it('libellés courts', () => {
    expect(EQ_BANDS.map((b) => b.label)).toEqual(['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']);
  });

  it('constantes Q et bornes', () => {
    expect(EQ_PEAKING_Q).toBe(1.41);
    expect(EQ_MIN_DB).toBe(-12);
    expect(EQ_MAX_DB).toBe(12);
  });

  it('presets flat/bass/vocal/rock/electro, 10 gains dans [-12, 12]', () => {
    expect(Object.keys(EQ_PRESETS).sort()).toEqual(['bass', 'electro', 'flat', 'rock', 'vocal']);
    for (const preset of Object.values(EQ_PRESETS)) {
      expect(preset.gains).toHaveLength(10);
      expect(preset.label.length).toBeGreaterThan(0);
      for (const g of preset.gains) {
        expect(g).toBeGreaterThanOrEqual(-12);
        expect(g).toBeLessThanOrEqual(12);
      }
    }
    expect(EQ_PRESETS.flat.gains.every((g) => g === 0)).toBe(true);
  });

  it('clampDb borne dans [-12, 12] et NaN → 0', () => {
    expect(clampDb(3.5)).toBe(3.5);
    expect(clampDb(20)).toBe(12);
    expect(clampDb(-20)).toBe(-12);
    expect(clampDb(Infinity)).toBe(12);
    expect(clampDb(-Infinity)).toBe(-12);
    expect(clampDb(NaN)).toBe(0);
  });
});
