import { describe, it, expect, beforeEach } from 'vitest';
import { COMPRESSOR_DEFAULT_MIX, COMPRESSOR_PARAMS, CompressorEffect } from './compressor.effect';
import { FakeAudioContext, FakeDynamicsCompressorNode, FakeGainNode } from '../../testing/fake-audio-context';

describe('CompressorEffect', () => {
  let ctx: FakeAudioContext;
  let fx: CompressorEffect;
  const comp = () => ctx.createdNodes.find((n) => n instanceof FakeDynamicsCompressorNode) as FakeDynamicsCompressorNode;
  const makeup = () => comp().connections[0] as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new CompressorEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, paramDefs', () => {
    expect(fx.kind).toBe('compressor');
    expect(fx.name).toBe('Compresseur');
    expect(fx.paramDefs).toBe(COMPRESSOR_PARAMS);
  });

  it('définitions : bornes et défauts', () => {
    const m = Object.fromEntries(COMPRESSOR_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({
      threshold: [-60, 0, -24],
      ratio: [1, 20, 4],
      knee: [0, 40, 30],
      attack: [0, 1, 0.003],
      release: [0.01, 1, 0.25],
      makeup: [0, 24, 0],
    });
    expect(COMPRESSOR_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
  });

  it('topologie : input → compresseur → makeup → wetGain → output', () => {
    expect(comp()).toBeDefined();
    expect(input().connections).toContain(comp());
    expect(comp().connections).toHaveLength(1);
    const mk = makeup();
    expect(mk).toBeInstanceOf(FakeGainNode);
    expect(mk.connections).toHaveLength(1);
    const wet = mk.connections[0] as FakeGainNode;
    expect(wet.connections).toEqual([output()]);
    // dry direct
    const dry = input().connections.find((n) => n !== comp()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
    // mix 1 : dry ≈ 0, wet 1
    expect(dry.gain.value).toBeCloseTo(0, 10);
    expect(wet.gain.value).toBeCloseTo(1, 10);
  });

  it('applique les valeurs par défaut aux nœuds (ratio 4, pas 12 du nœud natif)', () => {
    expect(comp().threshold.value).toBe(-24);
    expect(comp().ratio.value).toBe(4);
    expect(comp().knee.value).toBe(30);
    expect(comp().attack.value).toBe(0.003);
    expect(comp().release.value).toBe(0.25);
    expect(makeup().gain.value).toBe(1);
  });

  it('setParam applique et borne chaque paramètre', () => {
    fx.setParam('threshold', -80);
    fx.setParam('ratio', 30);
    fx.setParam('knee', -5);
    fx.setParam('attack', 2);
    fx.setParam('release', 0);
    expect(comp().threshold.value).toBe(-60);
    expect(comp().ratio.value).toBe(20);
    expect(comp().knee.value).toBe(0);
    expect(comp().attack.value).toBe(1);
    expect(comp().release.value).toBe(0.01);
    fx.setParam('threshold', -12);
    expect(comp().threshold.value).toBe(-12);
    expect(fx.getParam('threshold')).toBe(-12);
  });

  it('makeup en dB converti en gain linéaire 10^(dB/20), borné [0, 24]', () => {
    fx.setParam('makeup', 6);
    expect(makeup().gain.value).toBeCloseTo(Math.pow(10, 6 / 20), 10);
    fx.setParam('makeup', 40);
    expect(makeup().gain.value).toBeCloseTo(Math.pow(10, 24 / 20), 10);
    fx.setParam('makeup', -10);
    expect(makeup().gain.value).toBe(1);
  });

  it('NaN ne se propage pas dans un AudioParam', () => {
    for (const d of COMPRESSOR_PARAMS) fx.setParam(d.key, NaN);
    const values = [comp().threshold, comp().ratio, comp().knee, comp().attack, comp().release, makeup().gain].map((p) => p.value);
    expect(values.some(Number.isNaN)).toBe(false);
    expect(values).toEqual([-24, 4, 30, 0.003, 0.25, 1]);
  });

  it('dispose déconnecte tous ses nœuds', () => {
    fx.dispose();
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
