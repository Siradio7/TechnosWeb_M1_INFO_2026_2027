import { describe, it, expect } from 'vitest';
import { EFFECT_REGISTRY, RACK_EFFECT_KINDS } from './effect-registry';
import { CompressorEffect } from './compressor.effect';
import { DelayEffect } from './delay.effect';
import { DistortionEffect } from './distortion.effect';
import { ReverbEffect } from './reverb.effect';
import { ChorusEffect } from './chorus.effect';
import { FlangerEffect } from './flanger.effect';
import { PhaserEffect } from './phaser.effect';
import { TremoloEffect } from './tremolo.effect';
import { BalanceEffect } from './balance.effect';
import { OrbitEffect } from './orbit.effect';
import { BitcrusherEffect } from './bitcrusher.effect';
import { KaraokeEffect } from './karaoke.effect';
import { FakeAudioContext } from '../../testing/fake-audio-context';

describe('EFFECT_REGISTRY', () => {
  it('une entrée par kind, dans RACK_EFFECT_KINDS', () => {
    expect(Object.keys(EFFECT_REGISTRY).sort()).toEqual([
      'balance',
      'bitcrusher',
      'chorus',
      'compressor',
      'delay',
      'distortion',
      'flanger',
      'karaoke',
      'orbit',
      'phaser',
      'reverb',
      'tremolo',
    ]);
    expect(RACK_EFFECT_KINDS).toEqual([
      'compressor',
      'delay',
      'reverb',
      'chorus',
      'flanger',
      'phaser',
      'tremolo',
      'distortion',
      'bitcrusher',
      'balance',
      'orbit',
      'karaoke',
    ]);
    expect(new Set(RACK_EFFECT_KINDS).size).toBe(12);
  });

  it.each([
    ['compressor', CompressorEffect],
    ['delay', DelayEffect],
    ['reverb', ReverbEffect],
    ['chorus', ChorusEffect],
    ['flanger', FlangerEffect],
    ['phaser', PhaserEffect],
    ['tremolo', TremoloEffect],
    ['distortion', DistortionEffect],
    ['balance', BalanceEffect],
    ['orbit', OrbitEffect],
    ['bitcrusher', BitcrusherEffect],
    ['karaoke', KaraokeEffect],
  ] as const)('%s : create renvoie le bon type, cohérent avec paramDefs/defaultMix/label', (kind, cls) => {
    const entry = EFFECT_REGISTRY[kind];
    const ctx = new FakeAudioContext();
    const fx = entry.create(ctx as unknown as BaseAudioContext);
    expect(fx).toBeInstanceOf(cls);
    expect(fx.kind).toBe(kind);
    expect(fx.paramDefs).toBe(entry.paramDefs);
    expect(fx.mix).toBe(entry.defaultMix);
    expect(fx.name).toBe(entry.label);
    for (const def of entry.paramDefs) {
      expect(fx.getParam(def.key)).toBe(def.defaultValue);
      expect(def.min).toBeLessThan(def.max);
      expect(def.defaultValue).toBeGreaterThanOrEqual(def.min);
      expect(def.defaultValue).toBeLessThanOrEqual(def.max);
      expect(def.step).toBeGreaterThan(0);
      expect(def.label.length).toBeGreaterThan(0);
    }
    expect(new Set(entry.paramDefs.map((d) => d.key)).size).toBe(entry.paramDefs.length);
    // les nœuds sont créés dans le contexte fourni
    expect(ctx.createdNodes.length).toBeGreaterThan(4);
    fx.dispose();
  });

  it('deux create() donnent deux instances distinctes avec des id distincts', () => {
    const ctx = new FakeAudioContext() as unknown as BaseAudioContext;
    const a = EFFECT_REGISTRY.delay.create(ctx);
    const b = EFFECT_REGISTRY.delay.create(ctx);
    expect(a).not.toBe(b);
    expect(a.id).not.toBe(b.id);
  });

  it('reverb : 4 presets (small-room, hall, cathedral, plate), noms uniques, labels non vides', () => {
    const presets = EFFECT_REGISTRY.reverb.presets ?? [];
    expect(presets.map((p) => p.name)).toEqual(['small-room', 'hall', 'cathedral', 'plate']);
    expect(new Set(presets.map((p) => p.label)).size).toBe(4);
    for (const p of presets) expect(p.label.trim().length).toBeGreaterThan(0);
  });

  it.each(RACK_EFFECT_KINDS.flatMap((k) => (EFFECT_REGISTRY[k].presets ?? []).map((p) => [k, p.name] as const)))(
    '%s / %s : tous les params du preset existent et sont dans les bornes des paramDefs',
    (kind, name) => {
      const entry = EFFECT_REGISTRY[kind];
      const preset = entry.presets!.find((p) => p.name === name)!;
      expect(Object.keys(preset.params).length).toBeGreaterThan(0);
      for (const [key, v] of Object.entries(preset.params)) {
        const def = entry.paramDefs.find((d) => d.key === key);
        expect(def, `clé ${key}`).toBeDefined();
        expect(Number.isFinite(v)).toBe(true);
        expect(v).toBeGreaterThanOrEqual(def!.min);
        expect(v).toBeLessThanOrEqual(def!.max);
      }
    },
  );

  it('les presets de reverb couvrent tous ses paramètres', () => {
    const keys = EFFECT_REGISTRY.reverb.paramDefs.map((d) => d.key).sort();
    for (const p of EFFECT_REGISTRY.reverb.presets!) expect(Object.keys(p.params).sort()).toEqual(keys);
  });

  it('compresseur, delay, distorsion, balance : pas de presets', () => {
    for (const k of ['compressor', 'delay', 'distortion', 'balance'] as const) {
      expect(EFFECT_REGISTRY[k].presets ?? []).toEqual([]);
    }
  });

  it.each([
    ['chorus', ['light', 'thick'], ['Léger', 'Épais']],
    ['flanger', ['jet', 'metallic'], ['Jet', 'Métallique']],
    ['phaser', ['slow', 'fast'], ['Lent', 'Rapide']],
    ['tremolo', ['soft', 'helicopter'], ['Doux', 'Hélicoptère']],
    ['orbit', ['slow', 'dizzy'], ['Lent', 'Tournis']],
  ] as const)('%s : presets attendus, couvrant tous les paramètres', (kind, names, labels) => {
    const entry = EFFECT_REGISTRY[kind];
    const presets = entry.presets ?? [];
    expect(presets.map((p) => p.name)).toEqual(names);
    expect(presets.map((p) => p.label)).toEqual(labels);
    const keys = entry.paramDefs.map((d) => d.key).sort();
    for (const p of presets) expect(Object.keys(p.params).sort()).toEqual(keys);
  });

  it('orbit : valeurs exactes des presets Lent (0.05, 2) et Tournis (0.5, 1.5)', () => {
    const presets = EFFECT_REGISTRY.orbit.presets!;
    expect(presets.map((p) => p.params)).toEqual([
      { rate: 0.05, radius: 2 },
      { rate: 0.5, radius: 1.5 },
    ]);
  });

  it('labels : balance « Balance », orbit « Son 8D »', () => {
    expect(EFFECT_REGISTRY.balance.label).toBe('Balance');
    expect(EFFECT_REGISTRY.orbit.label).toBe('Son 8D');
  });
});

