import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { AudioEngineService } from './audio-engine.service';
import { EqualizerService } from './equalizer.service';
import { EqualizerEffect } from './effects/equalizer.effect';
import { EQ_PRESETS } from './effects/equalizer-bands';
import { FakeAudioContext, FakeBiquadFilterNode, FakeGainNode, installFakeAudioContext } from '../testing/fake-audio-context';

const KEY = 'gpc_equalizer';
const ZEROS = new Array(10).fill(0);

describe('EqualizerService', () => {
  let restore: () => void;
  let engine: AudioEngineService;

  const create = () => TestBed.inject(EqualizerService);
  const stored = () => JSON.parse(localStorage.getItem(KEY) ?? 'null');
  // La chaîne du moteur est assemblée par EffectsRackService (F6) : on lit l'instance exposée par le service.
  const currentEq = () => TestBed.inject(EqualizerService).effect() ?? undefined;
  const filtersOf = (ctx: unknown) =>
    (ctx as FakeAudioContext).createdNodes.filter((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode[];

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

  describe('état et persistance', () => {
    it("état initial : 10 zéros, preset 'flat', activé", () => {
      const eq = create();
      expect(eq.gains()).toEqual(ZEROS);
      expect(eq.preset()).toBe('flat');
      expect(eq.enabled()).toBe(true);
    });

    it("setGain met à jour la bande, passe en 'custom' et persiste", () => {
      const eq = create();
      eq.setGain(2, 4.5);
      expect(eq.gains()[2]).toBe(4.5);
      expect(eq.preset()).toBe('custom');
      expect(stored()).toEqual({ gains: [0, 0, 4.5, 0, 0, 0, 0, 0, 0, 0], preset: 'custom', enabled: true });
    });

    it("remettre à la main les gains d'un preset laisse le preset à 'custom' (comportement spécifié)", () => {
      const eq = create();
      eq.applyPreset('bass');
      eq.setGain(0, 0);
      eq.setGain(0, EQ_PRESETS.bass.gains[0]);
      expect(eq.gains()).toEqual(EQ_PRESETS.bass.gains);
      expect(eq.preset()).toBe('custom');
    });

    it('setGain borne la valeur et ignore les index invalides', () => {
      const eq = create();
      eq.setGain(0, 50);
      eq.setGain(1, -50);
      expect(eq.gains().slice(0, 2)).toEqual([12, -12]);
      eq.setGain(10, 3);
      eq.setGain(-1, 3);
      expect(eq.gains()).toEqual([12, -12, 0, 0, 0, 0, 0, 0, 0, 0]);
    });

    it('gains() est un nouveau tableau à chaque modification (signal immuable)', () => {
      const eq = create();
      const before = eq.gains();
      eq.setGain(0, 3);
      expect(eq.gains()).not.toBe(before);
      expect(before[0]).toBe(0);
    });

    it('applyPreset applique les gains du preset et persiste', () => {
      const eq = create();
      eq.applyPreset('rock');
      expect(eq.gains()).toEqual(EQ_PRESETS.rock.gains);
      expect(eq.preset()).toBe('rock');
      expect(stored()).toEqual({ gains: [...EQ_PRESETS.rock.gains], preset: 'rock', enabled: true });
    });

    it('reset remet à plat', () => {
      const eq = create();
      eq.applyPreset('bass');
      eq.setGain(4, 3);
      eq.reset();
      expect(eq.gains()).toEqual(ZEROS);
      expect(eq.preset()).toBe('flat');
      expect(stored().preset).toBe('flat');
    });

    it('setEnabled modifie et persiste', () => {
      const eq = create();
      eq.setEnabled(false);
      expect(eq.enabled()).toBe(false);
      expect(stored().enabled).toBe(false);
    });

    it('relit l\'état persisté au démarrage', () => {
      localStorage.setItem(KEY, JSON.stringify({ gains: [...EQ_PRESETS.vocal.gains], preset: 'vocal', enabled: false }));
      const eq = create();
      expect(eq.gains()).toEqual(EQ_PRESETS.vocal.gains);
      expect(eq.preset()).toBe('vocal');
      expect(eq.enabled()).toBe(false);
    });

    it('borne les valeurs persistées hors limites', () => {
      localStorage.setItem(KEY, JSON.stringify({ gains: [40, -40, 0, 0, 0, 0, 0, 0, 0, 0], preset: 'custom', enabled: true }));
      const eq = create();
      expect(eq.gains().slice(0, 2)).toEqual([12, -12]);
    });

    it.each([
      ['JSON invalide', '{pas du json'],
      ['null', 'null'],
      ['nombre', '42'],
      ['trop peu de valeurs', JSON.stringify({ gains: [1, 2, 3], preset: 'custom', enabled: false })],
      ['trop de valeurs', JSON.stringify({ gains: new Array(11).fill(1), preset: 'custom', enabled: false })],
      ['valeur non numérique', JSON.stringify({ gains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 'x'], preset: 'custom', enabled: false })],
      ['valeur null', JSON.stringify({ gains: [1, 2, 3, 4, 5, 6, 7, 8, 9, null], preset: 'custom', enabled: false })],
      ['gains absents', JSON.stringify({ preset: 'rock', enabled: false })],
    ])('revient aux défauts si le stockage est corrompu (%s)', (_label, raw) => {
      localStorage.setItem(KEY, raw);
      const eq = create();
      expect(eq.gains()).toEqual(ZEROS);
      expect(eq.preset()).toBe('flat');
      expect(eq.enabled()).toBe(true);
    });

    it("preset persisté inconnu → 'custom'", () => {
      localStorage.setItem(KEY, JSON.stringify({ gains: ZEROS, preset: 'jazz', enabled: true }));
      expect(create().preset()).toBe('custom');
    });

    // DÉFAUT : `preset in EQ_PRESETS` remonte la chaîne de prototypes.
    it.each(['toString', 'constructor', '__proto__', 'hasOwnProperty'])(
      "preset persisté '%s' (propriété héritée d'Object) → 'custom'",
      (name) => {
        localStorage.setItem(KEY, `{"gains":[0,0,0,0,0,0,0,0,0,0],"preset":"${name}","enabled":true}`);
        expect(create().preset()).toBe('custom');
      },
    );
  });

  describe('raccord au moteur audio', () => {
    it("ne crée pas d'effet tant que le moteur n'est pas démarré", () => {
      const eq = create();
      TestBed.tick();
      expect(eq.effect()).toBeNull();
      expect(engine.effects()).toEqual([]);
    });

    it("n'appelle jamais engine.setEffects (la chaîne est assemblée par le pédalier)", async () => {
      const spy = vi.spyOn(engine, 'setEffects');
      const eq = create();
      await engine.ensureStarted();
      TestBed.tick();
      eq.setGain(0, 3);
      eq.setEnabled(false);
      await engine.close();
      await engine.ensureStarted();
      TestBed.tick();
      expect(eq.effect()).toBeInstanceOf(EqualizerEffect);
      expect(spy).not.toHaveBeenCalled();
    });

    it('crée un EqualizerEffect sur le contexte du moteur quand celui-ci démarre et l\'expose via effect()', async () => {
      const eq = create();
      eq.applyPreset('bass');
      TestBed.tick();
      await engine.ensureStarted();
      TestBed.tick();
      const fx = currentEq();
      expect(fx).toBeInstanceOf(EqualizerEffect);
      expect(fx!.gains).toEqual(EQ_PRESETS.bass.gains);
      expect((fx!.input as unknown as FakeGainNode).context).toBe(engine.context);
      // filtres réellement créés dans le contexte du moteur
      expect(filtersOf(engine.context)).toHaveLength(10);
      // Le raccord inputBus → égaliseur → masterGain est vérifié dans effects-rack.service.spec.ts.
    });

    it('branche aussi l\'égaliseur si le moteur a démarré AVANT l\'instanciation du service', async () => {
      await engine.ensureStarted();
      TestBed.tick();
      const eq = create();
      TestBed.tick();
      expect(currentEq()).toBeInstanceOf(EqualizerEffect);
      expect(eq.gains()).toEqual(ZEROS);
    });

    it('applique gains/preset/enabled à l\'effet existant sans le recréer', async () => {
      const eq = create();
      await engine.ensureStarted();
      TestBed.tick();
      const fx = currentEq()!;
      const filters = filtersOf(engine.context);

      eq.setGain(0, 6);
      TestBed.tick();
      expect(fx.gains[0]).toBe(6);
      expect(filters[0].gain.value).toBe(6);

      eq.applyPreset('electro');
      TestBed.tick();
      expect(fx.gains).toEqual(EQ_PRESETS.electro.gains);

      eq.setEnabled(false);
      TestBed.tick();
      expect(fx.bypassed).toBe(true);
      expect(filters.every((f) => f.gain.value === 0)).toBe(true);

      eq.setEnabled(true);
      TestBed.tick();
      expect(fx.bypassed).toBe(false);
      expect(filters.map((f) => f.gain.value)).toEqual(EQ_PRESETS.electro.gains);

      expect(currentEq()).toBe(fx);
      expect(filtersOf(engine.context)).toHaveLength(10); // aucun nouveau nœud
    });

    it("respecte l'état désactivé persisté à la création de l'effet", async () => {
      localStorage.setItem(KEY, JSON.stringify({ gains: [...EQ_PRESETS.rock.gains], preset: 'rock', enabled: false }));
      create();
      await engine.ensureStarted();
      TestBed.tick();
      const fx = currentEq()!;
      expect(fx.bypassed).toBe(true);
      expect(fx.gains).toEqual(EQ_PRESETS.rock.gains);
      expect(filtersOf(engine.context).every((f) => f.gain.value === 0)).toBe(true);
    });

    it('suspend/reprise sur le même contexte ne recrée pas l\'effet', async () => {
      create();
      await engine.ensureStarted();
      TestBed.tick();
      const fx = currentEq();
      await engine.suspend();
      TestBed.tick();
      await engine.ensureStarted();
      TestBed.tick();
      expect(currentEq()).toBe(fx);
      expect(filtersOf(engine.context)).toHaveLength(10);
    });

    it("après close() puis ensureStarted(), recrée l'effet sur le nouveau contexte et dispose l'ancien", async () => {
      const eq = create();
      await engine.ensureStarted();
      TestBed.tick();
      const oldFx = currentEq()!;
      const oldCtx = engine.context;
      const dispose = vi.spyOn(oldFx, 'dispose');

      await engine.close();
      TestBed.tick();
      eq.setGain(1, 5);
      await engine.ensureStarted();
      TestBed.tick();

      const newFx = currentEq()!;
      expect(engine.context).not.toBe(oldCtx);
      expect(newFx).toBeInstanceOf(EqualizerEffect);
      expect(newFx).not.toBe(oldFx);
      expect(dispose).toHaveBeenCalledTimes(1);
      expect(newFx.gains[1]).toBe(5);
      expect(filtersOf(engine.context)).toHaveLength(10);
      expect((newFx.input as unknown as FakeGainNode).context).toBe(engine.context);
      // Le recâblage inputBus → nouvel égaliseur est vérifié dans effects-rack.service.spec.ts.
    });

    it('close() puis ensureStarted() dans la même tâche (sans tick intermédiaire) recrée l\'effet', async () => {
      create();
      await engine.ensureStarted();
      TestBed.tick();
      const oldFx = currentEq();
      await engine.close();
      await engine.ensureStarted();
      TestBed.tick();
      expect(currentEq()).toBeInstanceOf(EqualizerEffect);
      expect(currentEq()).not.toBe(oldFx);
    });

    // DÉFAUT : l'effect() ne dépend que de engine.state() ; engine.context n'est pas un signal.
    it("redémarrage pendant close() (state reste 'running') : l'égaliseur est rebranché sur le nouveau contexte", async () => {
      create();
      await engine.ensureStarted();
      TestBed.tick();
      const closing = engine.close();
      await engine.ensureStarted();
      await closing;
      TestBed.tick();
      expect(engine.state()).toBe('running');
      expect(currentEq()).toBeInstanceOf(EqualizerEffect);
      expect((currentEq()!.input as unknown as FakeGainNode).context).toBe(engine.context);
    });
  });

  describe('F10 — setGains', () => {
    const LOFI = [0, 1, 2, 2, 1, 0, -2, -5, -9, -12];

    it("remplace les 10 gains, preset 'custom' et persiste en une seule écriture", () => {
      const eq = create();
      const setItem = vi.spyOn(localStorage, 'setItem');
      eq.setGains(LOFI);
      expect(eq.gains()).toEqual(LOFI);
      expect(eq.preset()).toBe('custom');
      expect(setItem).toHaveBeenCalledTimes(1);
      expect(stored()).toEqual({ gains: LOFI, preset: 'custom', enabled: true });
      setItem.mockRestore();
    });

    it('valeurs bornées à [−12, 12] et NaN → 0', () => {
      const eq = create();
      eq.setGains([30, -30, NaN, 12, -12, 0.5, Infinity, -Infinity, 0, 1]);
      expect(eq.gains()).toEqual([12, -12, 0, 12, -12, 0.5, 12, -12, 0, 1]);
    });

    it.each(Object.keys(EQ_PRESETS))("gains identiques au preset '%s' → ce preset", (name) => {
      const eq = create();
      eq.setGain(0, 3);
      eq.setGains([...EQ_PRESETS[name as keyof typeof EQ_PRESETS].gains]);
      expect(eq.preset()).toBe(name);
    });

    it("gains bornés égaux à un preset après bornage → ce preset ; écart d'une bande → 'custom'", () => {
      const eq = create();
      eq.setGains([0, 0, 0, 0, 0, 0, 0, 0, 0, -0]);
      expect(eq.preset()).toBe('flat');
      const almost = [...EQ_PRESETS.bass.gains];
      almost[9] = 0.5;
      eq.setGains(almost);
      expect(eq.preset()).toBe('custom');
    });

    it('longueur ≠ 10 : ignoré, rien écrit', () => {
      const eq = create();
      eq.applyPreset('rock');
      const setItem = vi.spyOn(localStorage, 'setItem');
      eq.setGains([1, 2, 3]);
      eq.setGains(new Array(11).fill(1));
      eq.setGains([]);
      expect(eq.gains()).toEqual(EQ_PRESETS.rock.gains);
      expect(eq.preset()).toBe('rock');
      expect(setItem).not.toHaveBeenCalled();
      setItem.mockRestore();
    });

    it("ne modifie pas le tableau fourni et n'en garde pas la référence", () => {
      const eq = create();
      const input = [20, 0, 0, 0, 0, 0, 0, 0, 0, 0];
      eq.setGains(input);
      expect(input[0]).toBe(20);
      input[1] = 5;
      expect(eq.gains()[1]).toBe(0);
    });

    it("met à jour l'effet vivant (filtres) sans recréer l'instance", async () => {
      const eq = create();
      await engine.ensureStarted();
      TestBed.tick();
      const live = currentEq()!;
      expect(live).toBeInstanceOf(EqualizerEffect);
      eq.setGains(LOFI);
      TestBed.tick();
      expect(currentEq()).toBe(live);
      expect(live.gains).toEqual(LOFI);
      const filters = filtersOf(engine.context);
      expect(filters.map((f) => f.gain.value)).toEqual(LOFI);
    });

    it("ne change pas l'activation", () => {
      const eq = create();
      eq.setEnabled(false);
      eq.setGains(LOFI);
      expect(eq.enabled()).toBe(false);
    });
  });
});
