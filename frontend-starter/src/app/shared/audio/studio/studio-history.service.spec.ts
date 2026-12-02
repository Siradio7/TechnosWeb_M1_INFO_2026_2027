import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { installFakeAudioContext } from '../../testing/fake-audio-context';
import { PlayerService } from '../../services/player.service';
import { EffectsRackService } from '../effects-rack.service';
import { EqualizerService } from '../equalizer.service';
import { EFFECT_REGISTRY } from '../effects/effect-registry';
import { StudioHistoryService } from './studio-history.service';

describe('StudioHistoryService', () => {
  let restore: () => void;
  let history: StudioHistoryService;
  let rack: EffectsRackService;
  let eq: EqualizerService;
  let clock = 0;

  beforeEach(() => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({});
    history = TestBed.inject(StudioHistoryService);
    rack = TestBed.inject(EffectsRackService);
    eq = TestBed.inject(EqualizerService);
    clock = 0;
    history.now = () => clock;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('vide au départ : Annuler et Rétablir indisponibles', () => {
    TestBed.tick();
    expect(history.canUndo()).toBe(false);
    expect(history.canRedo()).toBe(false);
    expect(history.undo()).toBe(false);
  });

  it("annule et rétablit l'ajout d'une pédale, avec annonce", () => {
    rack.add('delay');
    TestBed.tick();
    expect(history.canUndo()).toBe(true);
    expect(history.undo()).toBe(true);
    expect(rack.slots()).toHaveLength(0);
    expect(history.announcement()).toBe(`Annulé : ajout de ${EFFECT_REGISTRY.delay.label}`);
    expect(history.canRedo()).toBe(true);
    history.redo();
    expect(rack.slots()).toHaveLength(1);
    expect(history.announcement()).toContain('Rétabli');
    // La restauration n'est pas enregistrée comme un nouveau pas.
    TestBed.tick();
    expect(history.canRedo()).toBe(false);
    history.undo();
    expect(history.canUndo()).toBe(false);
  });

  it('un geste continu sur un potard = un seul pas', () => {
    rack.add('delay');
    TestBed.tick();
    const uid = rack.slots()[0].uid;
    const key = EFFECT_REGISTRY.delay.paramDefs[0].key;
    const initial = rack.slots()[0].params[key];
    const def = EFFECT_REGISTRY.delay.paramDefs[0];
    clock = 1000;
    for (let i = 1; i <= 5; i++) {
      clock += 50;
      rack.setParam(uid, key, def.min + ((def.max - def.min) * i) / 10);
      TestBed.tick();
    }
    history.undo();
    expect(rack.slots()[0].params[key]).toBe(initial);
    // Le pas précédent (l'ajout) est toujours là.
    expect(history.canUndo()).toBe(true);
  });

  it("annule un changement d'égaliseur et une application d'ambiance groupée", () => {
    eq.setGain(0, 6);
    TestBed.tick();
    clock = 1000;
    TestBed.inject(PlayerService).setPlaybackRate(0.8);
    rack.add('reverb');
    TestBed.tick();
    history.undo();
    expect(rack.slots()).toHaveLength(0);
    expect(TestBed.inject(PlayerService).playbackRate()).toBe(1);
    expect(history.announcement()).toBe('Annulé : application de réglages');
    history.undo();
    expect(eq.gains()[0]).toBe(0);
  });
});
