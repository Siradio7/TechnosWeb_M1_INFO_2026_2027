import { describe, it, expect, beforeEach } from 'vitest';
import { PHASER_DEFAULT_MIX, PHASER_PARAMS, PhaserEffect } from './phaser.effect';
import {
  FakeAudioContext,
  FakeBiquadFilterNode,
  FakeDelayNode,
  FakeGainNode,
  FakeOscillatorNode,
} from '../../testing/fake-audio-context';

describe('PhaserEffect', () => {
  let ctx: FakeAudioContext;
  let fx: PhaserEffect;
  const filters = () => ctx.createdNodes.filter((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode[];
  const osc = () => ctx.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
  const lfoGain = () => osc().connections[0] as FakeGainNode;
  const fbDelay = () => ctx.createdNodes.find((n) => n instanceof FakeDelayNode) as FakeDelayNode;
  const first = () => filters()[0];
  const last = () => filters()[5];
  const feedback = () => last().connections.find((n) => (n as FakeGainNode).connections?.includes(fbDelay())) as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const depthEff = () => lfoGain().gain.value;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new PhaserEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('phaser');
    expect(fx.name).toBe('Phaser');
    expect(fx.paramDefs).toBe(PHASER_PARAMS);
    const m = Object.fromEntries(PHASER_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({
      rate: [0.05, 5, 0.5],
      depth: [0, 1500, 800],
      frequency: [200, 2000, 1000],
      feedback: [0, 0.8, 0.3],
    });
    expect(PHASER_DEFAULT_MIX).toBe(0.5);
    expect(fx.mix).toBe(0.5);
  });

  it('6 filtres allpass (Q 0.7) en série, un oscillateur démarré', () => {
    expect(filters()).toHaveLength(6);
    for (const f of filters()) {
      expect(f.type).toBe('allpass');
      expect(f.Q.value).toBe(0.7);
    }
    for (let i = 0; i < 5; i++) expect(filters()[i].connections).toEqual([filters()[i + 1]]);
    expect(ctx.createdNodes.filter((n) => n instanceof FakeOscillatorNode)).toHaveLength(1);
    expect(osc().started).toBe(true);
  });

  it('chemin humide input → filtre 1 → … → filtre 6 → wetGain → output', () => {
    expect(input().connections).toContain(first());
    const wet = last().connections.find((n) => n !== feedback()) as FakeGainNode;
    expect(wet).toBeInstanceOf(FakeGainNode);
    expect(wet.connections).toEqual([output()]);
    expect(last().connections).toHaveLength(2);
    const dry = input().connections.find((n) => n !== first()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
  });

  it('rétroaction dernier filtre → feedbackGain → DelayNode → premier filtre', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeDelayNode)).toHaveLength(1);
    expect(feedback()).toBeInstanceOf(FakeGainNode);
    expect(feedback().connections).toEqual([fbDelay()]);
    expect(fbDelay().connections).toEqual([first()]);
    expect(fbDelay().delayTime.value).toBeGreaterThan(0);
  });

  it('un seul LFO connecté aux 6 frequency (et à rien d\'autre)', () => {
    expect(osc().connections).toEqual([lfoGain()]);
    expect(lfoGain().connections).toHaveLength(6);
    expect(new Set(lfoGain().connections)).toEqual(new Set(filters().map((f) => f.frequency)));
  });

  it('valeurs par défaut appliquées', () => {
    expect(osc().frequency.value).toBe(0.5);
    for (const f of filters()) expect(f.frequency.value).toBe(1000);
    expect(depthEff()).toBe(800);
    expect(feedback().gain.value).toBe(0.3);
  });

  it('bornes : frequency, rate, depth, feedback (≤ 0.8), NaN', () => {
    fx.setParam('frequency', 50000);
    for (const f of filters()) expect(f.frequency.value).toBe(2000);
    fx.setParam('rate', 0);
    expect(osc().frequency.value).toBe(0.05);
    fx.setParam('depth', 99999);
    expect(depthEff()).toBe(1500);
    fx.setParam('feedback', 1);
    expect(feedback().gain.value).toBe(0.8);
    fx.setParam('feedback', NaN);
    expect(feedback().gain.value).toBe(0.3);
    fx.setParam('frequency', 0);
    for (const f of filters()) expect(f.frequency.value).toBe(200);
  });

  it('profondeur effective réajustée quand frequency baisse après une grande profondeur, puis restaurée', () => {
    fx.setParam('depth', 1500);
    expect(depthEff()).toBe(950); // frequency 1000 → min(1500, 1000 − 50)
    fx.setParam('frequency', 200);
    expect(depthEff()).toBe(150);
    fx.setParam('frequency', 2000);
    expect(depthEff()).toBe(1500);
    expect(fx.getParam('depth')).toBe(1500);
  });

  it.each([
    [200, 1500],
    [200, 0],
    [2000, 1500],
    [300, 1500],
  ])('frequency %s / depth %s : fréquence instantanée ≥ 50 Hz', (f, d) => {
    fx.setParam('frequency', f);
    fx.setParam('depth', d);
    expect(first().frequency.value - depthEff()).toBeGreaterThanOrEqual(50);
  });

  it('dispose : oscillateur arrêté, tous les nœuds déconnectés', () => {
    fx.dispose();
    expect(osc().stopped).toBe(true);
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
