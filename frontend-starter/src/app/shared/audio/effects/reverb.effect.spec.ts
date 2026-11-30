import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { REVERB_DEFAULT_MIX, REVERB_PARAMS, ReverbEffect } from './reverb.effect';
import {
  FakeAudioBuffer,
  FakeAudioContext,
  FakeBiquadFilterNode,
  FakeConvolverNode,
  FakeGainNode,
} from '../../testing/fake-audio-context';

describe('ReverbEffect', () => {
  let ctx: FakeAudioContext;
  let fx: ReverbEffect;
  let createBuffer: ReturnType<typeof vi.spyOn>;
  const convolver = () => ctx.createdNodes.find((n) => n instanceof FakeConvolverNode) as FakeConvolverNode;
  const tone = () => ctx.createdNodes.find((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const buffer = () => convolver().buffer as FakeAudioBuffer;

  beforeEach(() => {
    vi.useFakeTimers();
    ctx = new FakeAudioContext();
    ctx.sampleRate = 48000;
    createBuffer = vi.spyOn(ctx, 'createBuffer');
    fx = new ReverbEffect(ctx as unknown as BaseAudioContext);
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('kind, nom, définitions et mix par défaut', () => {
    expect(fx.kind).toBe('reverb');
    expect(fx.name).toBe('Réverbération');
    expect(fx.paramDefs).toBe(REVERB_PARAMS);
    const m = Object.fromEntries(REVERB_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({
      duration: [0.2, 8, 2],
      decay: [1, 10, 3],
      preDelay: [0, 0.2, 0.02],
      tone: [1000, 16000, 8000],
    });
    expect(REVERB_DEFAULT_MIX).toBe(0.3);
    expect(fx.mix).toBe(0.3);
    for (const d of REVERB_PARAMS) expect(fx.getParam(d.key)).toBe(d.defaultValue);
  });

  it('un seul ConvolverNode, normalize true, buffer non nul dès la construction', () => {
    expect(ctx.createdNodes.filter((n) => n instanceof FakeConvolverNode)).toHaveLength(1);
    expect(convolver().normalize).toBe(true);
    expect(convolver().buffer).not.toBeNull();
    expect(createBuffer).toHaveBeenCalledTimes(1);
  });

  it('buffer initial au sampleRate du contexte, stéréo, longueur (preDelay + duration)·sampleRate', () => {
    expect(buffer().sampleRate).toBe(48000);
    expect(buffer().numberOfChannels).toBe(2);
    expect(buffer().length).toBe(Math.round(2.02 * 48000));
    // silence de pré-délai puis queue non nulle
    expect(buffer().getChannelData(0)[0]).toBe(0);
    expect(buffer().getChannelData(0).some((v) => v !== 0)).toBe(true);
  });

  it('graphe : input → convolver → tone (lowpass) → wetGain → output ; input → dryGain → output', () => {
    expect(tone().type).toBe('lowpass');
    expect(tone().frequency.value).toBe(8000);
    expect(input().connections).toContain(convolver());
    expect(convolver().connections).toEqual([tone()]);
    const wet = tone().connections[0] as FakeGainNode;
    expect(tone().connections).toHaveLength(1);
    expect(wet).toBeInstanceOf(FakeGainNode);
    expect(wet.connections).toEqual([output()]);
    const dry = input().connections.find((n) => n !== convolver()) as FakeGainNode;
    expect(dry.connections).toEqual([output()]);
    expect(dry.gain.value).toBeCloseTo(Math.cos((0.3 * Math.PI) / 2), 10);
    expect(wet.gain.value).toBeCloseTo(Math.sin((0.3 * Math.PI) / 2), 10);
  });

  it('tone appliqué immédiatement et borné, sans régénération', () => {
    fx.setParam('tone', 3000);
    expect(tone().frequency.value).toBe(3000);
    fx.setParam('tone', 50);
    expect(tone().frequency.value).toBe(1000);
    fx.setParam('tone', 99999);
    expect(tone().frequency.value).toBe(16000);
    vi.advanceTimersByTime(1000);
    expect(createBuffer).toHaveBeenCalledTimes(1);
  });

  it.each(['duration', 'decay', 'preDelay'])('%s : pas de régénération immédiate, une seule après 150 ms', (key) => {
    const before = convolver().buffer;
    fx.setParam(key, key === 'preDelay' ? 0.1 : 5);
    expect(convolver().buffer).toBe(before);
    expect(createBuffer).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(149);
    expect(convolver().buffer).toBe(before);
    vi.advanceTimersByTime(1);
    expect(convolver().buffer).not.toBe(before);
    expect(createBuffer).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    expect(createBuffer).toHaveBeenCalledTimes(2);
  });

  it('rafale de mouvements de curseur → un seul minuteur, une seule régénération avec les dernières valeurs', () => {
    for (let d = 0.2; d <= 8; d += 0.1) {
      fx.setParam('duration', d);
      vi.advanceTimersByTime(20);
    }
    fx.setParam('decay', 7);
    fx.setParam('preDelay', 0.1);
    expect(createBuffer).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(150);
    expect(createBuffer).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
    const d = fx.getParam('duration');
    expect(buffer().length).toBe(Math.round((0.1 + d) * 48000));
  });

  it('duration bornée [0.2, 8] dans la longueur du buffer régénéré', () => {
    fx.setParam('duration', 100);
    fx.setParam('preDelay', 1);
    vi.advanceTimersByTime(150);
    expect(fx.getParam('duration')).toBe(8);
    expect(fx.getParam('preDelay')).toBe(0.2);
    expect(buffer().length).toBe(Math.round(8.2 * 48000));
    fx.setParam('duration', 0);
    fx.setParam('preDelay', -1);
    vi.advanceTimersByTime(150);
    expect(buffer().length).toBe(Math.round(0.2 * 48000));
  });

  it('decay borné [1, 10], NaN → défaut', () => {
    fx.setParam('decay', 0);
    expect(fx.getParam('decay')).toBe(1);
    fx.setParam('decay', 50);
    expect(fx.getParam('decay')).toBe(10);
    fx.setParam('decay', NaN);
    expect(fx.getParam('decay')).toBe(3);
    vi.advanceTimersByTime(150);
    for (let c = 0; c < 2; c++) expect(buffer().getChannelData(c).every((v) => Number.isFinite(v))).toBe(true);
  });

  it('clé inconnue : rien ne se passe', () => {
    fx.setParam('inconnu', 3);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('regenerateNow annule le minuteur et régénère tout de suite', () => {
    const before = convolver().buffer;
    fx.setParam('duration', 1);
    expect(vi.getTimerCount()).toBe(1);
    fx.regenerateNow();
    expect(vi.getTimerCount()).toBe(0);
    expect(convolver().buffer).not.toBe(before);
    expect(buffer().length).toBe(Math.round(1.02 * 48000));
    expect(createBuffer).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(createBuffer).toHaveBeenCalledTimes(2);
  });

  it('dispose annule le minuteur (aucune régénération après) et déconnecte tous les nœuds', () => {
    fx.setParam('duration', 4);
    const before = convolver().buffer;
    fx.dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(convolver().buffer).toBe(before);
    expect(createBuffer).toHaveBeenCalledTimes(1);
    expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
  });

  it('setMix / bypass fonctionnent (héritage MixableEffect)', () => {
    const wet = tone().connections[0] as FakeGainNode;
    fx.setBypassed(true);
    expect(wet.gain.value).toBe(0);
    fx.setBypassed(false);
    fx.setMix(1);
    expect(wet.gain.value).toBeCloseTo(1, 10);
  });
});
