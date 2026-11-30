import { describe, it, expect } from 'vitest';
import { EFFECT_REGISTRY, RACK_EFFECT_KINDS } from './effect-registry';
import { CompressorEffect } from './compressor.effect';
import { DelayEffect } from './delay.effect';
import { DistortionEffect } from './distortion.effect';
import { FakeAudioContext } from '../../testing/fake-audio-context';

describe('EFFECT_REGISTRY', () => {
  it('une entrée par kind, dans RACK_EFFECT_KINDS', () => {
    expect(Object.keys(EFFECT_REGISTRY).sort()).toEqual(['compressor', 'delay', 'distortion']);
    expect([...RACK_EFFECT_KINDS].sort()).toEqual(['compressor', 'delay', 'distortion']);
    expect(new Set(RACK_EFFECT_KINDS).size).toBe(3);
  });

  it.each([
    ['compressor', CompressorEffect],
    ['delay', DelayEffect],
    ['distortion', DistortionEffect],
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
  });

  it('deux create() donnent deux instances distinctes avec des id distincts', () => {
    const ctx = new FakeAudioContext() as unknown as BaseAudioContext;
    const a = EFFECT_REGISTRY.delay.create(ctx);
    const b = EFFECT_REGISTRY.delay.create(ctx);
    expect(a).not.toBe(b);
    expect(a.id).not.toBe(b.id);
  });
});
