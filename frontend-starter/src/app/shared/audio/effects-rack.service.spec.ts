import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AudioEngineService } from './audio-engine.service';
import { EqualizerService } from './equalizer.service';
import { EffectsRackService, MAX_SLOTS } from './effects-rack.service';
import { EqualizerEffect } from './effects/equalizer.effect';
import { CompressorEffect } from './effects/compressor.effect';
import { DelayEffect } from './effects/delay.effect';
import { DistortionEffect } from './effects/distortion.effect';
import { ReverbEffect } from './effects/reverb.effect';
import { EFFECT_REGISTRY } from './effects/effect-registry';
import { RackEffect } from './effects/rack-effect';
import { AudioEffect } from './effects/effect';
import { FakeAudioContext, FakeBiquadFilterNode, FakeConvolverNode, FakeDelayNode, FakeDynamicsCompressorNode, FakeGainNode, installFakeAudioContext } from '../testing/fake-audio-context';

const KEY = 'gpc_effects_rack';

describe('EffectsRackService', () => {
  let restore: () => void;
  let engine: AudioEngineService;

  const create = () => TestBed.inject(EffectsRackService);
  const eqService = () => TestBed.inject(EqualizerService);
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
  const node = (n: unknown) => n as FakeGainNode;
  const chain = () => engine.effects();
  const rackEffects = () => chain().slice(1) as RackEffect[];
  const start = async () => {
    await engine.ensureStarted();
    TestBed.tick();
  };
  /** Vérifie le câblage réel inputBus → e0 → … → en → masterGain. */
  const expectWired = (effects: readonly AudioEffect[]) => {
    let prev: FakeGainNode = node(engine.inputBus);
    for (const e of effects) {
      expect(prev.connections).toEqual([e.input]);
      prev = node(e.output);
    }
    expect(prev.connections).toEqual([engine.masterGain]);
  };
  const ctxOf = (e: AudioEffect) => node(e.input).context;

  beforeEach(() => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({});
    engine = TestBed.inject(AudioEngineService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('état des emplacements', () => {
    it('vide au départ', () => {
      expect(create().slots()).toEqual([]);
      expect(MAX_SLOTS).toBe(8);
    });

    it('add crée un slot avec les défauts du registre, enabled true', () => {
      const rack = create();
      rack.add('delay');
      const [s] = rack.slots();
      expect(s.kind).toBe('delay');
      expect(s.enabled).toBe(true);
      expect(s.mix).toBe(EFFECT_REGISTRY.delay.defaultMix);
      expect(s.params).toEqual({ time: 0.35, feedback: 0.4, tone: 4000 });
      expect(typeof s.uid).toBe('string');
      expect(s.uid.length).toBeGreaterThan(0);
    });

    it('add ignore un kind inconnu ou hérité d\'Object', () => {
      const rack = create();
      for (const k of ['not-an-effect', 'toString', '__proto__', 'constructor']) rack.add(k as never);
      expect(rack.slots()).toEqual([]);
    });

    it('add : maximum 8, uid uniques', () => {
      const rack = create();
      for (let i = 0; i < 12; i++) rack.add('compressor');
      expect(rack.slots()).toHaveLength(8);
      expect(new Set(rack.slots().map((s) => s.uid)).size).toBe(8);
    });

    it('remove retire le slot ciblé uniquement', () => {
      const rack = create();
      rack.add('compressor');
      rack.add('delay');
      rack.add('distortion');
      const uid = rack.slots()[1].uid;
      rack.remove(uid);
      expect(rack.slots().map((s) => s.kind)).toEqual(['compressor', 'distortion']);
      rack.remove('inconnu');
      expect(rack.slots()).toHaveLength(2);
    });

    it('move déplace, et ignore les index hors bornes / non entiers / identiques', () => {
      const rack = create();
      rack.add('compressor');
      rack.add('delay');
      rack.add('distortion');
      rack.move(0, 2);
      expect(rack.slots().map((s) => s.kind)).toEqual(['delay', 'distortion', 'compressor']);
      rack.move(2, 0);
      expect(rack.slots().map((s) => s.kind)).toEqual(['compressor', 'delay', 'distortion']);
      const before = rack.slots();
      rack.move(-1, 0);
      rack.move(0, 3);
      rack.move(1.5, 0);
      rack.move(NaN, 1);
      rack.move(1, 1);
      expect(rack.slots()).toBe(before);
    });

    it('setEnabled / setMix / setParam (borné, clé inconnue ignorée)', () => {
      const rack = create();
      rack.add('delay');
      const uid = rack.slots()[0].uid;
      rack.setEnabled(uid, false);
      expect(rack.slots()[0].enabled).toBe(false);
      rack.setMix(uid, 0.7);
      expect(rack.slots()[0].mix).toBe(0.7);
      rack.setMix(uid, 3);
      expect(rack.slots()[0].mix).toBe(1);
      rack.setMix(uid, NaN);
      expect(rack.slots()[0].mix).toBe(1);
      rack.setParam(uid, 'feedback', 2);
      expect(rack.slots()[0].params['feedback']).toBe(0.95);
      rack.setParam(uid, 'time', NaN);
      expect(rack.slots()[0].params['time']).toBe(0.35);
      rack.setParam(uid, 'inconnu', 3);
      rack.setParam(uid, 'toString', 3);
      expect(Object.keys(rack.slots()[0].params).sort()).toEqual(['feedback', 'time', 'tone']);
      rack.setParam('autre-uid', 'time', 1);
      expect(rack.slots()[0].params['time']).toBe(0.35);
    });

    it('clear vide le pédalier', () => {
      const rack = create();
      rack.add('delay');
      rack.add('delay');
      rack.clear();
      expect(rack.slots()).toEqual([]);
      expect(stored()).toEqual([]);
    });
  });

  describe('persistance', () => {
    it('écrit à chaque modification', () => {
      const rack = create();
      rack.add('compressor');
      expect(stored()).toEqual(rack.slots());
      const uid = rack.slots()[0].uid;
      rack.setParam(uid, 'ratio', 8);
      expect(stored()[0].params.ratio).toBe(8);
      rack.setMix(uid, 0.5);
      expect(stored()[0].mix).toBe(0.5);
      rack.setEnabled(uid, false);
      expect(stored()[0].enabled).toBe(false);
      rack.add('delay');
      rack.move(1, 0);
      expect(stored().map((s: { kind: string }) => s.kind)).toEqual(['delay', 'compressor']);
      rack.remove(uid);
      expect(stored()).toHaveLength(1);
    });

    it('relit un état valide', () => {
      const slots = [
        { uid: 'a', kind: 'distortion', enabled: false, mix: 0.6, params: { drive: 70, tone: 3000, level: 0 } },
        { uid: 'b', kind: 'delay', enabled: true, mix: 0.2, params: { time: 1, feedback: 0.5, tone: 2000 } },
      ];
      localStorage.setItem(KEY, JSON.stringify(slots));
      expect(create().slots()).toEqual(slots);
    });

    it('ignore les kinds inconnus ou hérités d\'Object', () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([
          { uid: 'a', kind: 'not-an-effect', enabled: true, mix: 1, params: {} },
          { uid: 'b', kind: 'toString', enabled: true, mix: 1, params: {} },
          { uid: 'c', kind: 'constructor', enabled: true, mix: 1, params: {} },
          { uid: 'd', kind: '__proto__', enabled: true, mix: 1, params: {} },
          { uid: 'e', kind: 'delay', enabled: true, mix: 1, params: {} },
          null,
          42,
          'delay',
        ]),
      );
      expect(create().slots().map((s) => s.uid)).toEqual(['e']);
    });

    it('borne les params, ignore les clés inconnues, complète les manquants', () => {
      localStorage.setItem(
        KEY,
        '[{"uid":"a","kind":"delay","enabled":true,"mix":5,"params":{"feedback":7,"time":-3,"evil":1,"__proto__":{"tone":1}}}]',
      );
      const [s] = create().slots();
      expect(s.params).toEqual({ time: 0.01, feedback: 0.95, tone: 4000 });
      expect(s.mix).toBe(1);
    });

    it('valeurs non numériques ou null → défauts ; enabled non booléen → true', () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([{ uid: 'a', kind: 'compressor', enabled: 'non', mix: 'x', params: { ratio: 'x', threshold: null } }]),
      );
      const [s] = create().slots();
      expect(s.enabled).toBe(true);
      expect(s.mix).toBe(1);
      expect(s.params['ratio']).toBe(4);
      expect(s.params['threshold']).toBe(-24);
    });

    it('maximum 8 slots relus', () => {
      const many = Array.from({ length: 12 }, (_, i) => ({ uid: `u${i}`, kind: 'delay', enabled: true, mix: 0.3, params: {} }));
      localStorage.setItem(KEY, JSON.stringify(many));
      expect(create().slots()).toHaveLength(8);
    });

    it('uid manquant → uid généré ; uid dupliqués → uid uniques en mémoire', () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([
          { kind: 'delay', enabled: true, mix: 0.3, params: {} },
          { uid: 'x', kind: 'delay', enabled: true, mix: 0.3, params: {} },
          { uid: 'x', kind: 'compressor', enabled: true, mix: 0.3, params: {} },
        ]),
      );
      const slots = create().slots();
      expect(slots.length).toBeGreaterThanOrEqual(2);
      expect(new Set(slots.map((s) => s.uid)).size).toBe(slots.length);
      expect(slots.every((s) => s.uid.length > 0)).toBe(true);
    });

    it.each([
      ['JSON invalide', '{oops'],
      ['objet', '{"a":1}'],
      ['null', 'null'],
      ['nombre', '3'],
    ])('stockage corrompu (%s) → vide', (_l, raw) => {
      localStorage.setItem(KEY, raw);
      expect(create().slots()).toEqual([]);
    });
  });

  describe('raccord au moteur audio', () => {
    it("ne touche pas au moteur tant qu'il n'est pas démarré", () => {
      const spy = vi.spyOn(engine, 'setEffects');
      const rack = create();
      rack.add('delay');
      TestBed.tick();
      expect(spy).not.toHaveBeenCalled();
      expect(chain()).toEqual([]);
    });

    it('chaîne vide : seul l\'égaliseur est inséré, inputBus → eq → masterGain', async () => {
      create();
      await start();
      expect(chain()).toHaveLength(1);
      expect(chain()[0]).toBeInstanceOf(EqualizerEffect);
      expect(chain()[0]).toBe(eqService().effect());
      expectWired(chain());
    });

    it('au démarrage : une instance par slot, chaîne = [égaliseur, ...effets dans l\'ordre]', async () => {
      const rack = create();
      rack.add('distortion');
      rack.add('compressor');
      rack.add('delay');
      await start();
      expect(chain()[0]).toBe(eqService().effect());
      expect(rackEffects().map((e) => e.kind)).toEqual(['distortion', 'compressor', 'delay']);
      expect(rackEffects()[0]).toBeInstanceOf(DistortionEffect);
      expect(rackEffects()[1]).toBeInstanceOf(CompressorEffect);
      expect(rackEffects()[2]).toBeInstanceOf(DelayEffect);
      expectWired(chain());
      for (const e of chain()) expect(ctxOf(e)).toBe(engine.context);
    });

    it('applique les réglages persistés aux instances créées', async () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([{ uid: 'a', kind: 'delay', enabled: false, mix: 0.6, params: { time: 1.2, feedback: 0.9, tone: 2000 } }]),
      );
      create();
      await start();
      const fx = rackEffects()[0];
      expect(fx.getParam('time')).toBe(1.2);
      expect(fx.getParam('feedback')).toBe(0.9);
      expect(fx.mix).toBe(0.6);
      expect(fx.bypassed).toBe(true);
      const delay = (engine.context as unknown as FakeAudioContext).createdNodes.find((n) => n instanceof FakeDelayNode) as FakeDelayNode;
      expect(delay.delayTime.value).toBe(1.2);
    });

    it('fonctionne si le moteur a démarré AVANT le pédalier', async () => {
      await start();
      const rack = create();
      rack.add('compressor');
      TestBed.tick();
      expect(chain()[0]).toBeInstanceOf(EqualizerEffect);
      expect(rackEffects().map((e) => e.kind)).toEqual(['compressor']);
      expectWired(chain());
    });

    it("l'égaliseur est en tête même si EqualizerService est instancié et démarré avant le pédalier", async () => {
      eqService();
      await start();
      expect(eqService().effect()).toBeInstanceOf(EqualizerEffect);
      const rack = create();
      rack.add('delay');
      TestBed.tick();
      expect(chain()[0]).toBe(eqService().effect());
      expectWired(chain());
    });

    it('changer param/mix/enabled ne rappelle pas setEffects et ne recrée pas l\'instance', async () => {
      const rack = create();
      rack.add('compressor');
      await start();
      const spy = vi.spyOn(engine, 'setEffects');
      const fx = rackEffects()[0];
      const nodesBefore = (engine.context as unknown as FakeAudioContext).createdNodes.length;
      const uid = rack.slots()[0].uid;
      for (let v = -60; v <= 0; v += 5) {
        rack.setParam(uid, 'threshold', v);
        TestBed.tick();
      }
      rack.setMix(uid, 0.4);
      TestBed.tick();
      rack.setEnabled(uid, false);
      TestBed.tick();
      expect(spy).not.toHaveBeenCalled();
      expect(rackEffects()[0]).toBe(fx);
      expect((engine.context as unknown as FakeAudioContext).createdNodes.length).toBe(nodesBefore);
      expect(fx.getParam('threshold')).toBe(0);
      const comp = (engine.context as unknown as FakeAudioContext).createdNodes.find(
        (n) => n instanceof FakeDynamicsCompressorNode,
      ) as FakeDynamicsCompressorNode;
      expect(comp.threshold.value).toBe(0);
      expect(fx.mix).toBe(0.4);
      expect(fx.bypassed).toBe(true);
      rack.setEnabled(uid, true);
      expect(fx.bypassed).toBe(false);
    });

    it('les changements d\'égaliseur ne recâblent pas non plus la chaîne', async () => {
      create().add('delay');
      await start();
      const spy = vi.spyOn(engine, 'setEffects');
      eqService().setGain(0, 5);
      eqService().applyPreset('rock');
      eqService().setEnabled(false);
      TestBed.tick();
      expect(spy).not.toHaveBeenCalled();
    });

    it('add / remove / move recâblent la chaîne', async () => {
      const rack = create();
      rack.add('compressor');
      await start();
      const comp = rackEffects()[0];

      rack.add('delay');
      TestBed.tick();
      expect(rackEffects().map((e) => e.kind)).toEqual(['compressor', 'delay']);
      expect(rackEffects()[0]).toBe(comp);
      expectWired(chain());

      rack.move(1, 0);
      TestBed.tick();
      expect(rackEffects().map((e) => e.kind)).toEqual(['delay', 'compressor']);
      expect(rackEffects()[1]).toBe(comp);
      expectWired(chain());

      const dispose = vi.spyOn(comp, 'dispose');
      rack.remove(rack.slots()[1].uid);
      TestBed.tick();
      expect(rackEffects().map((e) => e.kind)).toEqual(['delay']);
      expect(dispose).toHaveBeenCalledTimes(1);
      expectWired(chain());
      // aucune fuite : les nœuds du compresseur retiré sont tous déconnectés
      expect(node(comp.input).connections).toEqual([]);
      expect(node(comp.output).connections).toEqual([]);

      rack.clear();
      TestBed.tick();
      expect(chain()).toHaveLength(1);
      expectWired(chain());
    });

    it('remove : tous les nœuds internes de l\'effet retiré sont déconnectés', async () => {
      const rack = create();
      rack.add('delay');
      await start();
      const ctx = engine.context as unknown as FakeAudioContext;
      const before = new Set(ctx.createdNodes);
      rack.add('delay');
      TestBed.tick();
      const added = ctx.createdNodes.filter((n) => !before.has(n));
      expect(added.length).toBeGreaterThan(0);
      rack.remove(rack.slots()[1].uid);
      TestBed.tick();
      expect(added.every((n) => n.connections.length === 0)).toBe(true);
    });

    it('pas de double instanciation : un seul jeu de nœuds par slot après démarrage et ticks répétés', async () => {
      localStorage.setItem(KEY, JSON.stringify([{ uid: 'a', kind: 'delay', enabled: true, mix: 0.3, params: {} }]));
      create();
      await start();
      TestBed.tick();
      await engine.ensureStarted();
      TestBed.tick();
      const delays = (engine.context as unknown as FakeAudioContext).createdNodes.filter((n) => n instanceof FakeDelayNode);
      expect(delays).toHaveLength(1);
    });

    it('suspend / reprise sur le même contexte ne recrée rien', async () => {
      const rack = create();
      rack.add('delay');
      await start();
      const fx = rackEffects()[0];
      await engine.suspend();
      TestBed.tick();
      await start();
      expect(rackEffects()[0]).toBe(fx);
    });

    it('close puis ensureStarted : toutes les instances recréées sur le nouveau contexte, anciennes dispose', async () => {
      const rack = create();
      rack.add('compressor');
      rack.add('delay');
      await start();
      const oldCtx = engine.context;
      const old = rackEffects();
      const oldEq = chain()[0];
      const spies = old.map((e) => vi.spyOn(e, 'dispose'));
      await engine.close();
      TestBed.tick();
      rack.setParam(rack.slots()[1].uid, 'time', 1.5);
      await start();
      expect(engine.context).not.toBe(oldCtx);
      expect(chain()[0]).toBeInstanceOf(EqualizerEffect);
      expect(chain()[0]).not.toBe(oldEq);
      expect(rackEffects().map((e) => e.kind)).toEqual(['compressor', 'delay']);
      rackEffects().forEach((e, i) => expect(e).not.toBe(old[i]));
      spies.forEach((s) => expect(s).toHaveBeenCalledTimes(1));
      for (const e of chain()) expect(ctxOf(e)).toBe(engine.context);
      expect(rackEffects()[1].getParam('time')).toBe(1.5);
      expectWired(chain());
    });

    it("redémarrage pendant close() (state reste 'running') : chaîne reconstruite sur le nouveau contexte", async () => {
      const rack = create();
      rack.add('distortion');
      await start();
      const old = rackEffects()[0];
      const closing = engine.close();
      await engine.ensureStarted();
      await closing;
      TestBed.tick();
      expect(engine.state()).toBe('running');
      expect(chain()).toHaveLength(2);
      expect(rackEffects()[0]).not.toBe(old);
      for (const e of chain()) expect(ctxOf(e)).toBe(engine.context);
      expectWired(chain());
    });

    it("n'insère jamais dans le moteur un effet d'un autre contexte (InvalidAccessError dans un vrai navigateur)", async () => {
      const rack = create();
      rack.add('delay');
      rack.add('compressor');
      const seen: { ctx: unknown; effects: AudioEffect[] }[] = [];
      const orig = engine.setEffects.bind(engine);
      vi.spyOn(engine, 'setEffects').mockImplementation((effects) => {
        seen.push({ ctx: engine.context, effects: [...effects] });
        orig(effects);
      });
      await start();
      await engine.close();
      await start();
      const closing = engine.close();
      await engine.ensureStarted();
      await closing;
      TestBed.tick();
      expect(seen.length).toBeGreaterThan(0);
      for (const call of seen) {
        for (const e of call.effects) expect(ctxOf(e)).toBe(call.ctx);
      }
    });

    it('ngOnDestroy dispose toutes les instances', async () => {
      const rack = create();
      rack.add('delay');
      rack.add('distortion');
      await start();
      const spies = rackEffects().map((e) => vi.spyOn(e, 'dispose'));
      rack.ngOnDestroy();
      spies.forEach((s) => expect(s).toHaveBeenCalledTimes(1));
    });
  });

  describe('applyPreset', () => {
    const HALL = { duration: 1.8, decay: 3, preDelay: 0.02, tone: 7000 };
    const withReverb = () => {
      const rack = create();
      rack.add('reverb');
      return { rack, uid: rack.slots()[0].uid };
    };
    /** Remplace temporairement les presets de la reverb. */
    const withPresets = (presets: unknown, fn: () => void) => {
      const entry = EFFECT_REGISTRY.reverb as { presets?: unknown };
      const saved = entry.presets;
      entry.presets = presets;
      try {
        fn();
      } finally {
        entry.presets = saved;
      }
    };

    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
    });

    it('applique les params du preset au slot (mix et enabled inchangés)', () => {
      const { rack, uid } = withReverb();
      rack.setMix(uid, 0.5);
      rack.setEnabled(uid, false);
      rack.applyPreset(uid, 'hall');
      const [s] = rack.slots();
      expect(s.params).toEqual(HALL);
      expect(s.mix).toBe(0.5);
      expect(s.enabled).toBe(false);
      expect(stored()[0].params).toEqual(HALL);
      rack.applyPreset(uid, 'cathedral');
      expect(rack.slots()[0].params).toEqual({ duration: 6, decay: 2, preDelay: 0.04, tone: 5000 });
    });

    it('n\'affecte que le slot ciblé', () => {
      const rack = create();
      rack.add('reverb');
      rack.add('reverb');
      const [a, b] = rack.slots();
      rack.applyPreset(b.uid, 'plate');
      expect(rack.slots()[0]).toBe(a);
      expect(rack.slots()[1].params['duration']).toBe(2.5);
    });

    it.each(['inconnu', '', 'toString', 'constructor', '__proto__', 'valueOf', 'hasOwnProperty'])(
      'preset inconnu ou hérité d\'Object (%s) ignoré, sans écriture',
      (name) => {
        const { rack, uid } = withReverb();
        const before = rack.slots();
        const setItem = vi.spyOn(localStorage, 'setItem');
        rack.applyPreset(uid, name);
        expect(rack.slots()).toBe(before);
        expect(setItem).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['chorus', 'light'],
      ['chorus', 'thick'],
      ['flanger', 'jet'],
      ['flanger', 'metallic'],
      ['phaser', 'slow'],
      ['phaser', 'fast'],
      ['tremolo', 'soft'],
      ['tremolo', 'helicopter'],
    ] as const)('effets de modulation : %s / %s appliqué au slot et à l\'instance audio', async (kind, name) => {
      const rack = create();
      rack.add(kind);
      await start();
      const uid = rack.slots()[0].uid;
      rack.applyPreset(uid, name);
      const expected = EFFECT_REGISTRY[kind].presets!.find((p) => p.name === name)!.params;
      expect(rack.slots()[0].params).toEqual(expected);
      const [inst] = rackEffects();
      expect(inst.kind).toBe(kind);
      for (const [k, v] of Object.entries(expected)) expect(inst.getParam(k)).toBe(v);
    });

    it('slot inconnu ignoré ; effet sans presets ignoré', () => {
      const rack = create();
      rack.add('compressor');
      rack.add('reverb');
      const before = rack.slots();
      const setItem = vi.spyOn(localStorage, 'setItem');
      rack.applyPreset('autre-uid', 'hall');
      rack.applyPreset(before[0].uid, 'hall');
      rack.applyPreset(before[0].uid, 'toString');
      expect(rack.slots()).toBe(before);
      expect(setItem).not.toHaveBeenCalled();
    });

    it('une seule écriture localStorage par preset', () => {
      const { rack, uid } = withReverb();
      const setItem = vi.spyOn(localStorage, 'setItem');
      rack.applyPreset(uid, 'small-room');
      expect(setItem).toHaveBeenCalledTimes(1);
      expect(setItem).toHaveBeenCalledWith(KEY, expect.any(String));
    });

    it('params bornés, clés de preset inconnues ou héritées ignorées, clés absentes conservées', () => {
      const { rack, uid } = withReverb();
      rack.setParam(uid, 'tone', 3000);
      withPresets(
        [{ name: 'weird', label: 'Bizarre', params: { duration: 100, decay: -5, preDelay: NaN, evil: 1, toString: 2 } }],
        () => rack.applyPreset(uid, 'weird'),
      );
      const [s] = rack.slots();
      expect(s.params).toEqual({ duration: 8, decay: 1, preDelay: 0.02, tone: 3000 });
      expect(Object.keys(stored()[0].params).sort()).toEqual(['decay', 'duration', 'preDelay', 'tone']);
    });

    it('instance vivante mise à jour sans recâbler ni recréer ; une seule régénération de l\'IR après 150 ms', async () => {
      const { rack, uid } = withReverb();
      await start();
      const fx = rackEffects()[0];
      expect(fx).toBeInstanceOf(ReverbEffect);
      const ctx = engine.context as unknown as FakeAudioContext;
      const convolver = ctx.createdNodes.find((n) => n instanceof FakeConvolverNode) as FakeConvolverNode;
      const tone = convolver.connections[0] as FakeBiquadFilterNode;
      expect(tone).toBeInstanceOf(FakeBiquadFilterNode);
      const nodesBefore = ctx.createdNodes.length;
      const setEffects = vi.spyOn(engine, 'setEffects');
      const createBuffer = vi.spyOn(ctx, 'createBuffer');
      const bufBefore = convolver.buffer;
      vi.useFakeTimers();
      rack.applyPreset(uid, 'cathedral');
      TestBed.tick();
      expect(setEffects).not.toHaveBeenCalled();
      expect(rackEffects()[0]).toBe(fx);
      expect(ctx.createdNodes.length).toBe(nodesBefore);
      expect(fx.getParam('duration')).toBe(6);
      expect(fx.getParam('decay')).toBe(2);
      expect(fx.getParam('preDelay')).toBe(0.04);
      expect(fx.getParam('tone')).toBe(5000);
      expect(tone.frequency.value).toBe(5000);
      expect(convolver.buffer).toBe(bufBefore);
      vi.advanceTimersByTime(150);
      expect(createBuffer).toHaveBeenCalledTimes(1);
      expect(convolver.buffer).not.toBe(bufBefore);
      expect(convolver.buffer!.length).toBe(Math.round(6.04 * ctx.sampleRate));
      vi.advanceTimersByTime(1000);
      expect(createBuffer).toHaveBeenCalledTimes(1);
    });

    it('slot reverb persisté : instance créée au démarrage avec les params du slot', async () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([{ uid: 'r', kind: 'reverb', enabled: true, mix: 0.4, params: { duration: 5, decay: 2, preDelay: 0.1, tone: 4000 } }]),
      );
      create();
      await start();
      const fx = rackEffects()[0];
      expect(fx).toBeInstanceOf(ReverbEffect);
      expect(fx.getParam('duration')).toBe(5);
      expect(fx.mix).toBe(0.4);
    });

    it('slot reverb persisté : IR générée une seule fois, directement avec les params du slot (pas les défauts)', async () => {
      localStorage.setItem(
        KEY,
        JSON.stringify([{ uid: 'r', kind: 'reverb', enabled: true, mix: 0.4, params: { duration: 6, decay: 2, preDelay: 0.1, tone: 4000 } }]),
      );
      create();
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      await start();
      const ctx = engine.context as unknown as FakeAudioContext;
      const convolver = ctx.createdNodes.find((n) => n instanceof FakeConvolverNode) as FakeConvolverNode;
      const createBuffer = vi.spyOn(ctx, 'createBuffer');
      // dès la création, l'IR devrait correspondre aux params du slot (6.1 s)
      expect(convolver.buffer!.length).toBe(Math.round(6.1 * ctx.sampleRate));
      vi.advanceTimersByTime(150);
      expect(createBuffer).not.toHaveBeenCalled();
    });

    it('changement de contexte : le minuteur de l\'ancienne instance est annulé (pas de régénération sur le contexte fermé)', async () => {
      const { rack, uid } = withReverb();
      await start();
      const oldCtx = engine.context as unknown as FakeAudioContext;
      const oldConvolver = oldCtx.createdNodes.find((n) => n instanceof FakeConvolverNode) as FakeConvolverNode;
      const oldCreateBuffer = vi.spyOn(oldCtx, 'createBuffer');
      vi.useFakeTimers();
      rack.applyPreset(uid, 'hall');
      await engine.close();
      await start();
      expect(engine.context).not.toBe(oldCtx);
      const before = oldConvolver.buffer;
      vi.advanceTimersByTime(1000);
      expect(oldConvolver.buffer).toBe(before);
      expect(oldCreateBuffer).not.toHaveBeenCalled();
      expect(rackEffects()[0].getParam('duration')).toBe(1.8);
    });

    it('close() sans redémarrage : aucune régénération d\'IR sur le contexte fermé', async () => {
      const { rack, uid } = withReverb();
      await start();
      const oldCtx = engine.context as unknown as FakeAudioContext;
      const createBuffer = vi.spyOn(oldCtx, 'createBuffer');
      vi.useFakeTimers();
      rack.setParam(uid, 'duration', 8);
      await engine.close();
      TestBed.tick();
      expect(oldCtx.state).toBe('closed');
      vi.advanceTimersByTime(1000);
      expect(createBuffer).not.toHaveBeenCalled();
    });
  });

  describe('F10 — replaceAll', () => {
    it('remplace toute la chaîne avec params fournis, défauts pour le reste, enabled true par défaut', () => {
      const rack = create();
      rack.add('delay');
      const oldUid = rack.slots()[0].uid;
      rack.replaceAll([
        { kind: 'reverb', mix: 0.45, params: { duration: 6, decay: 3 } },
        { kind: 'compressor' },
        { kind: 'distortion', enabled: false, mix: 0.3 },
      ]);
      const slots = rack.slots();
      expect(slots.map((s) => s.kind)).toEqual(['reverb', 'compressor', 'distortion']);
      expect(slots.some((s) => s.uid === oldUid)).toBe(false);
      expect(new Set(slots.map((s) => s.uid)).size).toBe(3);
      expect(slots[0].mix).toBe(0.45);
      expect(slots[0].params).toEqual({ duration: 6, decay: 3, preDelay: 0.02, tone: 8000 });
      expect(slots[0].enabled).toBe(true);
      expect(slots[1].mix).toBe(EFFECT_REGISTRY.compressor.defaultMix);
      expect(slots[1].params).toEqual(
        Object.fromEntries(EFFECT_REGISTRY.compressor.paramDefs.map((d) => [d.key, d.defaultValue])),
      );
      expect(slots[2].enabled).toBe(false);
      expect(slots[2].mix).toBe(0.3);
    });

    it('params et mix bornés ; NaN, clés inconnues ou héritées ignorées', () => {
      const rack = create();
      rack.replaceAll([
        { kind: 'reverb', mix: 7, params: { duration: 100, decay: -5, preDelay: NaN, evil: 1, toString: 2 } as Record<string, number> },
        { kind: 'delay', mix: -1 },
        { kind: 'chorus', mix: NaN },
      ]);
      const [rev, del, cho] = rack.slots();
      expect(rev.mix).toBe(1);
      expect(rev.params).toEqual({ duration: 8, decay: 1, preDelay: 0.02, tone: 8000 });
      expect(del.mix).toBe(0);
      expect(cho.mix).toBe(EFFECT_REGISTRY.chorus.defaultMix);
      expect(Object.keys(stored()[0].params).sort()).toEqual(['decay', 'duration', 'preDelay', 'tone']);
    });

    it("kinds inconnus ou hérités d'Object ignorés", () => {
      const rack = create();
      rack.replaceAll([
        { kind: 'nope' as never },
        { kind: 'toString' as never },
        { kind: '__proto__' as never },
        { kind: 'constructor' as never },
        { kind: 'delay' },
      ]);
      expect(rack.slots().map((s) => s.kind)).toEqual(['delay']);
    });

    it('au plus MAX_SLOTS effets (les kinds ignorés ne comptent pas)', () => {
      const rack = create();
      const defs = [{ kind: 'nope' as never }, ...Array.from({ length: 12 }, () => ({ kind: 'delay' as const }))];
      rack.replaceAll(defs);
      expect(rack.slots()).toHaveLength(MAX_SLOTS);
    });

    it('liste vide → pédalier vide', () => {
      const rack = create();
      rack.add('delay');
      rack.replaceAll([]);
      expect(rack.slots()).toEqual([]);
      expect(stored()).toEqual([]);
    });

    it('une seule écriture localStorage', () => {
      const rack = create();
      rack.add('delay');
      const setItem = vi.spyOn(localStorage, 'setItem');
      rack.replaceAll([{ kind: 'reverb' }, { kind: 'chorus' }, { kind: 'compressor' }]);
      expect(setItem).toHaveBeenCalledTimes(1);
      expect(setItem).toHaveBeenCalledWith(KEY, expect.any(String));
      expect(stored().map((s: { kind: string }) => s.kind)).toEqual(['reverb', 'chorus', 'compressor']);
      setItem.mockRestore();
    });

    it("ne modifie pas l'objet params fourni", () => {
      const rack = create();
      const params = Object.freeze({ duration: 100 });
      expect(() => rack.replaceAll([{ kind: 'reverb', params }])).not.toThrow();
      expect(params.duration).toBe(100);
    });

    it('moteur démarré : une seule reconstruction (setEffects appelé une fois), chaîne câblée, anciennes instances libérées', async () => {
      const rack = create();
      rack.add('delay');
      rack.add('compressor');
      await start();
      const old = rackEffects();
      const spies = old.map((e) => vi.spyOn(e, 'dispose'));
      const setEffects = vi.spyOn(engine, 'setEffects');
      rack.replaceAll([{ kind: 'reverb', mix: 0.4 }, { kind: 'chorus' }, { kind: 'distortion' }]);
      TestBed.tick();
      TestBed.tick();
      expect(setEffects).toHaveBeenCalledTimes(1);
      expect(chain()[0]).toBeInstanceOf(EqualizerEffect);
      expect(rackEffects().map((e) => e.kind)).toEqual(['reverb', 'chorus', 'distortion']);
      expectWired(chain());
      for (const spy of spies) expect(spy).toHaveBeenCalledTimes(1);
      for (const e of old) {
        expect(node(e.input).connections).toEqual([]);
        expect(node(e.output).connections).toEqual([]);
      }
      expect(rackEffects()[0].mix).toBe(0.4);
    });

    it("moteur arrêté : aucune construction, instances créées au démarrage avec les params", async () => {
      const rack = create();
      const setEffects = vi.spyOn(engine, 'setEffects');
      rack.replaceAll([{ kind: 'reverb', params: { tone: 6000 } }]);
      TestBed.tick();
      expect(setEffects).not.toHaveBeenCalled();
      await start();
      expect(rackEffects().map((e) => e.kind)).toEqual(['reverb']);
      expect(rackEffects()[0].getParam('tone')).toBe(6000);
    });
  });
});
