import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { AmbienceService } from './ambience.service';
import { AMBIENCE_PRESETS } from './ambience-presets';
import { AudioEngineService } from './audio-engine.service';
import { EffectsRackService } from './effects-rack.service';
import { EqualizerService } from './equalizer.service';
import { PlayerService } from '../services/player.service';
import { installFakeAudioContext } from '../testing/fake-audio-context';

const preset = (name: string) => AMBIENCE_PRESETS.find((p) => p.name === name)!;

describe('AmbienceService', () => {
  let restore: () => void;
  let ambience: AmbienceService;
  let player: PlayerService;
  let eq: EqualizerService;
  let rack: EffectsRackService;
  let engine: AudioEngineService;

  beforeEach(() => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ providers: [provideHttpClient()] });
    ambience = TestBed.inject(AmbienceService);
    player = TestBed.inject(PlayerService);
    eq = TestBed.inject(EqualizerService);
    rack = TestBed.inject(EffectsRackService);
    engine = TestBed.inject(AudioEngineService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('Slowed + Reverb : vitesse, hauteur, gains, égaliseur activé et pédalier appliqués', () => {
    eq.setEnabled(false);
    rack.add('delay');
    ambience.apply('slowed-reverb');
    const p = preset('slowed-reverb');
    expect(player.playbackRate()).toBe(p.playbackRate);
    expect(player.preservePitch()).toBe(false);
    expect(eq.gains()).toEqual(p.eqGains);
    expect(eq.enabled()).toBe(true);
    expect(rack.slots().map((s) => s.kind)).toEqual(['reverb']);
    expect(rack.slots()[0].mix).toBe(0.45);
    expect(rack.slots()[0].params['duration']).toBe(6);
    expect(engine.decks[0].playbackRate).toBe(p.playbackRate);
    expect(engine.decks[0].preservesPitch).toBe(false);
  });

  it.each(AMBIENCE_PRESETS.map((p) => p.name))('%s : état final conforme au preset', (name) => {
    const p = preset(name);
    rack.add('flanger');
    ambience.apply(name);
    expect(player.playbackRate()).toBe(p.playbackRate);
    expect(player.preservePitch()).toBe(p.preservePitch);
    expect(eq.gains()).toEqual(p.eqGains);
    expect(rack.slots().map((s) => s.kind)).toEqual(p.rack.map((r) => r.kind));
  });

  it('« Aucune » : remet ×1, hauteur conservée, gains plats (preset flat), pédalier vide', () => {
    ambience.apply('nightcore');
    ambience.apply('none');
    expect(player.playbackRate()).toBe(1);
    expect(player.preservePitch()).toBe(true);
    expect(eq.gains().every((g) => g === 0)).toBe(true);
    expect(eq.preset()).toBe('flat');
    expect(rack.slots()).toEqual([]);
  });

  it("gains plats : n'active pas l'égaliseur désactivé", () => {
    eq.setEnabled(false);
    ambience.apply('none');
    expect(eq.enabled()).toBe(false);
  });

  it('nom inconnu ou hérité ignoré : rien ne change', () => {
    rack.add('delay');
    player.setPlaybackRate(1.2);
    eq.applyPreset('rock');
    const slots = rack.slots();
    for (const n of ['inconnu', 'toString', '__proto__', '']) ambience.apply(n);
    expect(rack.slots()).toBe(slots);
    expect(player.playbackRate()).toBe(1.2);
    expect(eq.preset()).toBe('rock');
  });

  it('moteur démarré : une seule reconstruction de la chaîne par ambiance', async () => {
    await engine.ensureStarted();
    TestBed.tick();
    const setEffects = vi.spyOn(engine, 'setEffects');
    ambience.apply('lofi');
    TestBed.tick();
    expect(setEffects).toHaveBeenCalledTimes(1);
    expect(engine.effects().slice(1).map((e) => (e as unknown as { kind: string }).kind)).toEqual(['distortion', 'chorus', 'bitcrusher']);
  });

  it('persistance : vitesse, égaliseur et pédalier enregistrés', () => {
    ambience.apply('nightcore');
    expect(JSON.parse(localStorage.getItem('gpc_playback')!)).toEqual({ rate: 1.25, preservePitch: false });
    expect(JSON.parse(localStorage.getItem('gpc_equalizer')!).gains).toEqual(preset('nightcore').eqGains);
    expect(JSON.parse(localStorage.getItem('gpc_effects_rack')!).map((s: { kind: string }) => s.kind)).toEqual(['compressor']);
  });
});
