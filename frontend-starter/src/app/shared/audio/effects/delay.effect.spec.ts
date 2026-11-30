import { describe, it, expect, beforeEach } from 'vitest';
import { DELAY_DEFAULT_MIX, DELAY_PARAMS, DelayEffect } from './delay.effect';
import { FakeAudioContext, FakeBiquadFilterNode, FakeDelayNode, FakeGainNode } from '../../testing/fake-audio-context';

describe('DelayEffect', () => {
  let ctx: FakeAudioContext;
  let fx: DelayEffect;
  const delay = () => ctx.createdNodes.find((n) => n instanceof FakeDelayNode) as FakeDelayNode;
  const tone = () => ctx.createdNodes.find((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode;
  const feedback = () => tone().connections[0] as FakeGainNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new DelayEffect(ctx as unknown as BaseAudioContext);
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('delay');
    expect(fx.name.length).toBeGreaterThan(0);
    expect(fx.paramDefs).toBe(DELAY_PARAMS);
    const m = Object.fromEntries(DELAY_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({ time: [0.01, 2, 0.35], feedback: [0, 0.95, 0.4], tone: [500, 12000, 4000] });
    expect(DELAY_DEFAULT_MIX).toBe(0.35);
    expect(fx.mix).toBe(0.35);
  });

  it('un seul DelayNode, maxDelayTime 2', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeDelayNode)).toHaveLength(1);
    expect(delay().maxDelayTime).toBe(2);
  });

  it('boucle de rétroaction : delay → toneFilter (lowpass) → feedbackGain → delay, contenant le DelayNode', () => {
    expect(tone().type).toBe('lowpass');
    expect(delay().connections).toContain(tone());
    expect(tone().connections).toHaveLength(1);
    const fb = feedback();
    expect(fb).toBeInstanceOf(FakeGainNode);
    expect(fb.connections).toEqual([delay()]);
  });

  it('chemin humide : input → delay → wetGain → output ; chemin sec : input → dryGain → output', () => {
    expect(input().connections).toContain(delay());
    const wet = delay().connections.find((n) => n !== tone()) as FakeGainNode;
    expect(wet).toBeInstanceOf(FakeGainNode);
    expect(wet.connections).toEqual([output()]);
    const dry = input().connections.find((n) => n !== delay()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
    expect(dry.gain.value).toBeCloseTo(Math.cos(0.35 * Math.PI / 2), 10);
    expect(wet.gain.value).toBeCloseTo(Math.sin(0.35 * Math.PI / 2), 10);
    // la rétroaction ne sort pas directement vers output (pas de court-circuit sans retard)
    expect(feedback().connections).not.toContain(output());
  });

  it('valeurs par défaut appliquées', () => {
    expect(delay().delayTime.value).toBe(0.35);
    expect(feedback().gain.value).toBe(0.4);
    expect(tone().frequency.value).toBe(4000);
  });

  it('time borné [0.01, 2]', () => {
    fx.setParam('time', 5);
    expect(delay().delayTime.value).toBe(2);
    fx.setParam('time', 0);
    expect(delay().delayTime.value).toBe(0.01);
    fx.setParam('time', 0.5);
    expect(delay().delayTime.value).toBe(0.5);
  });

  it.each([1, 1.5, 100, Infinity])('feedback %s → jamais > 0.95', (v) => {
    fx.setParam('feedback', v);
    expect(feedback().gain.value).toBe(0.95);
    expect(fx.getParam('feedback')).toBe(0.95);
  });

  it('feedback négatif → 0, NaN → défaut', () => {
    fx.setParam('feedback', -1);
    expect(feedback().gain.value).toBe(0);
    fx.setParam('feedback', NaN);
    expect(feedback().gain.value).toBe(0.4);
  });

  it('tone borné [500, 12000]', () => {
    fx.setParam('tone', 100);
    expect(tone().frequency.value).toBe(500);
    fx.setParam('tone', 20000);
    expect(tone().frequency.value).toBe(12000);
  });

  it('dispose casse la boucle de rétroaction', () => {
    fx.dispose();
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });
});
