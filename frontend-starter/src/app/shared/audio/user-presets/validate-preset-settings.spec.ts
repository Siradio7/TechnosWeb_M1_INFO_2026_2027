import { describe, it, expect } from 'vitest';
import { validatePresetSettings } from './validate-preset-settings';
import { EFFECT_REGISTRY } from '../effects/effect-registry';

const gains = (v: unknown = 0) => Array.from({ length: 10 }, () => v);
const base = (over: Record<string, unknown> = {}) => ({
  playbackRate: 1,
  preservePitch: true,
  eqEnabled: true,
  eqGains: gains(),
  rack: [],
  ...over,
});

describe('validatePresetSettings', () => {
  it('accepte des réglages valides tels quels', () => {
    const s = {
      playbackRate: 0.8,
      preservePitch: false,
      eqEnabled: false,
      eqGains: [1, 2, 3, 4, 5, -1, -2, -3, -4, -5],
      rack: [{ kind: 'delay', enabled: false, mix: 0.5, params: { time: 0.5, feedback: 0.2, tone: 3000 } }],
    };
    expect(validatePresetSettings(s)).toEqual(s);
  });

  it.each([null, undefined, 42, 'x', [], true])('valeur non objet %p → null', (v) => {
    expect(validatePresetSettings(v)).toBeNull();
  });

  it('eqGains absent, non tableau ou ≠ 10 valeurs → null', () => {
    expect(validatePresetSettings(base({ eqGains: undefined }))).toBeNull();
    expect(validatePresetSettings(base({ eqGains: 'abc' }))).toBeNull();
    expect(validatePresetSettings(base({ eqGains: gains().slice(0, 9) }))).toBeNull();
    expect(validatePresetSettings(base({ eqGains: [...gains(), 0] }))).toBeNull();
  });

  it('rack non tableau → null', () => {
    expect(validatePresetSettings(base({ rack: undefined }))).toBeNull();
    expect(validatePresetSettings(base({ rack: {} }))).toBeNull();
    expect(validatePresetSettings(base({ rack: 'delay' }))).toBeNull();
  });

  it('vitesse bornée dans [0.5, 1.5], non finie → 1', () => {
    expect(validatePresetSettings(base({ playbackRate: 0.1 }))!.playbackRate).toBe(0.5);
    expect(validatePresetSettings(base({ playbackRate: 9 }))!.playbackRate).toBe(1.5);
    expect(validatePresetSettings(base({ playbackRate: NaN }))!.playbackRate).toBe(1);
    expect(validatePresetSettings(base({ playbackRate: Infinity }))!.playbackRate).toBe(1);
    expect(validatePresetSettings(base({ playbackRate: '1.2' }))!.playbackRate).toBe(1);
  });

  it('booléens invalides → valeurs par défaut (true)', () => {
    const s = validatePresetSettings(base({ preservePitch: 'non', eqEnabled: 0 }))!;
    expect(s.preservePitch).toBe(true);
    expect(s.eqEnabled).toBe(true);
  });

  it('gains bornés dans [−12, 12], gains invalides → 0', () => {
    const s = validatePresetSettings(base({ eqGains: [-50, 50, NaN, 'x', null, Infinity, 3.5, -12, 12, {}] }))!;
    expect(s.eqGains).toEqual([-12, 12, 0, 0, 0, 0, 3.5, -12, 12, 0]);
  });

  it('kinds inconnus, hérités d\'Object ou non texte ignorés ; entrées non objets ignorées', () => {
    const s = validatePresetSettings(
      base({
        rack: [
          { kind: 'inconnu' },
          { kind: 'toString' },
          { kind: '__proto__' },
          { kind: 'constructor' },
          { kind: 'hasOwnProperty' },
          { kind: 5 },
          null,
          'delay',
          [{ kind: 'delay' }],
          { kind: 'reverb' },
        ],
      }),
    )!;
    expect(s.rack.map((e) => e.kind)).toEqual(['reverb']);
  });

  it('params inconnus ignorés, params connus bornés, params manquants → valeurs par défaut', () => {
    const s = validatePresetSettings(
      base({ rack: [{ kind: 'reverb', params: { duration: 99, decay: -5, tone: 'x', evil: 1, toString: 3 } }] }),
    )!;
    const p = s.rack[0].params;
    expect(Object.keys(p).sort()).toEqual(['decay', 'duration', 'preDelay', 'tone']);
    expect(p['duration']).toBe(8);
    expect(p['decay']).toBe(1);
    expect(p['tone']).toBe(8000);
    expect(p['preDelay']).toBe(0.02);
  });

  it('params hérités (prototype) non utilisés', () => {
    const params = Object.create({ duration: 5 }) as Record<string, number>;
    const s = validatePresetSettings(base({ rack: [{ kind: 'reverb', params }] }))!;
    expect(s.rack[0].params['duration']).toBe(2);
  });

  it('mix borné dans [0, 1], invalide → mix par défaut ; enabled invalide → true', () => {
    const s = validatePresetSettings(
      base({
        rack: [
          { kind: 'delay', mix: 5, enabled: 'oui' },
          { kind: 'delay', mix: -1 },
          { kind: 'delay', mix: NaN },
        ],
      }),
    )!;
    expect(s.rack.map((e) => e.mix)).toEqual([1, 0, EFFECT_REGISTRY.delay.defaultMix]);
    expect(s.rack[0].enabled).toBe(true);
  });

  it('au plus 8 pédales (les entrées invalides ne comptent pas)', () => {
    const rack = [{ kind: 'nope' }, ...Array.from({ length: 12 }, () => ({ kind: 'delay' }))];
    expect(validatePresetSettings(base({ rack }))!.rack).toHaveLength(8);
  });

  it('pollution de prototype via __proto__ dans un JSON : sans effet', () => {
    const json =
      '{"__proto__":{"polluted":1},"playbackRate":1,"preservePitch":true,"eqEnabled":true,' +
      '"eqGains":[0,0,0,0,0,0,0,0,0,0],"rack":[{"kind":"reverb","__proto__":{"x":1},"params":{"__proto__":{"duration":7},"constructor":1}}]}';
    const s = validatePresetSettings(JSON.parse(json))!;
    expect(s.rack[0].params['duration']).toBe(2);
    expect(Object.keys(s.rack[0].params)).not.toContain('constructor');
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
    expect(Object.keys(s).sort()).toEqual(['eqEnabled', 'eqGains', 'playbackRate', 'preservePitch', 'rack']);
  });

  it('renvoie un nouvel objet (pas de partage avec la source)', () => {
    const src = base({ rack: [{ kind: 'delay', params: { time: 1 } }] });
    const s = validatePresetSettings(src)!;
    expect(s.eqGains).not.toBe(src['eqGains']);
    expect(s.rack).not.toBe(src['rack']);
  });
});
