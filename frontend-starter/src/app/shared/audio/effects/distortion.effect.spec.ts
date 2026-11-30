import { describe, it, expect, beforeEach } from 'vitest';
import { DISTORTION_DEFAULT_MIX, DISTORTION_PARAMS, DistortionEffect } from './distortion.effect';
import { makeDistortionCurve } from './distortion-curve';
import { FakeAudioContext, FakeBiquadFilterNode, FakeGainNode, FakeWaveShaperNode } from '../../testing/fake-audio-context';

describe('DistortionEffect', () => {
  let ctx: FakeAudioContext;
  let fx: DistortionEffect;
  const shaper = () => ctx.createdNodes.find((n) => n instanceof FakeWaveShaperNode) as FakeWaveShaperNode;
  const tone = () => ctx.createdNodes.find((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode;
  const level = () => tone().connections[0] as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const curve = () => Array.from(shaper().curve!);

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new DistortionEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions, mix 1', () => {
    expect(fx.kind).toBe('distortion');
    expect(fx.name).toBe('Distorsion');
    expect(fx.paramDefs).toBe(DISTORTION_PARAMS);
    const m = Object.fromEntries(DISTORTION_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({ drive: [0, 100, 30], tone: [500, 12000, 6000], level: [-24, 6, -6] });
    expect(DISTORTION_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
  });

  it('topologie : input → WaveShaper → tone (lowpass) → level → wetGain → output', () => {
    expect(input().connections).toContain(shaper());
    expect(shaper().connections).toEqual([tone()]);
    expect(tone().type).toBe('lowpass');
    expect(tone().connections).toHaveLength(1);
    expect(level()).toBeInstanceOf(FakeGainNode);
    expect(level().connections).toHaveLength(1);
    const wet = level().connections[0] as FakeGainNode;
    expect(wet.connections).toEqual([output()]);
  });

  it("oversample '4x' et courbe selon drive par défaut", () => {
    expect(shaper().oversample).toBe('4x');
    expect(shaper().curve).not.toBeNull();
    expect(curve()).toEqual(Array.from(makeDistortionCurve(30)));
  });

  it('valeurs par défaut : tone 6000 Hz, level −6 dB linéaire', () => {
    expect(tone().frequency.value).toBe(6000);
    expect(level().gain.value).toBeCloseTo(Math.pow(10, -6 / 20), 10);
  });

  it('setParam drive recalcule la courbe (bornée)', () => {
    fx.setParam('drive', 80);
    expect(curve()).toEqual(Array.from(makeDistortionCurve(80)));
    fx.setParam('drive', 500);
    expect(curve()).toEqual(Array.from(makeDistortionCurve(100)));
    fx.setParam('drive', NaN);
    expect(curve()).toEqual(Array.from(makeDistortionCurve(30)));
  });

  it('tone et level bornés', () => {
    fx.setParam('tone', 50);
    expect(tone().frequency.value).toBe(500);
    fx.setParam('level', 20);
    expect(level().gain.value).toBeCloseTo(Math.pow(10, 6 / 20), 10);
    fx.setParam('level', -100);
    expect(level().gain.value).toBeCloseTo(Math.pow(10, -24 / 20), 10);
    fx.setParam('level', NaN);
    expect(level().gain.value).toBeCloseTo(Math.pow(10, -6 / 20), 10);
  });

  it('dispose déconnecte tous ses nœuds', () => {
    fx.dispose();
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
