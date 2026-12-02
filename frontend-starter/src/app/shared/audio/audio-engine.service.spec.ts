import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AudioEngineService, BYPASS_FADE_S } from './audio-engine.service';
import { AudioEffect } from './effects/effect';
import {
  FakeAnalyserNode,
  FakeAudioContext,
  FakeAudioNode,
  FakeGainNode,
  FakeMediaElementAudioSourceNode,
  installFakeAudioContext,
} from '../testing/fake-audio-context';

/** Effet de test : deux GainNode (entrée → sortie) créés dans le contexte donné. */
function fakeEffect(ctx: FakeAudioContext, id: string): AudioEffect & { input: FakeGainNode; output: FakeGainNode; disposed: boolean } {
  const input = ctx.createGain();
  const output = ctx.createGain();
  input.connect(output);
  const effect = {
    id,
    name: `effet ${id}`,
    input,
    output,
    disposed: false,
    dispose(): void {
      effect.disposed = true;
      input.disconnect();
      output.disconnect();
    },
  };
  return effect as unknown as AudioEffect & { input: FakeGainNode; output: FakeGainNode; disposed: boolean };
}

/** Effet dont les nœuds appartiennent à un contexte indépendant (créé avant démarrage). */
function detachedEffect(id: string) {
  return fakeEffect(new FakeAudioContext(), id);
}

