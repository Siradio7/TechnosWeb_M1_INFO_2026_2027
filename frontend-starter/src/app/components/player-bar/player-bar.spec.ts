import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PlayerBarComponent } from './player-bar';
import { PlayerService, RepeatMode } from '../../shared/services/player.service';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { Track } from '../../shared/models/track.model';

const track: Track = {
  id: 'a',
  title: 'Blues en La',
  originalName: 'a.mp3',
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
};

function createPlayerDouble() {
  return {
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
    previous: vi.fn(),
    next: vi.fn(),
    togglePlay: vi.fn(),
    seek: vi.fn(),
    toggleShuffle: vi.fn(),
    cycleRepeat: vi.fn(),
  };
}

describe('PlayerBarComponent', () => {
  let fixture: ComponentFixture<PlayerBarComponent>;
  let player: ReturnType<typeof createPlayerDouble>;
  let engine: AudioEngineService;
  let el: HTMLElement;

  const button = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(() => {
    player = createPlayerDouble();
    TestBed.configureTestingModule({
      imports: [PlayerBarComponent],
      providers: [{ provide: PlayerService, useValue: player }],
    });
    engine = TestBed.inject(AudioEngineService);
    fixture = TestBed.createComponent(PlayerBarComponent);
    el = fixture.nativeElement;
  });

  afterEach(() => TestBed.resetTestingModule());

  it("n'affiche rien sans piste courante", async () => {
    await render();
    expect(el.querySelector('section')).toBeNull();
    expect(el.querySelectorAll('button').length).toBe(0);
  });

  it('affiche le titre et les contrôles accessibles', async () => {
    player.currentTrack.set(track);
    await render();
    expect(el.querySelector('section[aria-label="Lecteur audio"]')).not.toBeNull();
    expect(el.querySelector('.title')?.textContent).toContain('Blues en La');
    expect(button('Piste précédente')).not.toBeNull();
    expect(button('Lecture')).not.toBeNull();
    expect(button('Piste suivante')).not.toBeNull();
    const range = el.querySelector('input[aria-label="Position de lecture"]') as HTMLInputElement;
    expect(range).not.toBeNull();
    expect(range.type).toBe('range');
  });

  it('le bouton lecture/pause reflète isPlaying et appelle togglePlay', async () => {
    player.currentTrack.set(track);
    await render();
    button('Lecture')!.click();
    expect(player.togglePlay).toHaveBeenCalledTimes(1);
    player.isPlaying.set(true);
    await render();
    expect(button('Lecture')).toBeNull();
    expect(button('Pause')).not.toBeNull();
  });

  it('précédent / suivant appellent le service ; suivant désactivé sans hasNext', async () => {
    player.currentTrack.set(track);
    await render();
    button('Piste précédente')!.click();
    button('Piste suivante')!.click();
    expect(player.previous).toHaveBeenCalledTimes(1);
    expect(player.next).toHaveBeenCalledTimes(1);
    player.hasNext.set(false);
    await render();
    expect(button('Piste suivante')!.disabled).toBe(true);
  });

  it('la position affiche le temps formaté et un change appelle seek', async () => {
    player.currentTrack.set(track);
    player.currentTime.set(65);
    player.duration.set(200);
    await render();
    const range = el.querySelector('input[aria-label="Position de lecture"]') as HTMLInputElement;
    expect(range.max).toBe('200');
    expect(range.getAttribute('aria-valuetext')).toBe('1:05 sur 3:20');
    expect(el.querySelector('.position')?.textContent).toContain('1:05');
    range.value = '42';
    range.dispatchEvent(new Event('change'));
    expect(player.seek).toHaveBeenCalledWith(42);
  });

  it('le volume est relié à engine.setVolume', async () => {
    const spy = vi.spyOn(engine, 'setVolume');
    player.currentTrack.set(track);
    await render();
    const volume = el.querySelector('.volume input[type="range"]') as HTMLInputElement;
    expect(Number(volume.value)).toBeCloseTo(engine.volume());
    volume.value = '0.3';
    volume.dispatchEvent(new Event('input'));
    expect(spy).toHaveBeenCalledWith(0.3);
    expect(engine.volume()).toBeCloseTo(0.3);
  });

  it('aléatoire et répétition : libellés, aria-pressed et appels', async () => {
    player.currentTrack.set(track);
    await render();
    const [shuffleBtn, repeatBtn] = Array.from(el.querySelectorAll('.modes button')) as HTMLButtonElement[];
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(repeatBtn.textContent).toContain('off');
    shuffleBtn.click();
    repeatBtn.click();
    expect(player.toggleShuffle).toHaveBeenCalled();
    expect(player.cycleRepeat).toHaveBeenCalled();
    player.shuffle.set(true);
    player.repeat.set('one');
    await render();
    expect(shuffleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(repeatBtn.getAttribute('aria-pressed')).toBe('true');
    expect(repeatBtn.textContent).toContain('one');
  });

  it('affiche le chargement (role=status) et l’erreur (role=alert)', async () => {
    player.currentTrack.set(track);
    player.loading.set(true);
    await render();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Chargement');
    expect(el.querySelector('[role="alert"]')).toBeNull();
    player.loading.set(false);
    player.error.set('Impossible de charger la piste.');
    await render();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Impossible de charger la piste.');
  });
  it('affiche une aide « Raccourcis » listant Espace, ← →, ↑ ↓, N, P', async () => {
    player.currentTrack.set(track);
    await render();
    const details = el.querySelector('details.shortcuts') as HTMLDetailsElement;
    expect(details).not.toBeNull();
    expect(details.querySelector('summary')?.textContent?.trim()).toBe('Raccourcis');
    const keys = Array.from(details.querySelectorAll('kbd')).map((k) => k.textContent?.trim());
    expect(keys).toEqual(['Espace', '←', '→', '↑', '↓', 'N', 'P']);
    expect(details.querySelectorAll('li').length).toBe(5);
    expect(details.open).toBe(false);
  });
});
