import { describe, it, expect, beforeEach } from 'vitest';
import { FLANGER_DEFAULT_MIX, FLANGER_PARAMS, FlangerEffect } from './flanger.effect';
import { FakeAudioContext, FakeDelayNode, FakeGainNode, FakeOscillatorNode } from '../../testing/fake-audio-context';

/** Retard minimal d'un DelayNode dans un cycle (128 échantillons à 44,1 kHz) + marge, comme dans l'effet. */
const MIN_LOOP_DELAY = 128 / 44100 + 0.0002;

describe('FlangerEffect', () => {
  let ctx: FakeAudioContext;
  let fx: FlangerEffect;
  const delay = () => ctx.createdNodes.find((n) => n instanceof FakeDelayNode) as FakeDelayNode;
  const osc = () => ctx.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
  const lfoGain = () => osc().connections[0] as FakeGainNode;
  const feedback = () =>
    delay().connections.find((n) => (n as FakeGainNode).connections.includes(delay())) as FakeGainNode;
  const wet = () => delay().connections.find((n) => n !== feedback()) as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const depthEff = () => lfoGain().gain.value;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new FlangerEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('flanger');
    expect(fx.name).toBe('Flanger');
    expect(fx.paramDefs).toBe(FLANGER_PARAMS);
    const m = Object.fromEntries(FLANGER_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({
      rate: [0.05, 5, 0.25],
      depth: [0, 0.004, 0.0015],
      delay: [0.003, 0.012, 0.005],
      feedback: [0, 0.9, 0.5],
    });
    expect(FLANGER_DEFAULT_MIX).toBe(0.5);
    expect(fx.mix).toBe(0.5);
  });

  it('un seul DelayNode (maxDelayTime 0.05), un oscillateur démarré', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeDelayNode)).toHaveLength(1);
    expect(delay().maxDelayTime).toBe(0.05);
    expect(ctx.createdNodes.filter((n) => n instanceof FakeOscillatorNode)).toHaveLength(1);
    expect(osc().started).toBe(true);
  });

  it('boucle de rétroaction delay → feedbackGain → delay (contient le DelayNode)', () => {
    expect(feedback()).toBeInstanceOf(FakeGainNode);
    expect(feedback().connections).toEqual([delay()]);
    expect(feedback().connections).not.toContain(output());
  });

  it('chemin humide input → delay → wetGain → output', () => {
    expect(input().connections).toContain(delay());
    expect(delay().connections).toHaveLength(2);
    expect(wet().connections).toEqual([output()]);
    const dry = input().connections.find((n) => n !== delay()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
  });

  it('LFO connecté au seul delayTime', () => {
    expect(osc().connections).toEqual([lfoGain()]);
    expect(lfoGain().connections).toEqual([delay().delayTime]);
  });

  it('valeurs par défaut appliquées', () => {
    expect(osc().frequency.value).toBe(0.25);
    expect(delay().delayTime.value).toBe(0.005);
    expect(depthEff()).toBe(0.0015);
    expect(feedback().gain.value).toBe(0.5);
  });

  it.each([0.9, 0.95, 1, 5, Infinity])('feedback %s → jamais > 0.9 (toujours < 1)', (v) => {
    fx.setParam('feedback', v);
    expect(feedback().gain.value).toBe(0.9);
  });

  it('bornes rate, depth, delay, feedback négatif, NaN', () => {
    fx.setParam('rate', 99);
    expect(osc().frequency.value).toBe(5);
    fx.setParam('rate', 0);
    expect(osc().frequency.value).toBe(0.05);
    fx.setParam('delay', 1);
    expect(delay().delayTime.value).toBe(0.012);
    fx.setParam('depth', 1);
    expect(depthEff()).toBe(0.004);
    fx.setParam('feedback', -1);
    expect(feedback().gain.value).toBe(0);
    fx.setParam('feedback', NaN);
    expect(feedback().gain.value).toBe(0.5);
    fx.setParam('delay', 0);
    expect(delay().delayTime.value).toBe(0.003);
  });

  it('profondeur effective réajustée quand delay baisse après une grande profondeur, puis restaurée', () => {
    fx.setParam('depth', 0.004);
    fx.setParam('delay', 0.003);
    expect(depthEff()).toBe(0); // sous le minimum d'un cycle : aucune modulation possible
    fx.setParam('delay', 0.005);
    expect(depthEff()).toBeCloseTo(0.005 - MIN_LOOP_DELAY, 12);
    fx.setParam('delay', 0.006);
    expect(depthEff()).toBeCloseTo(0.006 - MIN_LOOP_DELAY, 12);
    fx.setParam('delay', 0.012);
    expect(depthEff()).toBe(0.004);
    expect(fx.getParam('depth')).toBe(0.004);
  });

  it.each([
    [0.003, 0.004],
    [0.003, 0],
    [0.0035, 0.004],
    [0.012, 0.004],
    [0.007, 0.004],
  ])('delay %s / depth %s : retard instantané jamais sous le minimum d\'un cycle Web Audio', (d, dp) => {
    fx.setParam('delay', d);
    fx.setParam('depth', dp);
    const base = delay().delayTime.value;
    expect(base - depthEff()).toBeGreaterThanOrEqual(Math.min(base, MIN_LOOP_DELAY) - 1e-12);
    expect(base + depthEff()).toBeLessThanOrEqual(delay().maxDelayTime);
  });

  it('dispose : oscillateur arrêté, boucle cassée, tous les nœuds déconnectés', () => {
    fx.dispose();
    expect(osc().stopped).toBe(true);
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
