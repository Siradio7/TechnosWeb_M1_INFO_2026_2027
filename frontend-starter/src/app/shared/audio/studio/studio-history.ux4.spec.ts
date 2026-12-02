import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { installFakeAudioContext } from '../../testing/fake-audio-context';
import { PlayerService } from '../../services/player.service';
import { AuthService } from '../../services/auth.service';
import { SessionService } from '../../services/session.service';
import { AudioEngineService } from '../audio-engine.service';
import { EffectsRackService } from '../effects-rack.service';
import { EqualizerService } from '../equalizer.service';
import { EFFECT_REGISTRY } from '../effects/effect-registry';
import { RackEffectKind } from '../effects/rack-effect';
import { StudioHistoryService } from './studio-history.service';
import { HISTORY_LIMIT } from './undo-history';

/** Premier type d'effet ayant au moins deux potards. */
const TWO_KNOBS = (Object.keys(EFFECT_REGISTRY) as RackEffectKind[]).find((k) => EFFECT_REGISTRY[k].paramDefs.length >= 2)!;

describe('StudioHistoryService — UX4 (adverse)', () => {
  let restore: () => void;
  let history: StudioHistoryService;
  let rack: EffectsRackService;
  let eq: EqualizerService;
  let player: PlayerService;
  let clock = 0;

  const mid = (kind: RackEffectKind, i: number, f: number) => {
    const d = EFFECT_REGISTRY[kind].paramDefs[i];
    return d.min + (d.max - d.min) * f;
  };

  beforeEach(() => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: '**', children: [] }]), provideHttpClient()] });
    history = TestBed.inject(StudioHistoryService);
    rack = TestBed.inject(EffectsRackService);
    eq = TestBed.inject(EqualizerService);
    player = TestBed.inject(PlayerService);
    clock = 0;
    history.now = () => clock;
    TestBed.tick();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  /** Fait avancer l'horloge au-delà de la fenêtre de regroupement. */
  const later = () => (clock += 5000);

  it('borne la pile à 50 pas : les plus anciens sont oubliés, état restauré correct', () => {
    for (let i = 1; i <= 60; i++) {
      later();
      eq.setGain(0, i % 2 ? 3 : -3);
      eq.setGain(1, i / 10);
      TestBed.tick();
    }
    let n = 0;
    while (history.undo()) n++;
    expect(n).toBe(HISTORY_LIMIT);
    // État après le pas 10.
    expect(eq.gains()[1]).toBe(1);
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(true);
  });

  it('une nouvelle action après Annuler vide Rétablir', () => {
    rack.add('delay');
    TestBed.tick();
    later();
    rack.add('reverb');
    TestBed.tick();
    history.undo();
    expect(history.canRedo()).toBe(true);
    later();
    eq.setGain(2, 4);
    TestBed.tick();
    expect(history.canRedo()).toBe(false);
    expect(history.redo()).toBe(false);
  });

  it('Annuler ne s\'enregistre pas lui-même, pour chaque nature de réglage', () => {
    rack.add(TWO_KNOBS);
    TestBed.tick();
    const uid = rack.slots()[0].uid;
    const steps: (() => void)[] = [
      () => player.setPlaybackRate(0.8),
      () => player.setPreservePitch(!player.preservePitch()),
      () => eq.setGain(3, 5),
      () => eq.setEnabled(false),
      () => rack.setEnabled(uid, false),
      () => rack.setMix(uid, 0.2),
      () => rack.setParam(uid, EFFECT_REGISTRY[TWO_KNOBS].paramDefs[0].key, mid(TWO_KNOBS, 0, 0.9)),
      () => rack.add('delay'),
      () => rack.move(0, 1),
    ];
    for (const s of steps) {
      later();
      s();
      TestBed.tick();
    }
    const final = JSON.stringify(rack.slots());
    for (let i = 0; i < steps.length; i++) {
      expect(history.undo()).toBe(true);
      TestBed.tick();
      expect(history.canRedo()).toBe(true);
    }
    expect(rack.slots()).toHaveLength(1);
    expect(player.playbackRate()).toBe(1);
    for (let i = 0; i < steps.length; i++) {
      expect(history.redo()).toBe(true);
      TestBed.tick();
    }
    expect(history.canRedo()).toBe(false);
    expect(JSON.stringify(rack.slots())).toBe(final);
  });

  it('restore conserve uids et ordre après retrait d\'une pédale du milieu (moteur démarré)', async () => {
    const engine = TestBed.inject(AudioEngineService);
    await engine.ensureStarted();
    rack.add('delay');
    rack.add('reverb');
    rack.add('compressor');
    TestBed.tick();
    const order = rack.slots().map((s) => s.uid);
    const firstInstance = engine.effects()[1];
    later();
    rack.remove(order[1]);
    TestBed.tick();
    history.undo();
    TestBed.tick();
    expect(rack.slots().map((s) => s.uid)).toEqual(order);
    // L'instance inchangée est réutilisée ; la chaîne contient égaliseur + 3 pédales.
    expect(engine.effects()).toHaveLength(4);
    expect(engine.effects()[1]).toBe(firstInstance);
  });

  it('undo pendant un geste de potard : le geste en cours est annulé, la suite forme un nouveau pas', () => {
    rack.add(TWO_KNOBS);
    TestBed.tick();
    const uid = rack.slots()[0].uid;
    const key = EFFECT_REGISTRY[TWO_KNOBS].paramDefs[0].key;
    const initial = rack.slots()[0].params[key];
    later();
    rack.setParam(uid, key, mid(TWO_KNOBS, 0, 0.3));
    TestBed.tick();
    clock += 50;
    rack.setParam(uid, key, mid(TWO_KNOBS, 0, 0.4)); // pas encore observé par l'effet
    history.undo();
    expect(rack.slots()[0].params[key]).toBe(initial);
    clock += 50;
    rack.setParam(uid, key, mid(TWO_KNOBS, 0, 0.5));
    TestBed.tick();
    expect(history.canRedo()).toBe(false);
    history.undo();
    expect(rack.slots()[0].params[key]).toBe(initial);
    // L'ajout reste annulable.
    expect(history.canUndo()).toBe(true);
  });

  it('témoin : un même potard bougé en continu reste un seul pas', () => {
    rack.add(TWO_KNOBS);
    TestBed.tick();
    const uid = rack.slots()[0].uid;
    const key = EFFECT_REGISTRY[TWO_KNOBS].paramDefs[0].key;
    later();
    for (let i = 1; i <= 20; i++) {
      clock += 100;
      rack.setParam(uid, key, mid(TWO_KNOBS, 0, i / 25));
      TestBed.tick();
    }
    history.undo();
    expect(history.canUndo()).toBe(true);
    history.undo();
    expect(rack.slots()).toHaveLength(0);
  });

  it('non-régression : deux potards différents de la même pédale bougés à < 400 ms fusionnent en un seul pas', () => {
    rack.add(TWO_KNOBS);
    TestBed.tick();
    const uid = rack.slots()[0].uid;
    const [k0, k1] = EFFECT_REGISTRY[TWO_KNOBS].paramDefs.map((d) => d.key);
    later();
    rack.setParam(uid, k0, mid(TWO_KNOBS, 0, 0.9));
    TestBed.tick();
    const v0 = rack.slots()[0].params[k0];
    clock += 200;
    rack.setParam(uid, k1, mid(TWO_KNOBS, 1, 0.9));
    TestBed.tick();
    history.undo();
    // Attendu : seul le second potard est annulé.
    expect(rack.slots()[0].params[k0]).toBe(v0);
  });

  it('non-régression : deux pédales du même type réglées à < 400 ms fusionnent en un seul pas', () => {
    rack.add('delay');
    rack.add('delay');
    TestBed.tick();
    const [a, b] = rack.slots().map((s) => s.uid);
    const key = EFFECT_REGISTRY.delay.paramDefs[0].key;
    later();
    rack.setParam(a, key, mid('delay', 0, 0.9));
    TestBed.tick();
    const va = rack.slots()[0].params[key];
    clock += 200;
    rack.setParam(b, key, mid('delay', 0, 0.9));
    TestBed.tick();
    history.undo();
    expect(rack.slots()[0].params[key]).toBe(va);
  });

  it("non-régression : deux bandes d'égaliseur différentes réglées à < 400 ms fusionnent en un seul pas", () => {
    later();
    eq.setGain(0, 6);
    TestBed.tick();
    clock += 200;
    eq.setGain(9, -6);
    TestBed.tick();
    history.undo();
    expect(eq.gains()[0]).toBe(6);
  });

  it("non-régression : l'historique survit à la déconnexion (le compte suivant peut annuler les réglages du précédent)", () => {
    rack.add('delay');
    TestBed.tick();
    const session = TestBed.inject(SessionService);
    TestBed.inject(AuthService).currentUser.set({ id: 'u1', name: 'A', email: 'a@x' } as never);
    session.logout();
    TestBed.tick();
    expect(history.canUndo()).toBe(false);
  });
});
