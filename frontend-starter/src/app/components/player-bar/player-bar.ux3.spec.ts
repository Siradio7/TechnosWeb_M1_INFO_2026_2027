import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { PlayerBarComponent } from './player-bar';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { PlayerService, RepeatMode } from '../../shared/services/player.service';
import { WaveformService } from '../../shared/audio/waveform/waveform.service';
import { Track } from '../../shared/models/track.model';

/* UX3 — barre de lecture : progression en forme d'onde (repli, changement de morceau, accessibilité du curseur). */

const mk = (id: string): Track => ({ id, title: `T ${id}`, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '' });

@Component({ template: '' })
class DummyPageComponent {}

describe('PlayerBarComponent — forme d\'onde de progression (UX3, adverse)', () => {
  let fixture: ComponentFixture<PlayerBarComponent>;
  let el: HTMLElement;
  let peaks: ReturnType<typeof signal<Float32Array | null>>;
  let player: Record<string, unknown> & {
    currentTrack: ReturnType<typeof signal<Track | null>>;
    currentTime: ReturnType<typeof signal<number>>;
    duration: ReturnType<typeof signal<number>>;
    seek: ReturnType<typeof vi.fn>;
  };

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const range = () => el.querySelector('input[aria-label="Position de lecture"]') as HTMLInputElement;
  const svg = () => el.querySelector('svg.wave');
  const restHeights = () => Array.from(el.querySelectorAll('.wave-rest rect')).map((r) => r.getAttribute('height'));
  const clipWidth = () => Number(el.querySelector('clipPath rect')!.getAttribute('width'));

  beforeEach(() => {
    peaks = signal<Float32Array | null>(null);
    player = {
      currentTrack: signal<Track | null>(null),
      isPlaying: signal(false),
      loading: signal(false),
      error: signal<string | null>(null),
      currentTime: signal(0),
      duration: signal(0),
      shuffle: signal(false),
      repeat: signal<RepeatMode>('off'),
      hasNext: signal(true),
      hasPrevious: signal(false),
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn(),
      previous: vi.fn(),
      next: vi.fn(),
      togglePlay: vi.fn(),
      seek: vi.fn(),
      toggleShuffle: vi.fn(),
      cycleRepeat: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [PlayerBarComponent],
      providers: [
        provideRouter([{ path: 'now-playing', component: DummyPageComponent }]),
        { provide: PlayerService, useValue: player },
        { provide: WaveformService, useValue: { peaks, loading: signal(false), error: signal(null) } },
        { provide: EqualizerService, useValue: { enabled: signal(true), gains: signal<readonly number[]>(new Array(10).fill(0)), preset: signal('flat') } },
        { provide: EffectsRackService, useValue: { slots: signal<readonly RackSlot[]>([]) } },
      ],
    });
    fixture = TestBed.createComponent(PlayerBarComponent);
    el = fixture.nativeElement;
    player.currentTrack.set(mk('a'));
  });
  afterEach(() => TestBed.resetTestingModule());

  it('repli sans données de forme d\'onde : pas de SVG, curseur natif simple intact', async () => {
    await render();
    expect(svg()).toBeNull();
    expect(el.querySelector('.seek')!.classList.contains('has-wave')).toBe(false);
    expect(range()).not.toBeNull();
  });

  it('pics tous nuls (morceau silencieux) : barres minimales visibles, pas de NaN', async () => {
    peaks.set(new Float32Array(1000));
    await render();
    const hs = restHeights();
    expect(hs).toHaveLength(120);
    expect(hs.every((h) => h !== null && Number.isFinite(Number(h)) && Number(h) > 0)).toBe(true);
  });

  it('avec forme d\'onde : 120 barres (repos + lues), SVG masqué aux lecteurs d\'écran, curseur toujours présent et accessible', async () => {
    peaks.set(new Float32Array(1000).fill(0.5));
    player.duration.set(200);
    player.currentTime.set(50);
    await render();
    expect(svg()).not.toBeNull();
    expect(svg()!.getAttribute('aria-hidden')).toBe('true');
    expect(svg()!.getAttribute('focusable')).toBe('false');
    expect(el.querySelectorAll('.wave-rest rect')).toHaveLength(120);
    expect(el.querySelectorAll('.wave-played rect')).toHaveLength(120);
    const r = range();
    expect(r.type).toBe('range');
    expect(r.getAttribute('aria-hidden')).toBeNull();
    expect(r.tabIndex).not.toBe(-1);
    expect(r.disabled).toBe(false);
    expect(r.getAttribute('aria-valuetext')).toBe('0:50 sur 3:20');
    expect(svg()!.contains(r)).toBe(false);
  });

  it('le curseur pilote toujours la recherche (change → player.seek)', async () => {
    peaks.set(new Float32Array(1000).fill(0.5));
    player.duration.set(200);
    await render();
    const r = range();
    r.value = '42';
    r.dispatchEvent(new Event('change'));
    expect(player.seek).toHaveBeenCalledWith(42);
  });

  it('progression : clip proportionnel, borné à [0, largeur] (durée nulle, temps > durée)', async () => {
    peaks.set(new Float32Array(1000).fill(0.5));
    player.duration.set(0);
    player.currentTime.set(10);
    await render();
    expect(clipWidth()).toBe(0);
    player.duration.set(100);
    player.currentTime.set(25);
    await render();
    expect(clipWidth()).toBeCloseTo(30, 5);
    player.currentTime.set(500);
    await render();
    expect(clipWidth()).toBe(120);
    player.currentTime.set(-3);
    await render();
    expect(clipWidth()).toBe(0);
  });

  it('changement de morceau : les barres de l\'ancien morceau disparaissent (repli) puis sont remplacées', async () => {
    const first = new Float32Array(1000).fill(0.9);
    peaks.set(first);
    await render();
    const before = restHeights();
    // nouveau morceau : WaveformService remet les pics à null pendant l'analyse
    player.currentTrack.set(mk('b'));
    peaks.set(null);
    await render();
    expect(svg()).toBeNull();
    expect(el.querySelectorAll('.wave-rest rect')).toHaveLength(0);
    const second = new Float32Array(1000).fill(0.2);
    peaks.set(second);
    await render();
    const after = restHeights();
    expect(after).toHaveLength(120);
    expect(after).not.toEqual(before);
    expect(after.every((h) => Math.abs(Number(h) - 20) < 0.01)).toBe(true);
  });

  it('un seul clipPath (identifiant unique dans le document)', async () => {
    peaks.set(new Float32Array(10).fill(0.5));
    await render();
    expect(document.querySelectorAll('#player-wave-played')).toHaveLength(1);
  });
});
