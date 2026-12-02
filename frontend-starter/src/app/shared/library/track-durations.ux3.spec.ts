import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DURATIONS_MAX, formatDuration, rememberDuration } from './track-durations';
import { DURATIONS_KEY, TrackDurationService } from './track-duration.service';
import { downsamplePeaks } from './waveform-bars';
import { PlayerService } from '../services/player.service';
import { Track } from '../models/track.model';

/* UX3 — tests adverses des durées connues (cache) et de la réduction de la forme d'onde. */

const t = (id: string): Track => ({ id, title: id, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '' });

describe('rememberDuration / formatDuration (UX3, adverse)', () => {
  it('ignore NaN, ±Infinity, 0 et négatif (renvoie une copie inchangée)', () => {
    const cache = { a: 10 };
    for (const bad of [NaN, Infinity, -Infinity, 0, -3]) {
      const out = rememberDuration(cache, 'b', bad);
      expect(out).toEqual({ a: 10 });
      expect(out).not.toBe(cache);
    }
  });

  it('borné à DURATIONS_MAX ; rafraîchir une entrée la protège de l\'éviction (LRU)', () => {
    let cache: Record<string, number> = {};
    for (let i = 0; i < DURATIONS_MAX; i++) cache = rememberDuration(cache, `k${i}`, i + 1);
    cache = rememberDuration(cache, 'k0', 99); // rafraîchie
    cache = rememberDuration(cache, 'new', 5);
    expect(Object.keys(cache)).toHaveLength(DURATIONS_MAX);
    expect(cache['k0']).toBe(99);
    expect(cache['k1']).toBeUndefined();
    expect(cache['new']).toBe(5);
  });

  it('borne personnalisée et arrondi au dixième', () => {
    const out = rememberDuration(rememberDuration({}, 'a', 1.26, 1), 'b', 2.04, 1);
    expect(out).toEqual({ b: 2 });
    expect(rememberDuration({}, 'a', 1.26)).toEqual({ a: 1.3 });
  });

  it('formatDuration : arrondis aux limites, heures, valeurs invalides', () => {
    expect(formatDuration(59.6)).toBe('1:00');
    expect(formatDuration(0.4)).toBe('0:00');
    expect(formatDuration(3599.6)).toBe('1:00:00');
    expect(formatDuration(3725)).toBe('1:02:05');
    for (const bad of [undefined, 0, -1, NaN, Infinity]) expect(formatDuration(bad)).toBe('—');
  });
});

describe('TrackDurationService (UX3, adverse)', () => {
  const currentTrack = signal<Track | null>(null);
  const duration = signal(0);

  const create = () => {
    TestBed.configureTestingModule({ providers: [{ provide: PlayerService, useValue: { currentTrack, duration } }] });
    const s = TestBed.inject(TrackDurationService);
    TestBed.tick();
    return s;
  };

  beforeEach(() => {
    localStorage.removeItem(DURATIONS_KEY);
    currentTrack.set(null);
    duration.set(0);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(DURATIONS_KEY);
    vi.restoreAllMocks();
  });

  for (const raw of ['{', 'null', '[1,2]', '"texte"', '42', 'true']) {
    it(`localStorage corrompu (${raw}) → cache vide, sans exception`, () => {
      localStorage.setItem(DURATIONS_KEY, raw);
      const s = create();
      expect(s.durations()).toEqual({});
    });
  }

  it('localStorage : ne garde que les nombres finis > 0', () => {
    localStorage.setItem(DURATIONS_KEY, JSON.stringify({ a: '12', b: -1, c: 0, d: null, e: 5.5, f: {}, g: 1e400 }));
    const s = create();
    expect(s.durations()).toEqual({ e: 5.5 });
  });

  it('cache stocké de plus de 500 entrées : ramené à la borne dès la première nouvelle durée', () => {
    const big: Record<string, number> = {};
    for (let i = 0; i < 600; i++) big[`k${i}`] = i + 1;
    localStorage.setItem(DURATIONS_KEY, JSON.stringify(big));
    const s = create();
    s.set('nouveau', 10);
    expect(Object.keys(s.durations())).toHaveLength(DURATIONS_MAX);
    expect(Object.keys(JSON.parse(localStorage.getItem(DURATIONS_KEY)!))).toHaveLength(DURATIONS_MAX);
  });

  it('apprend la durée du morceau en cours, ignore 0/NaN/Infinity', () => {
    const s = create();
    currentTrack.set(t('a'));
    TestBed.tick();
    expect(s.get('a')).toBeUndefined();
    for (const bad of [NaN, Infinity, -2]) {
      duration.set(bad);
      TestBed.tick();
      expect(s.get('a')).toBeUndefined();
    }
    duration.set(185.04);
    TestBed.tick();
    expect(s.get('a')).toBe(185);
    expect(JSON.parse(localStorage.getItem(DURATIONS_KEY)!)).toEqual({ a: 185 });
  });

  it('sans morceau courant : aucune durée enregistrée', () => {
    const s = create();
    duration.set(100);
    TestBed.tick();
    expect(s.durations()).toEqual({});
  });

  it('localStorage plein (setItem lève) : durée gardée en mémoire, pas d\'exception', () => {
    const s = create();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(() => s.set('a', 12)).not.toThrow();
    expect(s.get('a')).toBe(12);
  });

  it("n'écrit pas dans localStorage si la durée (arrondie) est inchangée", () => {
    const s = create();
    s.set('a', 12);
    const spy = vi.spyOn(Storage.prototype, 'setItem');
    s.set('a', 12.01);
    expect(spy).not.toHaveBeenCalled();
  });
});

describe('downsamplePeaks (UX3, adverse)', () => {
  it('entrées vides ou invalides → []', () => {
    expect(downsamplePeaks(null, 120)).toEqual([]);
    expect(downsamplePeaks(new Float32Array(0), 120)).toEqual([]);
    expect(downsamplePeaks([0.5], 0)).toEqual([]);
    expect(downsamplePeaks([0.5], -3)).toEqual([]);
  });

  it('produit exactement `count` barres, même avec moins de pics que de barres', () => {
    expect(downsamplePeaks([0.2, 0.9, 0.4], 120)).toHaveLength(120);
    expect(downsamplePeaks(new Float32Array(1000).fill(0.5), 120)).toHaveLength(120);
    expect(downsamplePeaks(new Float32Array(1001).fill(0.5), 120)).toHaveLength(120);
  });

  it('borne chaque barre à [min, 1] (silence visible, valeurs négatives et >1 corrigées)', () => {
    const out = downsamplePeaks([0, -2, 3, 0.5], 4);
    expect(out).toEqual([0.06, 1, 1, 0.5]);
  });

  it('prend le maximum de chaque tranche (un pic court reste visible)', () => {
    const peaks = new Float32Array(1000).fill(0.1);
    peaks[503] = 0.95;
    const out = downsamplePeaks(peaks, 10);
    expect(out[5]).toBeCloseTo(0.95, 5);
    expect(out.filter((v) => v > 0.5)).toHaveLength(1);
  });

  it('non-régression (mineur) : une valeur NaN dans les pics produit une barre NaN (attributs SVG invalides)', () => {
    const out = downsamplePeaks([0.5, NaN, 0.5, 0.5], 4);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });
});
