import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError } from 'rxjs';
import { MatSnackBar } from '@angular/material/snack-bar';
import { TracksPageComponent } from './tracks-page';
import { TrackService } from '../../shared/services/track.service';
import { PlayerService } from '../../shared/services/player.service';
import { Track } from '../../shared/models/track.model';

const t = (id: string): Track => ({
  id,
  title: `Titre ${id}`,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 2048,
  createdAt: '2026-10-01T12:00:00.000Z',
});

describe('TracksPageComponent (F2)', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let el: HTMLElement;
  let trackService: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; upload: ReturnType<typeof vi.fn> };
  let player: {
    currentTrack: ReturnType<typeof signal<Track | null>>;
    playTrack: ReturnType<typeof vi.fn>;
    enqueue: ReturnType<typeof vi.fn>;
    removeFromQueue: ReturnType<typeof vi.fn>;
  };
  let snackBar: { open: ReturnType<typeof vi.fn> };
  const items = [t('a'), t('b')];
  let confirmMock: ReturnType<typeof vi.fn>;
  const originalConfirm = window.confirm;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const btn = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;

  beforeEach(async () => {
    trackService = {
      list: vi.fn(() => of({ items, page: 1, limit: 5, total: 2, pages: 1 })),
      delete: vi.fn(() => of(undefined)),
      upload: vi.fn(),
    };
    player = {
      currentTrack: signal<Track | null>(null),
      playTrack: vi.fn(),
      enqueue: vi.fn(),
      removeFromQueue: vi.fn(),
    };
    snackBar = { open: vi.fn() };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    confirmMock = vi.fn(() => true);
    window.confirm = confirmMock as unknown as typeof window.confirm;
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: trackService },
        { provide: PlayerService, useValue: player },
        { provide: MatSnackBar, useValue: snackBar },
      ],
    });
    fixture = TestBed.createComponent(TracksPageComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    window.confirm = originalConfirm;
  });

  it('« Lire » appelle player.playTrack avec la piste', () => {
    btn('Lire Titre b').click();
    expect(player.playTrack).toHaveBeenCalledWith(items[1]);
  });

  it('« Ajouter à la file » appelle player.enqueue avec la piste', () => {
    btn('Ajouter Titre a à la file').click();
    expect(player.enqueue).toHaveBeenCalledWith(items[0]);
    expect(player.playTrack).not.toHaveBeenCalled();
  });

  it('la piste en cours porte aria-current="true" et elle seule', async () => {
    let rows = el.querySelectorAll('.track-item');
    expect(Array.from(rows).some((r) => r.hasAttribute('aria-current'))).toBe(false);
    player.currentTrack.set(t('b'));
    await render();
    rows = el.querySelectorAll('.track-item');
    expect(rows[0].hasAttribute('aria-current')).toBe(false);
    expect(rows[1].getAttribute('aria-current')).toBe('true');
    expect(rows[1].classList.contains('active')).toBe(true);
  });

  it('removeFromQueue est appelé après une suppression réussie', () => {
    btn('Supprimer Titre a').click();
    expect(trackService.delete).toHaveBeenCalledWith('a');
    expect(player.removeFromQueue).toHaveBeenCalledWith('a');
  });

  it('removeFromQueue est appelé sur une erreur 404', () => {
    trackService.delete.mockReturnValue(throwError(() => ({ status: 404 })));
    btn('Supprimer Titre a').click();
    expect(player.removeFromQueue).toHaveBeenCalledWith('a');
  });

  it("removeFromQueue n'est pas appelé sur une autre erreur ni si l'utilisateur annule", () => {
    trackService.delete.mockReturnValue(throwError(() => ({ status: 500 })));
    btn('Supprimer Titre a').click();
    expect(player.removeFromQueue).not.toHaveBeenCalled();
    confirmMock.mockReturnValue(false);
    trackService.delete.mockClear();
    btn('Supprimer Titre b').click();
    expect(trackService.delete).not.toHaveBeenCalled();
    expect(player.removeFromQueue).not.toHaveBeenCalled();
  });
});
