import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AudioEngineService } from './audio-engine.service';
import { AudioEffect } from './effects/effect';
import { ActiveEffectsService } from './active-effects.service';
import { EffectsRackService } from './effects-rack.service';
import { FakeAudioContext, FakeAudioNode, FakeGainNode, installFakeAudioContext } from '../testing/fake-audio-context';

type TestEffect = AudioEffect & { input: FakeGainNode; output: FakeGainNode; disposed: boolean };

function fakeEffect(ctx: FakeAudioContext, id: string): TestEffect {
  const input = ctx.createGain();
  const output = ctx.createGain();
  input.connect(output);
  const effect = {
    id,
    name: id,
    input,
    output,
    disposed: false,
    dispose(): void {
      effect.disposed = true;
      input.disconnect();
      output.disconnect();
    },
  };
  return effect as unknown as TestEffect;
}

/** Tests adverses UX4 : contournement global du moteur audio. */
describe('AudioEngineService — UX4 contournement (adverse)', () => {
  let restore: () => void;
  let engine: AudioEngineService;
  const ctxOf = () => engine.context as unknown as FakeAudioContext;
  const bus = () => engine.inputBus as unknown as FakeGainNode;
  const settle = () => vi.advanceTimersByTime(100);

  beforeEach(async () => {
    vi.useFakeTimers();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({});
    engine = TestBed.inject(AudioEngineService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('50 basculements rapides : aucune connexion dupliquée, aucun nœud créé, chaîne finale correcte', async () => {
    await engine.ensureStarted();
    const e1 = fakeEffect(ctxOf(), 'e1');
    const e2 = fakeEffect(ctxOf(), 'e2');
    engine.setEffects([e1, e2]);
    const created = ctxOf().createdNodes.length;
    for (let i = 0; i < 50; i++) {
      engine.toggleBypassed();
      vi.advanceTimersByTime(i % 3 === 0 ? 1 : 30);
    }
    settle();
    expect(engine.bypassed()).toBe(false);
    expect(ctxOf().createdNodes.length).toBe(created);
    expect(bus().connections).toEqual([e1.input]);
    expect(e1.output.connections).toEqual([e2.input]);
    expect(e2.output.connections).toEqual([engine.masterGain]);
    expect(e1.input.connections).toEqual([e1.output]);
    expect(bus().gain.value).toBe(1);
    // Nombre impair → contourné.
    engine.toggleBypassed();
    settle();
    expect(bus().connections).toEqual([engine.masterGain]);
    expect(e1.output.connections).toEqual([]);
    expect(e2.output.connections).toEqual([]);
  });

  it('setBypassed(true) deux fois : idempotent (un seul fondu, un seul recâblage)', async () => {
    await engine.ensureStarted();
    engine.setEffects([fakeEffect(ctxOf(), 'e1')]);
    engine.setBypassed(true);
    const calls = bus().gain.calls.length;
    const disconnect = vi.spyOn(bus(), 'disconnect');
    engine.setBypassed(true);
    expect(bus().gain.calls.length).toBe(calls);
    settle();
    expect(disconnect).toHaveBeenCalledTimes(1);
    engine.setBypassed(true);
    settle();
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(bus().connections).toEqual([engine.masterGain]);
  });

  it('aller-retour pendant le fondu : chaîne rétablie et gain remonté à 1', async () => {
    await engine.ensureStarted();
    const e1 = fakeEffect(ctxOf(), 'e1');
    engine.setEffects([e1]);
    engine.setBypassed(true);
    vi.advanceTimersByTime(5);
    engine.setBypassed(false);
    settle();
    expect(bus().connections).toEqual([e1.input]);
    expect(e1.output.connections).toEqual([engine.masterGain]);
    expect(bus().gain.value).toBe(1);
  });

  it('ajout, réordonnancement, retrait pendant le contournement puis rétablissement', async () => {
    await engine.ensureStarted();
    const [a, b, c] = ['a', 'b', 'c'].map((id) => fakeEffect(ctxOf(), id));
    engine.setEffects([a]);
    engine.setBypassed(true);
    // Changement pendant le fondu (minuterie en attente).
    engine.setEffects([a, b]);
    expect(bus().connections).toEqual([engine.masterGain]);
    settle();
    engine.setEffects([b, a, c]);
    engine.setEffects([c, a]);
    expect(bus().connections).toEqual([engine.masterGain]);
    for (const e of [a, b, c]) expect(e.output.connections).toEqual([]);
    expect(a.disposed || b.disposed || c.disposed).toBe(false);
    engine.setBypassed(false);
    settle();
    expect(bus().connections).toEqual([c.input]);
    expect(c.output.connections).toEqual([a.input]);
    expect(a.output.connections).toEqual([engine.masterGain]);
    expect(b.output.connections).toEqual([]);
  });

  it('chaîne vide contournée puis rétablie : inputBus → masterGain une seule fois', async () => {
    await engine.ensureStarted();
    engine.setBypassed(true);
    settle();
    engine.setBypassed(false);
    settle();
    expect(bus().connections).toEqual([engine.masterGain]);
  });

  it('régénération du moteur en état contourné : nouveau contexte câblé en direct, gain à 1', async () => {
    await engine.ensureStarted();
    engine.setEffects([fakeEffect(ctxOf(), 'e1')]);
    engine.setBypassed(true);
    // Fermeture pendant le fondu : la minuterie ne doit pas agir sur l'ancien graphe.
    const oldBus = bus();
    const gen = engine.generation();
    await engine.close();
    settle();
    expect(oldBus.connections.length).toBeLessThanOrEqual(1);
    await engine.ensureStarted();
    expect(engine.generation()).toBe(gen + 1);
    expect(engine.bypassed()).toBe(true);
    expect(bus()).not.toBe(oldBus);
    expect(bus().connections).toEqual([engine.masterGain]);
    expect(bus().gain.value).toBe(1);
    // Effets du nouveau contexte : restent contournés, puis rétablis.
    const e2 = fakeEffect(ctxOf(), 'e2');
    engine.setEffects([e2]);
    expect(bus().connections).toEqual([engine.masterGain]);
    engine.setBypassed(false);
    settle();
    expect(bus().connections).toEqual([e2.input]);
  });

  it('contournement avant démarrage : le graphe est construit contourné, sans fondu ni minuterie', async () => {
    engine.setBypassed(true);
    expect(vi.getTimerCount()).toBe(0);
    await engine.ensureStarted();
    expect(bus().connections).toEqual([engine.masterGain]);
    expect(bus().gain.calls).toEqual([]);
  });

  it('fondu en contexte suspendu : recâblage malgré tout', async () => {
    await engine.ensureStarted();
    await engine.suspend();
    const e1 = fakeEffect(ctxOf(), 'e1');
    engine.setEffects([e1]);
    engine.setBypassed(true);
    settle();
    expect(bus().connections).toEqual([engine.masterGain]);
  });

  it('fondu enchaîné : les deux platines restent reliées au bus et au vu-mètre après basculements', async () => {
    await engine.ensureStarted();
    const gA = engine.deckGain(0) as unknown as FakeAudioNode;
    const gB = engine.deckGain(1) as unknown as FakeAudioNode;
    const before = [gA.connections.slice(), gB.connections.slice()];
    for (let i = 0; i < 6; i++) {
      engine.toggleBypassed();
      settle();
    }
    expect(gA.connections).toEqual(before[0]);
    expect(gB.connections).toEqual(before[1]);
    expect(gA.connections).toContain(engine.inputBus);
    expect(gB.connections).toContain(engine.inputBus);
    // Le contournement ne touche pas au gain des platines (fondu enchaîné).
    expect((engine.deckGain(1) as unknown as FakeGainNode).gain.calls).toEqual([]);
  });

  it('vu-mètres : prise de sortie après analyser, entrées sur les deux platines, mono remonté en stéréo', async () => {
    await engine.ensureStarted();
    const analyser = engine.analyser as unknown as FakeAudioNode;
    expect(analyser.connections).toHaveLength(2);
    const tap = analyser.connections[1] as FakeGainNode & { channelCount: number; channelCountMode: string };
    expect(tap.channelCount).toBe(2);
    expect(tap.channelCountMode).toBe('explicit');
    const meters = engine.meters!;
    expect(new Set([meters.inputL, meters.inputR, meters.outputL, meters.outputR]).size).toBe(4);
    // Le contournement ne coupe pas les vu-mètres.
    engine.setBypassed(true);
    settle();
    expect(analyser.connections[1]).toBe(tap);
  });
});

describe('ActiveEffectsService / pédalier réel — UX4 contournement', () => {
  let restore: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('badge « off » et libellé accessible, retour au compteur ensuite', () => {
    const fx = TestBed.inject(ActiveEffectsService);
    const engine = TestBed.inject(AudioEngineService);
    TestBed.inject(EffectsRackService).add('delay');
    expect(fx.badge()).toBe('1');
    expect(fx.ariaLabel()).toBe('Effets (1 actif)');
    engine.setBypassed(true);
    expect(fx.badge()).toBe('off');
    expect(fx.ariaLabel()).toBe('Effets (contournés)');
    engine.setBypassed(false);
    expect(fx.badge()).toBe('1');
  });

  it('pédalier réel : ajout/retrait/déplacement pendant le contournement, aucune pédale reliée à la sortie', async () => {
    const engine = TestBed.inject(AudioEngineService);
    const rack = TestBed.inject(EffectsRackService);
    await engine.ensureStarted();
    TestBed.tick();
    engine.setBypassed(true);
    settleTimers();
    rack.add('delay');
    rack.add('reverb');
    TestBed.tick();
    rack.move(0, 1);
    TestBed.tick();
    rack.remove(rack.slots()[0].uid);
    TestBed.tick();
    const busNode = engine.inputBus as unknown as FakeAudioNode;
    expect(busNode.connections).toEqual([engine.masterGain]);
    for (const e of engine.effects()) {
      expect((e.output as unknown as FakeAudioNode).connections).toEqual([]);
    }
    engine.setBypassed(false);
    settleTimers();
    // Chaîne : égaliseur → delay restant → masterGain.
    const chain = engine.effects();
    expect(chain.length).toBe(2);
    expect(busNode.connections).toEqual([chain[0].input]);
    expect((chain[1].output as unknown as FakeAudioNode).connections).toEqual([engine.masterGain]);
  });

  function settleTimers(): void {
    vi.advanceTimersByTime(100);
  }
});
