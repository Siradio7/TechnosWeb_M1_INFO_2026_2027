import { describe, it, expect } from 'vitest';
import { AMBIENCE_PRESETS } from './ambience-presets';
import { EFFECT_REGISTRY } from './effects/effect-registry';
import { EQ_BANDS, EQ_MAX_DB, EQ_MIN_DB } from './effects/equalizer-bands';
import { MAX_SLOTS } from './effects-rack.service';
import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE } from '../services/player.service';

const byLabel = (label: string) => AMBIENCE_PRESETS.find((p) => p.label === label)!;

describe('AMBIENCE_PRESETS', () => {
  it('6 presets dans l\'ordre : Aucune, Slowed + Reverb, Nightcore, Lo-fi, Concert, Radio', () => {
    expect(AMBIENCE_PRESETS.map((p) => p.label)).toEqual(['Aucune', 'Slowed + Reverb', 'Nightcore', 'Lo-fi', 'Concert', 'Radio']);
  });

  it('noms et libellés uniques, descriptions non vides', () => {
    expect(new Set(AMBIENCE_PRESETS.map((p) => p.name)).size).toBe(AMBIENCE_PRESETS.length);
    expect(new Set(AMBIENCE_PRESETS.map((p) => p.label)).size).toBe(AMBIENCE_PRESETS.length);
    for (const p of AMBIENCE_PRESETS) {
      expect(p.name).toMatch(/^[a-z0-9-]+$/);
      expect(p.description.trim().length).toBeGreaterThan(0);
    }
  });

  describe.each(AMBIENCE_PRESETS.map((p) => [p.label, p] as const))('%s', (_label, p) => {
    it('vitesse dans [0,5 ; 1,5] et multiple de 0,05', () => {
      expect(p.playbackRate).toBeGreaterThanOrEqual(MIN_PLAYBACK_RATE);
      expect(p.playbackRate).toBeLessThanOrEqual(MAX_PLAYBACK_RATE);
      expect(Math.abs(p.playbackRate * 20 - Math.round(p.playbackRate * 20))).toBeLessThan(1e-9);
      expect(typeof p.preservePitch).toBe('boolean');
    });

    it('10 gains finis dans [−12, 12]', () => {
      expect(p.eqGains).toHaveLength(EQ_BANDS.length);
      expect(p.eqGains).toHaveLength(10);
      for (const g of p.eqGains) {
        expect(Number.isFinite(g)).toBe(true);
        expect(g).toBeGreaterThanOrEqual(EQ_MIN_DB);
        expect(g).toBeLessThanOrEqual(EQ_MAX_DB);
      }
    });

    it('pédales de kinds connus, ≤ 8, mix dans [0, 1], params connus et dans les bornes', () => {
      expect(p.rack.length).toBeLessThanOrEqual(MAX_SLOTS);
      for (const fx of p.rack) {
        expect(Object.hasOwn(EFFECT_REGISTRY, fx.kind)).toBe(true);
        if (fx.mix !== undefined) {
          expect(fx.mix).toBeGreaterThanOrEqual(0);
          expect(fx.mix).toBeLessThanOrEqual(1);
        }
        const defs = EFFECT_REGISTRY[fx.kind].paramDefs;
        for (const [key, value] of Object.entries(fx.params ?? {})) {
          const def = defs.find((d) => d.key === key);
          expect(def, `${p.name}/${fx.kind}.${key}`).toBeDefined();
          expect(value).toBeGreaterThanOrEqual(def!.min);
          expect(value).toBeLessThanOrEqual(def!.max);
        }
      }
    });
  });

  it('« Aucune » est neutre : ×1, hauteur conservée, gains nuls, pédalier vide', () => {
    const p = byLabel('Aucune');
    expect(p.playbackRate).toBe(1);
    expect(p.preservePitch).toBe(true);
    expect(p.eqGains.every((g) => g === 0)).toBe(true);
    expect(p.rack).toEqual([]);
  });

  it('« Slowed + Reverb » : ralenti, hauteur non conservée, avec une réverbération', () => {
    const p = byLabel('Slowed + Reverb');
    expect(p.playbackRate).toBeLessThan(1);
    expect(p.preservePitch).toBe(false);
    expect(p.rack.some((fx) => fx.kind === 'reverb')).toBe(true);
  });

  it('« Nightcore » : accéléré, hauteur non conservée', () => {
    const p = byLabel('Nightcore');
    expect(p.playbackRate).toBeGreaterThan(1);
    expect(p.preservePitch).toBe(false);
  });

  it('« Lo-fi » (F11) : distorsion, chorus puis bitcrusher 10 bits ×2 à 50 %', () => {
    const p = byLabel('Lo-fi');
    expect(p.rack.map((fx) => fx.kind)).toEqual(['distortion', 'chorus', 'bitcrusher']);
    expect(p.rack[2]).toEqual({ kind: 'bitcrusher', mix: 0.5, params: { bits: 10, downsample: 2 } });
  });

  it('aucune ambiance n\'utilise le karaoké', () => {
    for (const p of AMBIENCE_PRESETS) expect(p.rack.some((fx) => fx.kind === 'karaoke')).toBe(false);
  });

  it('les presets sont figés en pratique (les tableaux ne sont pas partagés entre presets)', () => {
    const gains = AMBIENCE_PRESETS.map((p) => p.eqGains);
    expect(new Set(gains).size).toBe(gains.length);
  });
});
