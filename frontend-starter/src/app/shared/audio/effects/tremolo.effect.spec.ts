import { describe, it, expect, beforeEach } from 'vitest';
import { TREMOLO_DEFAULT_MIX, TREMOLO_PARAMS, TremoloEffect } from './tremolo.effect';
import { FakeAudioContext, FakeGainNode, FakeOscillatorNode } from '../../testing/fake-audio-context';

describe('TremoloEffect', () => {
  let ctx: FakeAudioContext;
  let fx: TremoloEffect;
  const osc = () => ctx.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
  const lfoGain = () => osc().connections[0] as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  /** GainNode modulé : celui dont le gain est la cible du LFO. */
  const amp = () =>
    ctx.createdNodes.find((n) => n instanceof FakeGainNode && lfoGain().connections.includes(n.gain)) as FakeGainNode;
  const range = () => [amp().gain.value - lfoGain().gain.value, amp().gain.value + lfoGain().gain.value];

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new TremoloEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('tremolo');
    expect(fx.name).toBe('Trémolo');
    expect(fx.paramDefs).toBe(TREMOLO_PARAMS);
    const m = Object.fromEntries(TREMOLO_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({ rate: [0.5, 15, 5], depth: [0, 1, 0.6] });
    expect(TREMOLO_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
  });

  it('un oscillateur démarré, LFO connecté au seul gain du GainNode modulé', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeOscillatorNode)).toHaveLength(1);
    expect(osc().started).toBe(true);
    expect(lfoGain().connections).toHaveLength(1);
    expect(amp()).toBeInstanceOf(FakeGainNode);
  });

  it('chemin humide input → amp → wetGain → output', () => {
    expect(input().connections).toContain(amp());
    expect(amp().connections).toHaveLength(1);
    const wet = amp().connections[0] as FakeGainNode;
    expect(wet.connections).toEqual([output()]);
    expect(wet.gain.value).toBeCloseTo(1, 10);
    const dry = input().connections.find((n) => n !== amp()) as FakeGainNode;
    expect(dry.gain.value).toBeCloseTo(0, 10);
  });

  it('valeurs par défaut : rate 5, gain de base 0.7, profondeur LFO 0.3 → gain dans [0.4, 1]', () => {
    expect(osc().frequency.value).toBe(5);
    expect(amp().gain.value).toBeCloseTo(0.7, 12);
    expect(lfoGain().gain.value).toBeCloseTo(0.3, 12);
    const [lo, hi] = range();
    expect(lo).toBeCloseTo(0.4, 12);
    expect(hi).toBeCloseTo(1, 12);
  });

  it.each([0, 0.25, 0.5, 1, 2, -1, NaN])('depth %s : gain toujours dans [0, 1], max 1', (d) => {
    fx.setParam('depth', d);
    const [lo, hi] = range();
    expect(lo).toBeGreaterThanOrEqual(-1e-12);
    expect(hi).toBeCloseTo(1, 12);
    expect(Number.isFinite(lo)).toBe(true);
  });

  it('depth 1 → gain entre 0 et 1 ; depth 0 → gain constant 1', () => {
    fx.setParam('depth', 1);
    expect(range()).toEqual([0, 1]);
    fx.setParam('depth', 0);
    expect(amp().gain.value).toBe(1);
    expect(lfoGain().gain.value).toBe(0);
  });

  it('rate borné [0.5, 15]', () => {
    fx.setParam('rate', 100);
    expect(osc().frequency.value).toBe(15);
    fx.setParam('rate', 0);
    expect(osc().frequency.value).toBe(0.5);
  });

  it('dispose : oscillateur arrêté, tous les nœuds déconnectés', () => {
    fx.dispose();
    expect(osc().stopped).toBe(true);
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
