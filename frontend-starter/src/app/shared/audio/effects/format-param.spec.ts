import { describe, it, expect } from 'vitest';
import { formatParam } from './format-param';
import { EffectParamDef } from './effect-param';
import { EFFECT_REGISTRY, RACK_EFFECT_KINDS } from './effect-registry';

const def = (over: Partial<EffectParamDef>): EffectParamDef => ({
  key: 'k',
  label: 'K',
  min: 0,
  max: 1,
  step: 0.01,
  unit: '',
  defaultValue: 0,
  ...over,
});
const MINUS = '−';

describe('formatParam', () => {
  describe('dB', () => {
    const db1 = def({ unit: 'dB', min: -60, max: 0, step: 1 });
    const db05 = def({ unit: 'dB', min: -24, max: 6, step: 0.5 });
    it('signe + pour les positifs, U+2212 pour les négatifs, 0 sans signe', () => {
      expect(formatParam(db1, -24)).toBe(`${MINUS}24 dB`);
      expect(formatParam(db1, 0)).toBe('0 dB');
      expect(formatParam(db05, 3)).toBe('+3.0 dB');
      expect(formatParam(db05, -6.5)).toBe(`${MINUS}6.5 dB`);
      expect(formatParam(db05, -24)).not.toContain('-');
    });
    it('pas de « −0 » quand une petite valeur négative s\'arrondit à zéro', () => {
      expect(formatParam(db1, -0.2)).toBe('0 dB');
    });
    it('pas de « +0 » quand une petite valeur positive s\'arrondit à zéro', () => {
      expect(formatParam(db1, 0.2)).toBe('0 dB');
    });
  });

  describe('Hz / kHz', () => {
    const hz = def({ unit: 'Hz', min: 500, max: 12000, step: 100 });
    const rate = def({ unit: 'Hz', min: 0.05, max: 5, step: 0.05 });
    it('< 1000 en Hz avec les décimales du pas', () => {
      expect(formatParam(hz, 500)).toBe('500 Hz');
      expect(formatParam(rate, 0.25)).toBe('0.25 Hz');
      expect(formatParam(def({ unit: 'Hz', min: 0.1, max: 5, step: 0.1 }), 1.2)).toBe('1.2 Hz');
    });
    it('≥ 1000 en kHz avec une décimale', () => {
      expect(formatParam(hz, 1000)).toBe('1.0 kHz');
      expect(formatParam(hz, 4000)).toBe('4.0 kHz');
      expect(formatParam(hz, 12000)).toBe('12.0 kHz');
      expect(formatParam(hz, 6500)).toBe('6.5 kHz');
    });
  });

  describe('s / ms', () => {
    it('< 1 s en ms, ≥ 1 s en s', () => {
      const time = def({ unit: 's', min: 0.01, max: 2, step: 0.01 });
      expect(formatParam(time, 0.35)).toBe('350 ms');
      expect(formatParam(time, 1)).toBe('1.00 s');
      expect(formatParam(time, 1.5)).toBe('1.50 s');
    });
    it('petits pas : décimales en ms', () => {
      expect(formatParam(def({ unit: 's', min: 0, max: 0.01, step: 0.0005 }), 0.003)).toBe('3.0 ms');
      expect(formatParam(def({ unit: 's', min: 0, max: 0.004, step: 0.0001 }), 0.0015)).toBe('1.5 ms');
      expect(formatParam(def({ unit: 's', min: 0, max: 1, step: 0.001 }), 0.003)).toBe('3 ms');
    });
  });

  it('ratio « 4.0:1 »', () => {
    const ratio = def({ unit: ':1', min: 1, max: 20, step: 0.5 });
    expect(formatParam(ratio, 4)).toBe('4.0:1');
    expect(formatParam(ratio, 20)).toBe('20.0:1');
    expect(formatParam(ratio, 4.5)).toBe('4.5:1');
  });

  describe('sans unité', () => {
    it('[0, 1] → pourcentage', () => {
      expect(formatParam(def({ min: 0, max: 0.95 }), 0.4)).toBe('40 %');
      expect(formatParam(def({ min: 0, max: 1 }), 1)).toBe('100 %');
      expect(formatParam(def({ min: 0, max: 1 }), 0)).toBe('0 %');
    });
    it('[−1, 1] → pourcentage signé avec U+2212', () => {
      const pan = def({ min: -1, max: 1 });
      expect(formatParam(pan, -0.5)).toBe(`${MINUS}50 %`);
      expect(formatParam(pan, 0.25)).toBe('25 %');
      expect(formatParam(pan, 0)).toBe('0 %');
      expect(formatParam(pan, -0.001)).toBe('0 %');
    });
    it('autre plage → nombre brut', () => {
      expect(formatParam(def({ min: 0, max: 100, step: 1 }), 30)).toBe('30');
      expect(formatParam(def({ min: 1, max: 10, step: 0.1 }), 3)).toBe('3.0');
    });
  });

  describe('F11 : bits et ×', () => {
    const bits = def({ unit: 'bits', min: 1, max: 16, step: 1, defaultValue: 8 });
    const times = def({ unit: '×', min: 1, max: 32, step: 1, defaultValue: 4 });
    it('« 8 bits »', () => {
      expect(formatParam(bits, 8)).toBe('8 bits');
      expect(formatParam(bits, 1)).toBe('1 bits');
      expect(formatParam(bits, 16)).toBe('16 bits');
      expect(formatParam(bits, NaN)).toBe('8 bits');
    });
    it('« ×4 » (sans espace)', () => {
      expect(formatParam(times, 4)).toBe('×4');
      expect(formatParam(times, 32)).toBe('×32');
      expect(formatParam(times, NaN)).toBe('×4');
      expect(formatParam(def({ unit: '×', min: 1, max: 4, step: 0.5 }), 1.5)).toBe('×1.5');
    });
    it('registre : bitcrusher « 8 bits » / « ×4 » par défaut', () => {
      const [b, d] = EFFECT_REGISTRY.bitcrusher.paramDefs;
      expect(formatParam(b, b.defaultValue)).toBe('8 bits');
      expect(formatParam(d, d.defaultValue)).toBe('×4');
    });
    it('registre : karaoké « 150 Hz », « 100 % »', () => {
      const defs = Object.fromEntries(EFFECT_REGISTRY.karaoke.paramDefs.map((x) => [x.key, x]));
      expect(formatParam(defs['bassCutoff'], 150)).toBe('150 Hz');
      expect(formatParam(defs['bassLevel'], 1)).toBe('100 %');
      expect(formatParam(defs['strength'], 0.5)).toBe('50 %');
    });
  });

  it('autres unités telles quelles', () => {
    expect(formatParam(def({ unit: 'm', min: 0.5, max: 5, step: 0.1 }), 2)).toBe('2.0 m');
  });

  it('valeur non finie → valeur par défaut', () => {
    expect(formatParam(def({ unit: 'dB', min: -60, max: 0, step: 1, defaultValue: -24 }), NaN)).toBe(`${MINUS}24 dB`);
  });

  it('tous les paramètres du registre : texte non vide, sans NaN ni tiret ASCII', () => {
    for (const kind of RACK_EFFECT_KINDS) {
      for (const d of EFFECT_REGISTRY[kind].paramDefs) {
        for (const v of [d.min, d.defaultValue, d.max]) {
          const text = formatParam(d, v);
          expect(text).not.toMatch(/NaN|Infinity|-/);
          expect(text.length).toBeGreaterThan(0);
        }
      }
    }
  });
});
