import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { formatDuration, rememberDuration } from './track-durations';
import { DURATIONS_KEY, TrackDurationService } from './track-duration.service';
import { PlayerService } from '../services/player.service';
import { Track } from '../models/track.model';
import { downsamplePeaks } from './waveform-bars';

describe('durées', () => {
  it('formatDuration', () => {
    expect(formatDuration(undefined)).toBe('—');
    expect(formatDuration(0)).toBe('—');
    expect(formatDuration(65.4)).toBe('1:05');
    expect(formatDuration(3725)).toBe('1:02:05');
  });
  it('rememberDuration borne le cache et ignore les valeurs invalides', () => {
    let c = rememberDuration({}, 'a', 10, 2);
    c = rememberDuration(c, 'b', 20, 2);
    c = rememberDuration(c, 'c', 30, 2);
    expect(Object.keys(c)).toEqual(['b', 'c']);
    expect(rememberDuration(c, 'd', NaN, 2)).toEqual(c);
  });
});

describe('TrackDurationService', () => {
  const currentTrack = signal<Track | null>(null);
  const duration = signal(0);
  beforeEach(() => {
    localStorage.removeItem(DURATIONS_KEY);
    TestBed.configureTestingModule({ providers: [{ provide: PlayerService, useValue: { currentTrack, duration } }] });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('apprend la durée du morceau lu et la met en cache dans localStorage', () => {
    const service = TestBed.inject(TrackDurationService);
    currentTrack.set({ id: 'a' } as Track);
    duration.set(0);
    TestBed.tick();
    expect(service.get('a')).toBeUndefined();
    duration.set(182.34);
    TestBed.tick();
    expect(service.get('a')).toBe(182.3);
    expect(JSON.parse(localStorage.getItem(DURATIONS_KEY)!)).toEqual({ a: 182.3 });
  });

  it('relit le cache au démarrage (valeurs invalides ignorées)', () => {
    localStorage.setItem(DURATIONS_KEY, JSON.stringify({ x: 42, y: 'oups', z: -1 }));
    currentTrack.set(null);
    const service = TestBed.inject(TrackDurationService);
    expect(service.durations()).toEqual({ x: 42 });
  });
});

describe('downsamplePeaks', () => {
  it('réduit aux maxima par tranche, avec un minimum', () => {
    expect(downsamplePeaks(new Float32Array([0, 0.5, 1, 0.2]), 2, 0.1)).toEqual([0.5, 1]);
    expect(downsamplePeaks(null, 10)).toEqual([]);
    expect(downsamplePeaks([0, 0], 2, 0.1)).toEqual([0.1, 0.1]);
  });
});
