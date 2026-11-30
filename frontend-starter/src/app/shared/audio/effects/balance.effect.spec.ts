import { describe, it, expect, beforeEach } from 'vitest';
import { BALANCE_DEFAULT_MIX, BALANCE_PARAMS, BalanceEffect } from './balance.effect';
import { FakeAudioContext, FakeGainNode, FakeStereoPannerNode } from '../../testing/fake-audio-context';

describe('BalanceEffect', () => {
  let ctx: FakeAudioContext;
  let fx: BalanceEffect;
  const panner = () => ctx.createdNodes.find((n) => n instanceof FakeStereoPannerNode) as FakeStereoPannerNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new BalanceEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('balance');
    expect(fx.name).toBe('Balance');
    expect(fx.paramDefs).toBe(BALANCE_PARAMS);
    expect(BALANCE_PARAMS.map((d) => [d.key, d.min, d.max, d.defaultValue])).toEqual([['pan', -1, 1, 0]]);
    expect(BALANCE_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
    expect(fx.getParam('pan')).toBe(0);
  });

  it('un seul StereoPannerNode, pan initial 0', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeStereoPannerNode)).toHaveLength(1);
    expect(panner().pan.value).toBe(0);
  });

  it('chemin humide input → panner → wetGain → output ; dry à 0 avec mix 1', () => {
    expect(input().connections).toHaveLength(2);
    expect(input().connections).toContain(panner());
    expect(panner().connections).toHaveLength(1);
    const wet = panner().connections[0] as FakeGainNode;
    expect(wet).toBeInstanceOf(FakeGainNode);
    expect(wet.connections).toEqual([output()]);
    expect(wet.gain.value).toBeCloseTo(1, 10);
    const dry = input().connections.find((n) => n !== panner()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
    expect(dry.gain.value).toBeCloseTo(0, 10);
  });

  it.each([
    [-1, -1],
    [1, 1],
    [0.3, 0.3],
    [-5, -1],
    [5, 1],
    [NaN, 0],
  ])('setParam pan %s → pan.value %s (borné)', (v, expected) => {
    fx.setParam('pan', 0.5);
    fx.setParam('pan', v);
    expect(panner().pan.value).toBe(expected);
    expect(fx.getParam('pan')).toBe(expected);
  });

  it('clé inconnue ignorée', () => {
    fx.setParam('foo', 1);
    expect(panner().pan.value).toBe(0);
    expect(fx.getParam('foo')).toBeNaN();
  });

  it('bypass : dry 1, wet 0', () => {
    fx.setBypassed(true);
    const wet = panner().connections[0] as FakeGainNode;
    const dry = input().connections.find((n) => n !== panner()) as FakeGainNode;
    expect(wet.gain.value).toBe(0);
    expect(dry.gain.value).toBe(1);
  });

  it('dispose : tous les nœuds déconnectés', () => {
    fx.dispose();
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