describe('EFFECT_REGISTRY.primaryParams (UI4)', () => {
  it.each(RACK_EFFECT_KINDS)('%s : 1 à 3 clés distinctes, toutes présentes dans paramDefs', (kind) => {
    const entry = EFFECT_REGISTRY[kind];
    const keys = entry.primaryParams;
    expect(keys).toBeDefined();
    expect(keys!.length).toBeGreaterThanOrEqual(1);
    expect(keys!.length).toBeLessThanOrEqual(3);
    expect(new Set(keys).size).toBe(keys!.length);
    const defKeys = entry.paramDefs.map((d) => d.key);
    for (const k of keys!) expect(defKeys).toContain(k);
  });

  it('valeurs attendues', () => {
    expect(Object.fromEntries(RACK_EFFECT_KINDS.map((k) => [k, EFFECT_REGISTRY[k].primaryParams]))).toEqual({
      compressor: ['threshold', 'ratio', 'makeup'],
      delay: ['time', 'feedback', 'tone'],
      reverb: ['duration', 'tone', 'decay'],
      chorus: ['rate', 'depth', 'delay'],
      flanger: ['rate', 'depth', 'feedback'],
      phaser: ['rate', 'depth', 'feedback'],
      tremolo: ['rate', 'depth'],
      distortion: ['drive', 'tone', 'level'],
      bitcrusher: ['bits', 'downsample'],
      balance: ['pan'],
      orbit: ['rate', 'radius'],
      karaoke: ['strength', 'bassCutoff', 'bassLevel'],
    });
  });
});