describe('AudioEngineService', () => {
  let restore: () => void;
  let engine: AudioEngineService;

  const ctxOf = () => engine.context as unknown as FakeAudioContext;
  const node = <T = FakeAudioNode>(n: unknown) => n as T;
  const sources = () => ctxOf().createdNodes.filter((n) => n instanceof FakeMediaElementAudioSourceNode) as FakeMediaElementAudioSourceNode[];

  beforeEach(() => {
    restore = installFakeAudioContext();
    TestBed.configureTestingModule({});
    engine = TestBed.inject(AudioEngineService);
  });

  afterEach(() => {
    restore();
    TestBed.resetTestingModule();
  });

  describe('avant démarrage', () => {
    it('crée deux éléments audio distincts sans AudioContext', () => {
      const [a, b] = engine.decks;
      expect(a).toBeInstanceOf(HTMLAudioElement);
      expect(b).toBeInstanceOf(HTMLAudioElement);
      expect(a).not.toBe(b);
      expect(engine.context).toBeNull();
    });

    it("état initial : state 'idle', volume 0.8, effects []", () => {
      expect(engine.state()).toBe('idle');
      expect(engine.volume()).toBe(0.8);
      expect(engine.effects()).toEqual([]);
    });

    it('les getters de nœuds renvoient null', () => {
      expect(engine.analyser).toBeNull();
      expect(engine.inputBus).toBeNull();
      expect(engine.masterGain).toBeNull();
      expect(engine.deckGain(0)).toBeNull();
      expect(engine.deckGain(1)).toBeNull();
    });

    it('setVolume mémorise la valeur et la borne', () => {
      engine.setVolume(0.3);
      expect(engine.volume()).toBe(0.3);
      expect(engine.context).toBeNull();
    });
  });

  describe('ensureStarted()', () => {
    it("crée le contexte, le reprend et passe à 'running'", async () => {
      await engine.ensureStarted();
      expect(engine.context).toBeInstanceOf(FakeAudioContext);
      expect(ctxOf().state).toBe('running');
      expect(engine.state()).toBe('running');
    });

    it('câble deck → source → deckGain → inputBus pour chaque platine', async () => {
      await engine.ensureStarted();
      const [srcA, srcB] = sources();
      expect(sources()).toHaveLength(2);
      expect(srcA.mediaElement).toBe(engine.decks[0]);
      expect(srcB.mediaElement).toBe(engine.decks[1]);
      const gA = node<FakeGainNode>(engine.deckGain(0));
      const gB = node<FakeGainNode>(engine.deckGain(1));
      expect(gA).not.toBe(gB);
      expect(srcA.connections).toEqual([gA]);
      expect(srcB.connections).toEqual([gB]);
      // Seconde connexion : prise du vu-mètre d'entrée (UX4).
      expect(gA.connections[0]).toBe(engine.inputBus);
      expect(gB.connections[0]).toBe(engine.inputBus);
      expect(gA.connections).toHaveLength(2);
    });

    it('deckGainA = 1, deckGainB = 0, fftSize = 2048, volume appliqué', async () => {
      await engine.ensureStarted();
      expect(node<FakeGainNode>(engine.deckGain(0)).gain.value).toBe(1);
      expect(node<FakeGainNode>(engine.deckGain(1)).gain.value).toBe(0);
      expect(node<FakeAnalyserNode>(engine.analyser).fftSize).toBe(2048);
      expect(node<FakeGainNode>(engine.masterGain).gain.value).toBe(0.8);
    });

    it('chaîne sans effet : inputBus → masterGain → analyser → ctx.destination', async () => {
      await engine.ensureStarted();
      const ctx = ctxOf();
      expect(node(engine.inputBus).connections).toEqual([engine.masterGain]);
      expect(node(engine.masterGain).connections).toEqual([engine.analyser]);
      expect(node(engine.analyser).connections[0]).toBe(ctx.destination);
      expect(ctx.destination).toBeInstanceOf(FakeAudioNode);
    });

    it('applique au démarrage le volume réglé avant', async () => {
      engine.setVolume(0.25);
      await engine.ensureStarted();
      expect(node<FakeGainNode>(engine.masterGain).gain.value).toBe(0.25);
    });

    it('câble au démarrage les effets définis avant', async () => {
      const e1 = detachedEffect('e1');
      const e2 = detachedEffect('e2');
      engine.setEffects([e1, e2]);
      expect(engine.effects()).toEqual([e1, e2]);
      await engine.ensureStarted();
      expect(node(engine.inputBus).connections).toEqual([e1.input]);
      expect(e1.output.connections).toEqual([e2.input]);
      expect(e2.output.connections).toEqual([engine.masterGain]);
    });

    it('les appels suivants ne recréent rien', async () => {
      await engine.ensureStarted();
      const ctx = engine.context;
      const created = ctxOf().createdNodes.length;
      const master = engine.masterGain;
      await engine.ensureStarted();
      await engine.ensureStarted();
      expect(engine.context).toBe(ctx);
      expect(engine.masterGain).toBe(master);
      expect(ctxOf().createdNodes.length).toBe(created);
      expect(sources()).toHaveLength(2);
    });

    it('deux appels simultanés sans await ne créent qu’un seul contexte', async () => {
      let constructed = 0;
      const g = globalThis as unknown as Record<string, unknown>;
      g['AudioContext'] = class extends FakeAudioContext {
        constructor() {
          super();
          constructed++;
        }
      };
      const p1 = engine.ensureStarted();
      const p2 = engine.ensureStarted();
      await Promise.all([p1, p2]);
      expect(constructed).toBe(1);
      expect(sources()).toHaveLength(2);
      expect(engine.state()).toBe('running');
    });

    it('reprend un contexte suspendu', async () => {
      await engine.ensureStarted();
      await engine.suspend();
      expect(engine.state()).toBe('suspended');
      await engine.ensureStarted();
      expect(ctxOf().state).toBe('running');
      expect(engine.state()).toBe('running');
    });
  });

  describe('setVolume()', () => {
    it.each([
      [-1, 0],
      [2, 1],
      [Number.NaN, 0],
      [0.5, 0.5],
      [0, 0],
      [1, 1],
    ])('setVolume(%s) → %s, appliqué au masterGain', async (input, expected) => {
      await engine.ensureStarted();
      engine.setVolume(input);
      expect(engine.volume()).toBe(expected);
      expect(node<FakeGainNode>(engine.masterGain).gain.value).toBe(expected);
    });

    it('borne aussi avant démarrage', () => {
      engine.setVolume(-1);
      expect(engine.volume()).toBe(0);
      engine.setVolume(2);
      expect(engine.volume()).toBe(1);
      engine.setVolume(Number.NaN);
      expect(engine.volume()).toBe(0);
    });
  });

  describe('setEffects() après démarrage', () => {
    beforeEach(async () => {
      await engine.ensureStarted();
    });

    it('un effet : inputBus → e1 → masterGain', () => {
      const e1 = fakeEffect(ctxOf(), 'e1');
      engine.setEffects([e1]);
      expect(engine.effects()).toEqual([e1]);
      expect(node(engine.inputBus).connections).toEqual([e1.input]);
      expect(e1.output.connections).toEqual([engine.masterGain]);
      expect(node(engine.masterGain).connections).toEqual([engine.analyser]);
    });

    it("respecte l'ordre de deux effets", () => {
      const e1 = fakeEffect(ctxOf(), 'e1');
      const e2 = fakeEffect(ctxOf(), 'e2');
      engine.setEffects([e2, e1]);
      expect(node(engine.inputBus).connections).toEqual([e2.input]);
      expect(e2.output.connections).toEqual([e1.input]);
      expect(e1.output.connections).toEqual([engine.masterGain]);
    });

    it("remplacer 2 effets par 1 : l'effet retiré n'a plus de sortie connectée", () => {
      const e1 = fakeEffect(ctxOf(), 'e1');
      const e2 = fakeEffect(ctxOf(), 'e2');
      engine.setEffects([e1, e2]);
      engine.setEffects([e2]);
      expect(node(engine.inputBus).connections).toEqual([e2.input]);
      expect(e2.output.connections).toEqual([engine.masterGain]);
      expect(e1.output.connections).toEqual([]);
      expect(e1.disposed).toBe(false);
      expect(e2.disposed).toBe(false);
      // la connexion interne de l'effet retiré n'est pas touchée (pas de dispose)
      expect(e1.input.connections).toEqual([e1.output]);
    });

    it('liste vide : inputBus → masterGain, anciennes sorties déconnectées', () => {
      const e1 = fakeEffect(ctxOf(), 'e1');
      engine.setEffects([e1]);
      engine.setEffects([]);
      expect(node(engine.inputBus).connections).toEqual([engine.masterGain]);
      expect(e1.output.connections).toEqual([]);
      expect(e1.disposed).toBe(false);
    });

    it('copie la liste fournie (une mutation externe ne change pas le signal)', () => {
      const e1 = fakeEffect(ctxOf(), 'e1');
      const list = [e1];
      engine.setEffects(list);
      list.push(fakeEffect(ctxOf(), 'e2'));
      expect(engine.effects()).toEqual([e1]);
    });

    it('la destination finale reste ctx.destination après recâblage', () => {
      engine.setEffects([fakeEffect(ctxOf(), 'e1')]);
      expect(node(engine.analyser).connections[0]).toBe(ctxOf().destination);
    });
  });

  describe('suspend() / close() / ngOnDestroy', () => {
    it("suspend() met le contexte en pause → 'suspended'", async () => {
      await engine.ensureStarted();
      await engine.suspend();
      expect(ctxOf().state).toBe('suspended');
      expect(engine.state()).toBe('suspended');
    });

    it('suspend() avant démarrage ne fait rien', async () => {
      await engine.suspend();
      expect(engine.state()).toBe('idle');
      expect(engine.context).toBeNull();
    });

    it("close() ferme le contexte, remet les nœuds à null, state 'closed', nouveaux decks", async () => {
      await engine.ensureStarted();
      const oldCtx = ctxOf();
      const [oldA, oldB] = engine.decks;
      await engine.close();
      expect(oldCtx.state).toBe('closed');
      expect(engine.state()).toBe('closed');
      expect(engine.context).toBeNull();
      expect(engine.analyser).toBeNull();
      expect(engine.inputBus).toBeNull();
      expect(engine.masterGain).toBeNull();
      expect(engine.deckGain(0)).toBeNull();
      expect(engine.deckGain(1)).toBeNull();
      expect(engine.decks[0]).not.toBe(oldA);
      expect(engine.decks[1]).not.toBe(oldB);
      expect(engine.decks[0]).not.toBe(engine.decks[1]);
    });

    it('close() avant démarrage est sans effet', async () => {
      const decks = engine.decks;
      await engine.close();
      expect(engine.state()).toBe('idle');
      expect(engine.decks).toBe(decks);
    });

    it('ensureStarted() après close() recrée un contexte neuf sur les nouveaux éléments', async () => {
      await engine.ensureStarted();
      const oldCtx = ctxOf();
      const [oldA, oldB] = engine.decks;
      await engine.close();
      await engine.ensureStarted();
      expect(ctxOf()).not.toBe(oldCtx);
      expect(engine.state()).toBe('running');
      const els = sources().map((s) => s.mediaElement);
      expect(els).toEqual([engine.decks[0], engine.decks[1]]);
      expect(els).not.toContain(oldA);
      expect(els).not.toContain(oldB);
    });

    it('ngOnDestroy appelle close()', async () => {
      await engine.ensureStarted();
      const ctx = ctxOf();
      engine.ngOnDestroy();
      await Promise.resolve();
      await Promise.resolve();
      expect(ctx.state).toBe('closed');
      expect(engine.context).toBeNull();
      expect(engine.state()).toBe('closed');
    });
  });

  describe('défauts potentiels (robustesse)', () => {
    it("suspend() après close() conserve l'état 'closed'", async () => {
      await engine.ensureStarted();
      await engine.close();
      await engine.suspend();
      expect(engine.state()).toBe('closed');
    });

    it("close() suivi d'un ensureStarted() non attendu : l'état final reflète le nouveau contexte", async () => {
      await engine.ensureStarted();
      // Contexte créé directement 'running' (cas d'un navigateur après geste utilisateur).
      const g = globalThis as unknown as Record<string, unknown>;
      g['AudioContext'] = class extends FakeAudioContext {
        override state: 'suspended' | 'running' | 'closed' = 'running';
      };
      const closing = engine.close();
      const starting = engine.ensureStarted();
      await Promise.all([closing, starting]);
      expect(engine.context).not.toBeNull();
      expect(ctxOf().state).toBe('running');
      expect(engine.state()).toBe('running');
    });

    it('après close() + ensureStarted(), aucun nœud du nouveau graphe ne se connecte à un nœud d’un autre contexte', async () => {
      await engine.ensureStarted();
      const e1 = fakeEffect(ctxOf(), 'e1');
      engine.setEffects([e1]);
      await engine.close();
      await engine.ensureStarted();
      const newCtx = ctxOf();
      const foreign = node(engine.inputBus).connections.filter(
        (n) => n instanceof FakeAudioNode && n.context !== newCtx,
      );
      // En Web Audio réelle, inputBus.connect(e1.input) lèverait InvalidAccessError.
      expect(foreign.length).toBe(0);
    });
  });

  describe('UX4 — contournement global et vu-mètres', () => {
    it('contourné : inputBus → masterGain, effets conservés ; rétabli : chaîne restaurée', async () => {
      vi.useFakeTimers();
      try {
        await engine.ensureStarted();
        const e1 = fakeEffect(ctxOf(), 'e1');
        const e2 = fakeEffect(ctxOf(), 'e2');
        engine.setEffects([e1, e2]);
        engine.setBypassed(true);
        expect(engine.bypassed()).toBe(true);
        const bus = node<FakeGainNode>(engine.inputBus);
        // Fondu de sortie programmé avant le recâblage.
        expect(bus.gain.calls.at(-1)).toEqual({ method: 'linearRampToValueAtTime', args: [0, BYPASS_FADE_S] });
        vi.advanceTimersByTime(50);
        expect(bus.connections).toEqual([engine.masterGain]);
        expect(e2.output.connections).toEqual([]);
        expect(e1.disposed).toBe(false);
        expect(engine.effects()).toEqual([e1, e2]);
        expect(bus.gain.value).toBe(1);
        // Un changement de chaîne pendant le contournement reste contourné.
        engine.setEffects([e2]);
        expect(bus.connections).toEqual([engine.masterGain]);
        engine.setBypassed(false);
        vi.advanceTimersByTime(50);
        expect(bus.connections).toEqual([e2.input]);
        expect(e2.output.connections).toEqual([engine.masterGain]);
      } finally {
        vi.useRealTimers();
      }
    });

    it('toggleBypassed() sans contexte : seul le signal change', () => {
      engine.toggleBypassed();
      expect(engine.bypassed()).toBe(true);
      engine.toggleBypassed();
      expect(engine.bypassed()).toBe(false);
    });

    it("expose des analyseurs d'entrée et de sortie gauche/droite", async () => {
      expect(engine.meters).toBeNull();
      await engine.ensureStarted();
      const m = engine.meters!;
      for (const a of [m.inputL, m.inputR, m.outputL, m.outputR]) {
        expect(a).toBeInstanceOf(FakeAnalyserNode);
      }
      expect(new Set([m.inputL, m.inputR, m.outputL, m.outputR]).size).toBe(4);
      await engine.close();
      expect(engine.meters).toBeNull();
    });
  });
});
