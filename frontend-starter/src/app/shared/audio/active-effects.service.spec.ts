import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActiveEffectsService } from './active-effects.service';
import { AudioEngineService } from './audio-engine.service';
import { PlayerService } from '../services/player.service';
import { EqualizerService } from './equalizer.service';
import { EffectsRackService } from './effects-rack.service';
import { RackSlot } from './effects/rack-slot';
import { RackEffectKind } from './effects/rack-effect';

const FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
const BASS = [6, 5, 4, 2, 0, 0, 0, 0, 0, 0];
const slot = (uid: string, kind: RackEffectKind, enabled: boolean): RackSlot => ({ uid, kind, enabled, mix: 0.5, params: {} });

describe('ActiveEffectsService (UX2)', () => {
  let s: ActiveEffectsService;
  let rate: ReturnType<typeof signal<number>>;
  let eq: { enabled: ReturnType<typeof signal<boolean>>; gains: ReturnType<typeof signal<readonly number[]>>; preset: ReturnType<typeof signal<string>> };
  let slots: ReturnType<typeof signal<readonly RackSlot[]>>;

  beforeEach(() => {
    rate = signal(1);
    eq = { enabled: signal(true), gains: signal<readonly number[]>(FLAT), preset: signal('flat') };
    slots = signal<readonly RackSlot[]>([]);
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerService, useValue: { playbackRate: rate } },
        { provide: EqualizerService, useValue: eq },
        { provide: EffectsRackService, useValue: { slots } },
      ],
    });
    s = TestBed.inject(ActiveEffectsService);
  });

  afterEach(() => TestBed.resetTestingModule());

  it('rien d’actif : count 0, aucune étiquette', () => {
    expect(s.count()).toBe(0);
    expect(s.tags()).toEqual([]);
  });

  // Mêmes cas que l’ancien test « activeFxCount » de la barre de lecture.
  it('count : mêmes résultats que l’ancien calcul de la barre de lecture', () => {
    const cases: { enabled: boolean; gains: number[]; slots: RackSlot[]; expected: number }[] = [
      { enabled: true, gains: FLAT, slots: [], expected: 0 },
      { enabled: true, gains: BASS, slots: [], expected: 1 },
      { enabled: false, gains: BASS, slots: [], expected: 0 },
      { enabled: true, gains: FLAT, slots: [slot('a', 'delay', true), slot('b', 'delay', false), slot('c', 'delay', true)], expected: 2 },
      { enabled: true, gains: BASS, slots: [slot('a', 'delay', true), slot('b', 'delay', true)], expected: 3 },
      { enabled: false, gains: BASS, slots: [slot('a', 'delay', false)], expected: 0 },
    ];
    for (const c of cases) {
      eq.enabled.set(c.enabled);
      eq.gains.set(c.gains);
      slots.set(c.slots);
      expect(s.count(), JSON.stringify(c)).toBe(c.expected);
    }
  });

  it('count n’inclut pas la vitesse (comme avant)', () => {
    rate.set(0.85);
    expect(s.count()).toBe(0);
    expect(s.tags()).toEqual(['Vitesse ×0,85']);
  });

  it('tags : EQ <preset> puis noms des slots actifs, dans l’ordre', () => {
    eq.gains.set(BASS);
    eq.preset.set('bass');
    slots.set([slot('1', 'reverb', true), slot('2', 'delay', false), slot('3', 'chorus', true)]);
    expect(s.tags()).toEqual(['EQ Basses +', 'Réverbération', 'Chorus']);
  });

  it('tags : preset personnalisé → « EQ Personnalisé »', () => {
    eq.gains.set([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    eq.preset.set('custom');
    expect(s.tags()).toEqual(['EQ Personnalisé']);
  });

  it('tags : égaliseur désactivé ou plat → pas d’étiquette EQ', () => {
    eq.gains.set(BASS);
    eq.preset.set('bass');
    eq.enabled.set(false);
    expect(s.tags()).toEqual([]);
    eq.enabled.set(true);
    eq.gains.set(FLAT);
    expect(s.tags()).toEqual([]);
  });

  it('tags : vitesse ≠ 1 en tête, puis EQ puis slots', () => {
    rate.set(1.25);
    eq.gains.set(BASS);
    eq.preset.set('bass');
    slots.set([slot('1', 'compressor', true)]);
    expect(s.tags()).toEqual(['Vitesse ×1,25', 'EQ Basses +', 'Compresseur']);
    rate.set(1);
    expect(s.tags()).toEqual(['EQ Basses +', 'Compresseur']);
  });

  it('count et tags sont cohérents (slots + EQ = tags hors vitesse)', () => {
    rate.set(0.5);
    eq.gains.set(BASS);
    slots.set([slot('1', 'reverb', true), slot('2', 'chorus', true)]);
    expect(s.tags().filter((t) => !t.startsWith('Vitesse')).length).toBe(s.count());
  });

  it('UX4 : badge « off » et libellé quand la chaîne est contournée', () => {
    const engine = TestBed.inject(AudioEngineService);
    expect(s.badge()).toBe(String(s.count()));
    engine.setBypassed(true);
    expect(s.bypassed()).toBe(true);
    expect(s.badge()).toBe('off');
    expect(s.ariaLabel()).toBe('Effets (contournés)');
    engine.setBypassed(false);
    expect(s.ariaLabel()).toMatch(/^Effets \(\d+ actifs?\)$/);
  });
});
