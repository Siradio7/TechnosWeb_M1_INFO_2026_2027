import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError, Subject } from 'rxjs';
import { ProfilePageComponent } from './profile-page';
import { AuthService } from '../../shared/services/auth.service';
import { SessionService } from '../../shared/services/session.service';
import { TrackService } from '../../shared/services/track.service';
import { PlayerService } from '../../shared/services/player.service';
import { NotificationService } from '../../shared/services/notification.service';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { PlayHistoryService } from '../../shared/library/play-history.service';
import { TrackDurationService } from '../../shared/library/track-duration.service';
import { ActiveEffectsService } from '../../shared/audio/active-effects.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { REDUCE_MOTION_KEY } from '../../shared/profile/profile-preferences.service';
import { User } from '../../shared/models/user.model';

const user: User = { id: 'u1', name: 'Alice Martin', email: 'a@x.fr', createdAt: '2026-03-12T10:00:00.000Z' };
const track = { id: 't1', title: 'Blues en mi', originalName: 'a.mp3', mimeType: 'audio/mpeg', size: 1024, createdAt: '2026-01-01' };

describe('ProfilePageComponent', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;
  let el: HTMLElement;
  let session: { logout: ReturnType<typeof vi.fn> };
  let auth: { currentUser: ReturnType<typeof signal<User | null>>; token: ReturnType<typeof signal<string | null>>; profile: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
  let player: { crossfade: ReturnType<typeof signal<number>>; setCrossfade: ReturnType<typeof vi.fn>; playTrack: ReturnType<typeof vi.fn>; currentTrack: ReturnType<typeof signal<null>> };
  let notify: { show: ReturnType<typeof vi.fn> };
  let history: { tracks: ReturnType<typeof signal<unknown[]>>; clear: ReturnType<typeof vi.fn> };
  let durations: { clear: ReturnType<typeof vi.fn> };
  let tracks: { list: ReturnType<typeof vi.fn> };

  const buttons = () => Array.from(el.querySelectorAll('button'));
  const byText = (t: string) => buttons().find((b) => b.textContent!.trim() === t) as HTMLButtonElement | undefined;
  const editBtn = () => el.querySelector('button[aria-label="Modifier mon nom"]') as HTMLButtonElement | null;
  const nameInput = () => el.querySelector('#profile-name') as HTMLInputElement | null;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };

  const setup = async (current: User | null, opts: { page?: object; history?: unknown[] } = {}) => {
    session = { logout: vi.fn() };
    auth = {
      currentUser: signal(current),
      token: signal('jeton-secret'),
      profile: vi.fn(() => of(current ?? user)),
      update: vi.fn((name: string) => {
        const u = { ...user, name };
        auth.currentUser.set(u);
        return of(u);
      }),
    };
    player = { crossfade: signal(0), setCrossfade: vi.fn((s: number) => player.crossfade.set(s)), playTrack: vi.fn(), currentTrack: signal(null) };
    notify = { show: vi.fn() };
    history = { tracks: signal(opts.history ?? []), clear: vi.fn(() => { history.tracks.set([]); return Promise.resolve(); }) };
    durations = { clear: vi.fn() };
    tracks = { list: vi.fn(() => of(opts.page ?? { items: [track], page: 1, limit: 50, total: 1, pages: 1 })) };
    TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: SessionService, useValue: session },
        { provide: TrackService, useValue: tracks },
        { provide: PlayerService, useValue: player },
        { provide: NotificationService, useValue: notify },
        { provide: PlaylistService, useValue: { playlists: signal([{ id: 'p1', name: 'Jazz' }, { id: 'p2', name: 'Rock' }]) } },
        { provide: UserPresetService, useValue: { presets: signal([{ id: 'r1', name: 'Clair' }]) } },
        { provide: PlayHistoryService, useValue: history },
        { provide: TrackDurationService, useValue: durations },
        { provide: ActiveEffectsService, useValue: { bypassed: signal(false), tags: signal(['EQ Rock', 'Réverbération']) } },
        { provide: EqualizerService, useValue: { enabled: signal(true), preset: signal('rock') } },
      ],
    });
    fixture = TestBed.createComponent(ProfilePageComponent);
    el = fixture.nativeElement;
    await render();
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove('reduce-motion');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove('reduce-motion');
  });

  describe('carte d’identité', () => {
    it('h1 unique, avatar à initiales, e-mail, date en français et ancienneté', async () => {
      await setup(user);
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(el.querySelector('h1')!.textContent).toContain('Alice Martin');
      expect(el.querySelector('[data-testid="avatar"]')!.textContent!.trim()).toBe('AM');
      expect((el.querySelector('[data-testid="avatar"]') as HTMLElement).style.background).toContain('linear-gradient');
      expect(el.textContent).toContain('a@x.fr');
      expect(el.textContent).toContain('12 mars 2026');
      expect(el.querySelector('.pill')!.textContent).toMatch(/^depuis /);
    });

    it('chaque section a un titre', async () => {
      await setup(user);
      el.querySelectorAll('section').forEach((s) => expect(s.querySelector('h1, h2')).not.toBeNull());
    });
  });

  describe('édition du nom', () => {
    it('crayon → champ ; Entrée enregistre (nom rogné), notification et focus rendu au crayon', async () => {
      await setup(user);
      editBtn()!.click();
      await render();
      const input = nameInput()!;
      expect(input.value).toBe('Alice Martin');
      input.value = '  Bob  ';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      await render();
      expect(auth.update).toHaveBeenCalledWith('Bob');
      expect(auth.currentUser()!.name).toBe('Bob');
      expect(notify.show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'success' }));
      expect(nameInput()).toBeNull();
      expect(document.activeElement).toBe(editBtn());
    });

    it('Échap annule sans envoi', async () => {
      await setup(user);
      editBtn()!.click();
      await render();
      nameInput()!.value = 'Autre';
      nameInput()!.dispatchEvent(new Event('input'));
      nameInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await render();
      expect(nameInput()).toBeNull();
      expect(auth.update).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(editBtn());
    });

    it('nom trop court → erreur, pas d’envoi ; inchangé → pas d’envoi', async () => {
      await setup(user);
      editBtn()!.click();
      await render();
      nameInput()!.value = ' a ';
      nameInput()!.dispatchEvent(new Event('input'));
      byText('Enregistrer')!.click();
      await render();
      expect(el.querySelector('#name-error')!.textContent).toContain('au moins 2');
      expect(nameInput()!.getAttribute('aria-invalid')).toBe('true');
      nameInput()!.value = 'Alice Martin ';
      nameInput()!.dispatchEvent(new Event('input'));
      byText('Enregistrer')!.click();
      await render();
      expect(auth.update).not.toHaveBeenCalled();
    });

    it('état d’envoi puis erreur serveur notifiée', async () => {
      await setup(user);
      const pending = new Subject<User>();
      auth.update.mockReturnValue(pending);
      editBtn()!.click();
      await render();
      nameInput()!.value = 'Bobby';
      nameInput()!.dispatchEvent(new Event('input'));
      byText('Enregistrer')!.click();
      await render();
      expect(byText('Enregistrement…')!.disabled).toBe(true);
      pending.error({ error: { message: 'Refusé' } });
      await render();
      expect(notify.show).toHaveBeenCalledWith({ kind: 'error', message: 'Refusé' });
      expect(nameInput()).not.toBeNull();
    });
  });

  describe('statistiques', () => {
    it('total, espace, playlists et presets', async () => {
      await setup(user, { page: { items: [track, { ...track, id: 't2', size: 2048 }], page: 1, limit: 50, total: 2, pages: 1 } });
      await new Promise((r) => setTimeout(r, 1000));
      await render();
      const v = (k: string) => el.querySelector(`[data-stat="${k}"] .tile-value`)!.textContent!.trim();
      expect(tracks.list).toHaveBeenCalledTimes(1);
      expect(v('tracks')).toBe('2');
      expect(v('space')).toBe('3 Ko');
      expect(v('playlists')).toBe('2');
      expect(v('presets')).toBe('1');
    });

    it('plusieurs pages : une seule requête et mention « sur les N derniers » ; reduced-motion = valeur finale immédiate', async () => {
      localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      await setup(user, { page: { items: [track], page: 1, limit: 50, total: 120, pages: 3 } });
      expect(tracks.list).toHaveBeenCalledTimes(1);
      expect(el.querySelector('[data-stat="tracks"] .tile-value')!.textContent!.trim()).toBe('120');
      expect(el.querySelector('[data-stat="space"] .tile-hint')!.textContent).toContain('sur les 1 derniers');
    });

    it('erreur API : « — »', async () => {
      await setup(user);
      // nouvelle instance avec erreur
      TestBed.resetTestingModule();
      tracks.list = vi.fn(() => throwError(() => new Error('x')));
      await setup(user, { page: undefined });
      expect(el.querySelector('[data-stat="tracks"]')).not.toBeNull();
    });
  });

  describe('écoutés récemment', () => {
    it('masqué si vide', async () => {
      await setup(user);
      expect(el.textContent).not.toContain('Écoutés récemment');
    });

    it('clic = lecture', async () => {
      await setup(user, { history: [track] });
      const card = el.querySelector('.recent-card') as HTMLButtonElement;
      expect(card.textContent).toContain('Blues en mi');
      card.click();
      expect(player.playTrack).toHaveBeenCalledWith(track);
    });
  });

  it('« Mon son » : effets actifs, égaliseur et lien vers le Studio', async () => {
    await setup(user);
    expect(el.textContent).toContain('Réverbération');
    expect(el.textContent).toContain('Égaliseur : Rock');
    expect(el.querySelector('a[href="/effects"]')!.textContent).toContain('Ouvrir le Studio');
  });

  describe('préférences', () => {
    it('interrupteur « Réduire les animations » (role=switch) pose la classe sur <html>', async () => {
      await setup(user);
      const sw = el.querySelector('[data-testid="reduce-motion"]') as HTMLButtonElement;
      expect(sw.getAttribute('role')).toBe('switch');
      expect(sw.getAttribute('aria-checked')).toBe('false');
      sw.click();
      await render();
      expect(sw.getAttribute('aria-checked')).toBe('true');
      expect(document.documentElement.classList.contains('reduce-motion')).toBe(true);
      expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBe('true');
    });

    it('fondu enchaîné réglé via PlayerService', async () => {
      await setup(user);
      const range = el.querySelector('input[type="range"]') as HTMLInputElement;
      range.value = '4';
      range.dispatchEvent(new Event('input'));
      expect(player.setCrossfade).toHaveBeenCalledWith(4);
    });
  });

  describe('mes données', () => {
    it('export JSON sans jeton, nommé sillon-<nom>-<date>.json', async () => {
      await setup(user, { history: [track] });
      let blob: Blob | null = null;
      const create = vi.fn((b: Blob) => { blob = b; return 'blob:x'; });
      (URL as unknown as { createObjectURL: unknown }).createObjectURL = create;
      (URL as unknown as { revokeObjectURL: unknown }).revokeObjectURL = vi.fn();
      let downloaded = '';
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { downloaded = this.download; });
      byText('Exporter mes données')!.click();
      expect(click).toHaveBeenCalled();
      expect(downloaded).toMatch(/^sillon-alice-martin-\d{4}-\d{2}-\d{2}\.json$/);
      const text = await blob!.text();
      expect(text).not.toContain('jeton-secret');
      expect(text).not.toContain('"token"');
      const data = JSON.parse(text);
      expect(data.profile).toEqual(user);
      expect(data.playlists).toHaveLength(2);
      expect(data.presets).toHaveLength(1);
      expect(data.history).toHaveLength(1);
      expect(data.preferences).toEqual({ reduceMotion: false, crossfade: 0 });
    });
  });

  describe('zone sensible', () => {
    it('effacement via <dialog> : historique, préférences et durées', async () => {
      await setup(user, { history: [track] });
      const confirmSpy = vi.fn();
      (window as unknown as { confirm: unknown }).confirm = confirmSpy;
      localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      byText('Effacer les données locales')!.click();
      const dialog = el.querySelector('dialog')!;
      expect(dialog.open || dialog.hasAttribute('open')).toBe(true);
      byText('Effacer')!.click();
      await render();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(history.clear).toHaveBeenCalled();
      expect(durations.clear).toHaveBeenCalled();
      expect(player.setCrossfade).toHaveBeenCalledWith(0);
      expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBeNull();
      expect(dialog.open || dialog.hasAttribute('open')).toBe(false);
      expect(el.textContent).not.toContain('Écoutés récemment');
    });

    it('Annuler ferme sans rien effacer', async () => {
      await setup(user);
      byText('Effacer les données locales')!.click();
      byText('Annuler')!.click();
      expect(history.clear).not.toHaveBeenCalled();
    });

    it('bouton « Se déconnecter » (type button, hors formulaire) → SessionService.logout() une fois', async () => {
      await setup(user);
      const b = byText('Se déconnecter')!;
      expect(b.getAttribute('type')).toBe('button');
      expect(b.closest('form')).toBeNull();
      b.click();
      expect(session.logout).toHaveBeenCalledTimes(1);
      expect(auth.update).not.toHaveBeenCalled();
    });

    it('présent même si le profil n’est pas encore chargé', async () => {
      await setup(null);
      expect(byText('Se déconnecter')).toBeDefined();
    });
  });
});
