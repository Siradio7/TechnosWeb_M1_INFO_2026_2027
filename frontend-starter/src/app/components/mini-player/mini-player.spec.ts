import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, computed, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { MiniPlayerComponent } from './mini-player';
import { PlayerService } from '../../shared/services/player.service';
import { ActiveEffectsService } from '../../shared/audio/active-effects.service';
import { Track } from '../../shared/models/track.model';

@Component({ template: '<p>page</p>' })
class DummyPageComponent {}

const tr = (id: string, title: string): Track => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
  createdAt: '2026-01-01T00:00:00.000Z',
});

describe('MiniPlayerComponent (UX2)', () => {
  let fixture: ComponentFixture<MiniPlayerComponent>;
  let el: HTMLElement;
  let router: Router;
  let track: ReturnType<typeof signal<Track | null>>;
  let player: {
    currentTrack: typeof track;
    isPlaying: ReturnType<typeof signal<boolean>>;
    currentTime: ReturnType<typeof signal<number>>;
    duration: ReturnType<typeof signal<number>>;
    togglePlay: ReturnType<typeof vi.fn>;
  };
  let tags: ReturnType<typeof signal<string[]>>;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const section = () => el.querySelector('section') as HTMLElement | null;
  const link = () => el.querySelector('a') as HTMLAnchorElement;
  const playBtn = () => el.querySelector('button') as HTMLButtonElement;
  const fill = () => el.querySelector('.progress .fill') as HTMLElement;

  beforeEach(async () => {
    track = signal<Track | null>(tr('a', 'Blues en La'));
    player = {
      currentTrack: track,
      isPlaying: signal(false),
      currentTime: signal(0),
      duration: signal(0),
      togglePlay: vi.fn(),
    };
    tags = signal<string[]>([]);
    TestBed.configureTestingModule({
      imports: [MiniPlayerComponent],
      providers: [
        provideRouter(['tracks', 'now-playing', 'now-playing/x'].map((path) => ({ path, component: DummyPageComponent }))),
        { provide: PlayerService, useValue: player },
        { provide: ActiveEffectsService, useValue: { tags, count: computed(() => tags().length), bypassed: computed(() => false) } },
      ],
    });
    router = TestBed.inject(Router);
    await router.navigateByUrl('/tracks');
    fixture = TestBed.createComponent(MiniPlayerComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('rendu avec une piste : section libellée, pochette, titre', () => {
    expect(section()).not.toBeNull();
    expect(section()!.getAttribute('aria-label')?.trim()).toBeTruthy();
    expect(el.querySelector('app-cover')).not.toBeNull();
    expect(el.querySelector('.title')!.textContent!.trim()).toBe('Blues en La');
  });

  it('rien sans piste', async () => {
    track.set(null);
    await render();
    expect(section()).toBeNull();
  });

  it('ligne secondaire : nom de fichier sans effet actif', () => {
    expect(el.querySelector('.sub')!.textContent!.trim()).toBe('a.mp3');
  });

  it('ligne secondaire : étiquettes d’effets quand il y en a', async () => {
    tags.set(['EQ Basses +', 'Réverbération']);
    await render();
    const sub = el.querySelector('.sub')!.textContent!.trim();
    expect(sub).toContain('EQ Basses +');
    expect(sub).toContain('Réverbération');
    expect(sub).not.toContain('a.mp3');
  });

  it('bouton « Lecture » / « Pause » → togglePlay', async () => {
    expect(playBtn().getAttribute('aria-label')).toBe('Lecture');
    expect(playBtn().getAttribute('type')).toBe('button');
    playBtn().click();
    expect(player.togglePlay).toHaveBeenCalledTimes(1);
    player.isPlaying.set(true);
    await render();
    expect(playBtn().getAttribute('aria-label')).toBe('Pause');
    expect(playBtn().querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('lien vers /now-playing avec aria-label « Afficher la lecture en cours : <titre> »', () => {
    expect(link().getAttribute('href')).toBe('/now-playing');
    expect(link().getAttribute('aria-label')).toBe('Afficher la lecture en cours : Blues en La');
  });

  it('cliquer le lien navigue vers /now-playing et masque le mini-lecteur', async () => {
    link().click();
    await render();
    expect(router.url).toBe('/now-playing');
    expect(section()).toBeNull();
  });

  it('pas de bouton imbriqué dans le lien (HTML valide), ni de lien dans le bouton', () => {
    expect(link().querySelector('button, a, input')).toBeNull();
    expect(playBtn().closest('a')).toBeNull();
    expect(playBtn().querySelector('a')).toBeNull();
  });

  it('barre de progression aria-hidden à la bonne largeur', async () => {
    const bar = el.querySelector('.progress') as HTMLElement;
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(parseFloat(fill().style.width)).toBe(0);
    player.duration.set(200);
    player.currentTime.set(50);
    await render();
    expect(fill().style.width).toBe('25%');
    player.currentTime.set(500);
    await render();
    expect(fill().style.width).toBe('100%');
  });

  it('progression 0 si la durée est inconnue (0, NaN)', async () => {
    player.currentTime.set(30);
    player.duration.set(0);
    await render();
    expect(parseFloat(fill().style.width)).toBe(0);
    player.duration.set(NaN);
    await render();
    expect(parseFloat(fill().style.width)).toBe(0);
  });

  it('masqué sur /now-playing (et sous-routes), réaffiché ailleurs', async () => {
    await router.navigateByUrl('/now-playing');
    await render();
    expect(section()).toBeNull();
    await router.navigateByUrl('/tracks');
    await render();
    expect(section()).not.toBeNull();
  });

  it('créé directement sur /now-playing : masqué dès le départ', async () => {
    fixture.destroy();
    await router.navigateByUrl('/now-playing');
    fixture = TestBed.createComponent(MiniPlayerComponent);
    el = fixture.nativeElement;
    await render();
    expect(section()).toBeNull();
  });
});
