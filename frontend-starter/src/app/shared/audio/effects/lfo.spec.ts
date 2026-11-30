import { describe, it, expect, beforeEach } from 'vitest';
import { Lfo } from './lfo';
import { FakeAudioContext, FakeAudioParam, FakeGainNode, FakeOscillatorNode } from '../../testing/fake-audio-context';

describe('Lfo', () => {
  let ctx: FakeAudioContext;
  let lfo: Lfo;
  const osc = () => ctx.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
  const gain = () => ctx.createdNodes.find((n) => n instanceof FakeGainNode) as FakeGainNode;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    lfo = new Lfo(ctx as unknown as BaseAudioContext, 2, 0.5);
  });

  it('crée exactement un OscillatorNode et un GainNode, exposés par nodes', () => {
    expect(ctx.createdNodes).toHaveLength(2);
    expect(lfo.nodes).toEqual([osc(), gain()]);
  });

  it('oscillateur : frequency = rate, type sine par défaut, démarré, relié au gain', () => {
    expect(osc().frequency.value).toBe(2);
    expect(osc().type).toBe('sine');
    expect(osc().started).toBe(true);
    expect(osc().stopped).toBe(false);
    expect(osc().connections).toEqual([gain()]);
    expect(gain().gain.value).toBe(0.5);
    expect(gain().connections).toEqual([]);
  });

  it('type personnalisé', () => {
    const c = new FakeAudioContext();
    new Lfo(c as unknown as BaseAudioContext, 1, 1, 'triangle');
    expect((c.createdNodes[0] as FakeOscillatorNode).type).toBe('triangle');
  });

  it('connect relie le gain à l\'AudioParam cible (plusieurs cibles possibles)', () => {
    const a = new FakeAudioParam(0);
    const b = new FakeAudioParam(0);
    lfo.connect(a as unknown as AudioParam);
    lfo.connect(b as unknown as AudioParam);
    expect(gain().connections).toEqual([a, b]);
    expect(osc().connections).toEqual([gain()]);
  });

  it('setRate / setDepth', () => {
    lfo.setRate(7);
    lfo.setDepth(0.1);
    expect(osc().frequency.value).toBe(7);
    expect(gain().gain.value).toBe(0.1);
  });

  it('dispose arrête l\'oscillateur et déconnecte les deux nœuds', () => {
    lfo.connect(new FakeAudioParam(0) as unknown as AudioParam);
    lfo.dispose();
    expect(osc().stopped).toBe(true);
    expect(osc().connections).toEqual([]);
    expect(gain().connections).toEqual([]);
  });

  it('dispose ne lève pas si stop() lève (déjà arrêté), et reste idempotent', () => {
    osc().stop = () => {
      throw new DOMException('already stopped', 'InvalidStateError');
    };
    expect(() => lfo.dispose()).not.toThrow();
    expect(() => lfo.dispose()).not.toThrow();
    expect(gain().connections).toEqual([]);
  });
});
