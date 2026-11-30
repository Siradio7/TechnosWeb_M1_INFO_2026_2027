import { describe, it, expect, beforeEach, vi } from 'vitest';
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

  describe("type 'cosine'", () => {
    it('createPeriodicWave(real [0, 1], imag [0, 0], sans normalisation) puis setPeriodicWave', () => {
      const c = new FakeAudioContext();
      const create = vi.spyOn(c, 'createPeriodicWave');
      new Lfo(c as unknown as BaseAudioContext, 0.3, -2, 'cosine');
      expect(create).toHaveBeenCalledTimes(1);
      const [real, imag, opts] = create.mock.calls[0];
      expect(Array.from(real)).toEqual([0, 1]);
      expect(Array.from(imag)).toEqual([0, 0]);
      expect(opts).toEqual({ disableNormalization: true });
      const o = c.createdNodes[0] as FakeOscillatorNode;
      expect(o.periodicWave).toBe(create.mock.results[0].value);
      expect(o.type).toBe('custom');
    });

    it('fréquence, profondeur négative acceptée, démarré, relié au gain', () => {
      const c = new FakeAudioContext();
      new Lfo(c as unknown as BaseAudioContext, 0.3, -2, 'cosine');
      const o = c.createdNodes.find((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode;
      const g = c.createdNodes.find((n) => n instanceof FakeGainNode) as FakeGainNode;
      expect(c.createdNodes).toHaveLength(2);
      expect(o.frequency.value).toBe(0.3);
      expect(o.started).toBe(true);
      expect(o.connections).toEqual([g]);
      expect(g.gain.value).toBe(-2);
    });

    it.each(['sine', 'square', 'sawtooth', 'triangle'] as const)(
      "type '%s' : pas de forme d'onde périodique, type natif inchangé",
      (type) => {
        const c = new FakeAudioContext();
        const create = vi.spyOn(c, 'createPeriodicWave');
        new Lfo(c as unknown as BaseAudioContext, 1, 1, type);
        const o = c.createdNodes[0] as FakeOscillatorNode;
        expect(create).not.toHaveBeenCalled();
        expect(o.periodicWave).toBeNull();
        expect(o.type).toBe(type);
      },
    );

    it('défaut : sine sans createPeriodicWave', () => {
      const c = new FakeAudioContext();
      const create = vi.spyOn(c, 'createPeriodicWave');
      new Lfo(c as unknown as BaseAudioContext, 1, 1);
      expect(create).not.toHaveBeenCalled();
      expect((c.createdNodes[0] as FakeOscillatorNode).type).toBe('sine');
    });

    it('dispose arrête et déconnecte aussi le LFO cosinus', () => {
      const c = new FakeAudioContext();
      const l = new Lfo(c as unknown as BaseAudioContext, 1, 1, 'cosine');
      l.connect(new FakeAudioParam(0) as unknown as AudioParam);
      l.dispose();
      expect((c.createdNodes[0] as FakeOscillatorNode).stopped).toBe(true);
      expect(c.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
    });
  });
});
