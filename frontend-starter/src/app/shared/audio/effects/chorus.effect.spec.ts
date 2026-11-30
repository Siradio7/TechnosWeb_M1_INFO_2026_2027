import { describe, it, expect, beforeEach } from 'vitest';
import { CHORUS_DEFAULT_MIX, CHORUS_PARAMS, ChorusEffect } from './chorus.effect';
import { FakeAudioContext, FakeDelayNode, FakeGainNode, FakeOscillatorNode } from '../../testing/fake-audio-context';

describe('ChorusEffect', () => {
  let ctx: FakeAudioContext;
  let fx: ChorusEffect;
  const delay = () => ctx.createdNodes.find((n) => n instanceof FakeDelayNode) as FakeDelayNode;
  const osc = () => ctx.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
  const lfoGain = () => osc().connections[0] as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const depthEff = () => lfoGain().gain.value;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new ChorusEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('chorus');
    expect(fx.name).toBe('Chorus');
    expect(fx.paramDefs).toBe(CHORUS_PARAMS);
    const m = Object.fromEntries(CHORUS_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({ rate: [0.1, 5, 1.2], depth: [0, 0.01, 0.003], delay: [0.01, 0.05, 0.025] });
    expect(CHORUS_DEFAULT_MIX).toBe(0.5);
    expect(fx.mix).toBe(0.5);
  });

  it('un seul DelayNode (maxDelayTime 0.1), un seul oscillateur démarré', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeDelayNode)).toHaveLength(1);
    expect(delay().maxDelayTime).toBe(0.1);
    expect(ctx.createdNodes.filter((n) => n instanceof FakeOscillatorNode)).toHaveLength(1);
    expect(osc().started).toBe(true);
  });

  it('chemin humide : input → delay → wetGain → output ; chemin sec input → dryGain → output', () => {
    expect(input().connections).toContain(delay());
    expect(delay().connections).toHaveLength(1);
    const wet = delay().connections[0] as FakeGainNode;
    expect(wet).toBeInstanceOf(FakeGainNode);
    expect(wet.connections).toEqual([output()]);
    const dry = input().connections.find((n) => n !== delay()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
    expect(dry.gain.value).toBeCloseTo(Math.cos(Math.PI / 4), 10);
    expect(wet.gain.value).toBeCloseTo(Math.sin(Math.PI / 4), 10);
  });

  it('LFO connecté au seul delayTime du DelayNode', () => {
    expect(osc().connections).toEqual([lfoGain()]);
    expect(lfoGain().connections).toEqual([delay().delayTime]);
  });

  it('valeurs par défaut appliquées', () => {
    expect(osc().frequency.value).toBe(1.2);
    expect(delay().delayTime.value).toBe(0.025);
    expect(depthEff()).toBe(0.003);
  });

  it('bornes : rate [0.1, 5], depth [0, 0.01], delay [0.01, 0.05]', () => {
    fx.setParam('rate', 100);
    expect(osc().frequency.value).toBe(5);
    fx.setParam('rate', 0);
    expect(osc().frequency.value).toBe(0.1);
    fx.setParam('delay', 1);
    expect(delay().delayTime.value).toBe(0.05);
    fx.setParam('depth', 1);
    expect(depthEff()).toBe(0.01);
    fx.setParam('depth', -1);
    expect(depthEff()).toBe(0);
    fx.setParam('delay', 0);
    expect(delay().delayTime.value).toBe(0.01);
  });

  it('NaN → valeur par défaut', () => {
    fx.setParam('depth', 0.008);
    fx.setParam('depth', NaN);
    expect(depthEff()).toBe(0.003);
    fx.setParam('delay', NaN);
    expect(delay().delayTime.value).toBe(0.025);
  });

  it('profondeur effective réajustée quand delay baisse après une grande profondeur, puis restaurée', () => {
    fx.setParam('depth', 0.01);
    expect(depthEff()).toBe(0.01);
    fx.setParam('delay', 0.01);
    expect(depthEff()).toBeCloseTo(0.009, 12);
    expect(fx.getParam('depth')).toBe(0.01);
    fx.setParam('delay', 0.04);
    expect(depthEff()).toBe(0.01);
  });

  it.each([
    [0.01, 0.01],
    [0.01, 0],
    [0.05, 0.01],
    [0.011, 0.01],
    [0.03, 0.005],
  ])('delay %s / depth %s : retard instantané dans ]0, maxDelayTime]', (d, dp) => {
    fx.setParam('delay', d);
    fx.setParam('depth', dp);
    const base = delay().delayTime.value;
    expect(base - depthEff()).toBeGreaterThan(0);
    expect(base - depthEff()).toBeGreaterThanOrEqual(0.001 - 1e-12);
    expect(base + depthEff()).toBeLessThanOrEqual(delay().maxDelayTime);
    expect(Number.isFinite(depthEff())).toBe(true);
  });

  it('dispose : oscillateur arrêté, tous les nœuds (LFO compris) déconnectés', () => {
    fx.dispose();
    expect(osc().stopped).toBe(true);
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
