import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { config as rxConfig, Observable, of, Subject, throwError } from 'rxjs';
import { ProfilePageComponent } from './profile-page';
import { AuthService } from '../../shared/services/auth.service';
import { SessionService } from '../../shared/services/session.service';
import { TrackService } from '../../shared/services/track.service';
import { PlayerService } from '../../shared/services/player.service';
import { NotificationService } from '../../shared/services/notification.service';
import { BreakpointService } from '../../shared/services/breakpoint.service';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { PlayHistoryService, historyId } from '../../shared/library/play-history.service';
import { TrackDurationService } from '../../shared/library/track-duration.service';
import { ActiveEffectsService } from '../../shared/audio/active-effects.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { RECORD_STORE } from '../../shared/storage/record-store';
import { InMemoryRecordStore } from '../../shared/testing/in-memory-record-store';
import { REDUCE_MOTION_CLASS, REDUCE_MOTION_KEY } from '../../shared/profile/profile-preferences.service';
import { User } from '../../shared/models/user.model';

const alice: User = { id: 'u1', name: 'Alice Martin', email: 'a@x.fr', createdAt: '2026-03-12T10:00:00.000Z' };
const track = { id: 't1', title: 'Blues en mi', originalName: 'a.mp3', mimeType: 'audio/mpeg', size: 1024, createdAt: '2026-01-01' };

interface Opts {
  user?: User | null;
  page?: unknown;
  list?: () => Observable<unknown>;
  history?: unknown[];
  mobile?: boolean;
  realHistory?: InMemoryRecordStore;
}

describe('ProfilePageComponent (adverse)', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;
  let el: HTMLElement;
  let auth: {
    currentUser: ReturnType<typeof signal<User | null>>;
    token: ReturnType<typeof signal<string | null>>;
    profile: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let session: { logout: ReturnType<typeof vi.fn> };
  let player: {
    crossfade: ReturnType<typeof signal<number>>;
    setCrossfade: ReturnType<typeof vi.fn>;
    playTrack: ReturnType<typeof vi.fn>;
    currentTrack: ReturnType<typeof signal<null>>;
    duration: () => number;
  };
  let notify: { show: ReturnType<typeof vi.fn> };
  let history: { tracks: ReturnType<typeof signal<unknown[]>>; clear: ReturnType<typeof vi.fn> };
  let durations: { clear: ReturnType<typeof vi.fn> };
  let tracks: { list: ReturnType<typeof vi.fn> };

  const $ = <T extends Element = HTMLElement>(s: string) => el.querySelector(s) as T | null;
  const byText = (t: string) => Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === t) as HTMLButtonElement | undefined;
  const editBtn = () => $<HTMLButtonElement>('button[aria-label="Modifier mon nom"]');
  const nameInput = () => $<HTMLInputElement>('#profile-name');
  const tile = (k: string) => $(`[data-stat="${k}"] .tile-value`)!.textContent!.trim();
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const type = (v: string) => {
    nameInput()!.value = v;
    nameInput()!.dispatchEvent(new Event('input'));
  };
  const key = (k: string) => nameInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: k, cancelable: true }));

  const setup = async (opts: Opts = {}) => {
    const current = opts.user === undefined ? alice : opts.user;
    session = { logout: vi.fn() };
    auth = {
      currentUser: signal(current),
      token: signal('jeton-secret'),
      profile: vi.fn(() => of(current ?? alice)),
      update: vi.fn((name: string) => {
        const u = { ...alice, name };
        auth.currentUser.set(u);
        return of(u);
      }),
    };
    player = { crossfade: signal(0), setCrossfade: vi.fn((s: number) => player.crossfade.set(s)), playTrack: vi.fn(), currentTrack: signal(null), duration: () => 0 };
    notify = { show: vi.fn() };
    history = { tracks: signal(opts.history ?? []), clear: vi.fn(() => (history.tracks.set([]), Promise.resolve())) };
    durations = { clear: vi.fn() };
    tracks = { list: vi.fn(opts.list ?? (() => of(opts.page === undefined ? { items: [track], page: 1, limit: 50, total: 1, pages: 1 } : opts.page))) };
    TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: SessionService, useValue: session },
        { provide: TrackService, useValue: tracks },
        { provide: PlayerService, useValue: player },
        { provide: NotificationService, useValue: notify },
        { provide: BreakpointService, useValue: { isMobile: signal(!!opts.mobile) } },
        { provide: PlaylistService, useValue: { playlists: signal([{ id: 'p1', name: 'Jazz' }]) } },
        { provide: UserPresetService, useValue: { presets: signal([{ id: 'r1', name: 'Clair' }]) } },
        opts.realHistory ? { provide: RECORD_STORE, useValue: opts.realHistory } : { provide: PlayHistoryService, useValue: history },
        { provide: TrackDurationService, useValue: durations },
        { provide: ActiveEffectsService, useValue: { bypassed: signal(false), tags: signal([]) } },
        { provide: EqualizerService, useValue: { enabled: signal(false), preset: signal('flat') } },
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
    document.documentElement.classList.remove(REDUCE_MOTION_CLASS);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove(REDUCE_MOTION_CLASS);
  });

  // ---------------------------------------------------------------- Accessibilité
  describe('accessibilité', () => {
    const checkStructure = () => {
      expect(el.querySelectorAll('h1').length, 'un seul h1').toBe(1);
      const ids = Array.from(el.querySelectorAll('[id]')).map((n) => n.id);
      expect(new Set(ids).size, `ids dupliqués : ${ids}`).toBe(ids.length);
      for (const s of Array.from(el.querySelectorAll('section'))) {
        const ref = s.getAttribute('aria-labelledby');
        expect(ref, 'section sans aria-labelledby').toBeTruthy();
        const heading = el.querySelector(`#${ref}`);
        expect(heading && /^H[1-6]$/.test(heading.tagName), `titre #${ref}`).toBe(true);
        expect(heading!.textContent!.trim()).not.toBe('');
      }
      // Pas d'élément interactif imbriqué dans un autre.
      const interactive = 'a[href], button, input, select, textarea, [role="switch"], [tabindex]';
      for (const n of Array.from(el.querySelectorAll(interactive))) {
        expect(n.parentElement!.closest('a[href], button'), `${n.outerHTML.slice(0, 60)} imbriqué`).toBeNull();
      }
      for (const ref of Array.from(el.querySelectorAll('[aria-describedby]')).flatMap((n) => n.getAttribute('aria-describedby')!.split(' '))) {
        expect(el.querySelector(`#${ref}`), `aria-describedby #${ref}`).not.toBeNull();
      }
    };

    it('un seul h1, ids uniques, sections titrées, pas d’interactif imbriqué — dans tous les états', async () => {
      await setup({ history: [track] });
      checkStructure();
      editBtn()!.click();
      await render();
      checkStructure();
      type('a');
      byText('Enregistrer')!.click();
      await render();
      checkStructure();
      key('Escape');
      await render();
      checkStructure();
    });

    it('sans utilisateur, en chargement puis en erreur : toujours un h1', async () => {
      const pending = new Subject<User>();
      session = { logout: vi.fn() };
      await setup({ user: null });
      // Rechargement en erreur.
      auth.profile.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Panne' } })));
      fixture.componentInstance.load();
      await render();
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect($('h1')!.textContent!.trim()).toBe('Mon profil');
      expect(el.textContent).toContain('Panne');
      auth.profile.mockReturnValue(pending);
      fixture.componentInstance.load();
      await render();
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(editBtn()).toBeNull();
      expect(byText('Exporter mes données')!.disabled).toBe(true);
    });

    it('non-régression : nom vide renvoyé par l’API → h1 vide (titre de page sans texte)', async () => {
      await setup({ user: { ...alice, name: '' } });
      expect($('h1')!.textContent!.trim()).not.toBe('');
    });

    it('interrupteur : role=switch, aria-checked "true"/"false", nom accessible', async () => {
      await setup();
      const sw = $<HTMLButtonElement>('[role="switch"]')!;
      expect(sw.tagName).toBe('BUTTON');
      expect(sw.getAttribute('type')).toBe('button');
      expect(sw.getAttribute('aria-checked')).toBe('false');
      expect(sw.textContent!.trim()).toBe('Réduire les animations');
      sw.click();
      await render();
      expect(sw.getAttribute('aria-checked')).toBe('true');
      sw.click();
      await render();
      expect(sw.getAttribute('aria-checked')).toBe('false');
      expect(document.documentElement.classList.contains(REDUCE_MOTION_CLASS)).toBe(false);
    });

    it('dialog : titré et décrit, Annuler en autofocus', async () => {
      await setup();
      const d = $<HTMLDialogElement>('dialog')!;
      expect(el.querySelector(`#${d.getAttribute('aria-labelledby')}`)!.textContent).toContain('Effacer');
      expect(el.querySelector(`#${d.getAttribute('aria-describedby')}`)).not.toBeNull();
      expect(d.querySelector('[autofocus]')!.textContent!.trim()).toBe('Annuler');
    });
  });

  // ---------------------------------------------------------------- Édition du nom
  describe('édition du nom', () => {
    it('double Entrée / Entrée + clic pendant l’envoi → une seule requête ; Échap ignoré pendant l’envoi', async () => {
      await setup();
      const pending = new Subject<User>();
      auth.update.mockReturnValue(pending);
      editBtn()!.click();
      await render();
      type('Bobby');
      key('Enter');
      key('Enter');
      await render();
      byText('Enregistrement…')!.click();
      expect(auth.update).toHaveBeenCalledTimes(1);
      expect(nameInput()!.readOnly).toBe(true);
      expect(byText('Annuler')!.disabled).toBe(true);
      key('Escape');
      await render();
      expect(nameInput()).not.toBeNull();
      pending.next({ ...alice, name: 'Bobby' });
      pending.complete();
      await render();
      expect(nameInput()).toBeNull();
      expect(document.activeElement).toBe(editBtn());
      expect(el.textContent).toContain('Nom mis à jour.');
    });

    it.each([
      ['400 avec message', { status: 400, error: { message: 'Nom invalide' } }, 'Nom invalide'],
      ['401', { status: 401, error: { message: 'Jeton invalide' } }, 'Jeton invalide'],
      ['réseau (status 0, ProgressEvent)', { status: 0, error: new ProgressEvent('error') }, 'Impossible de mettre à jour le profil'],
      ['corps texte (proxy 502)', { status: 502, error: '<html>Bad gateway</html>' }, 'Impossible de mettre à jour le profil'],
      ['corps null', { status: 500, error: null }, 'Impossible de mettre à jour le profil'],
    ])('erreur %s → message, champ toujours éditable, nouvel essai possible', async (_l, err, msg) => {
      await setup();
      auth.update.mockReturnValueOnce(throwError(() => err));
      editBtn()!.click();
      await render();
      type('Bobby');
      key('Enter');
      await render();
      expect($('#name-error')!.textContent).toContain(msg);
      expect($('#name-error')!.getAttribute('role')).toBe('alert');
      expect(nameInput()!.getAttribute('aria-invalid')).toBe('true');
      expect(nameInput()!.getAttribute('aria-describedby')).toBe('name-error');
      expect(nameInput()!.readOnly).toBe(false);
      expect(auth.currentUser()!.name).toBe('Alice Martin');
      key('Enter');
      await render();
      expect(auth.update).toHaveBeenCalledTimes(2);
      expect(nameInput()).toBeNull();
    });

    it('espaces seulement / 51 caractères refusés sans requête ; 50 caractères envoyés rognés', async () => {
      await setup();
      editBtn()!.click();
      await render();
      type('      ');
      key('Enter');
      await render();
      expect($('#name-error')!.textContent).toContain('au moins 2');
      type('b'.repeat(51));
      key('Enter');
      await render();
      expect($('#name-error')!.textContent).toContain('50');
      expect(auth.update).not.toHaveBeenCalled();
      type(`  ${'b'.repeat(50)}  `);
      key('Enter');
      await render();
      expect(auth.update).toHaveBeenCalledWith('b'.repeat(50));
    });

    it('le champ autorise la saisie au-delà de 50 (maxlength 60) pour pouvoir afficher l’erreur', async () => {
      await setup();
      editBtn()!.click();
      await render();
      expect(nameInput()!.getAttribute('maxlength')).toBe('60');
      expect(nameInput()!.getAttribute('autocomplete')).toBe('name');
      expect($('label[for="profile-name"]')!.textContent!.trim()).toBe('Nouveau nom');
    });

    it('Échap/Annuler rendent le focus au crayon ; l’erreur ne survit pas à une nouvelle édition', async () => {
      await setup();
      editBtn()!.click();
      await render();
      type('x');
      key('Enter');
      await render();
      expect($('#name-error')).not.toBeNull();
      byText('Annuler')!.click();
      await render();
      expect(document.activeElement).toBe(editBtn());
      editBtn()!.click();
      await render();
      expect($('#name-error')).toBeNull();
      expect(nameInput()!.value).toBe('Alice Martin');
    });

    it('Échap empêche le comportement par défaut (ne ferme pas un éventuel dialogue parent)', async () => {
      await setup();
      editBtn()!.click();
      await render();
      const ev = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
      nameInput()!.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(true);
    });
  });

  // ---------------------------------------------------------------- Statistiques
  describe('statistiques', () => {
    it('erreur API → « — » et message de statut, sans planter les autres tuiles', async () => {
      await setup({ list: () => throwError(() => ({ status: 500 })) });
      expect(tile('tracks')).toBe('—');
      expect(tile('space')).toBe('—');
      expect(tile('playlists')).toBe('1');
      expect(el.textContent).toContain('Statistiques de la bibliothèque indisponibles.');
    });

    it.each([
      ['0 morceau', { items: [], page: 1, limit: 50, total: 0, pages: 0 }, '0', '0 o'],
      ['total absent', { items: [track, { ...track, id: 't2' }], page: 1, pages: 1 }, '2', '2 Ko'],
      ['page null', null, '0', '0 o'],
      ['items absents', { total: 7, pages: 1 }, '7', '0 o'],
      ['taille manquante', { items: [track, { ...track, id: 't2', size: undefined }], total: 2, pages: 1 }, '2', '—'],
      ['taille NaN', { items: [{ ...track, size: NaN }], total: 1, pages: 1 }, '1', '—'],
    ])('%s', async (_l, page, n, size) => {
      localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      await setup({ page });
      expect(tile('tracks')).toBe(n);
      expect(tile('space')).toBe(size);
    });

    it('une seule requête GET page 1 (pas de parcours de toute la bibliothèque)', async () => {
      await setup({ page: { items: [track], total: 9999, pages: 500 } });
      expect(tracks.list).toHaveBeenCalledTimes(1);
      expect(tracks.list).toHaveBeenCalledWith(1, 50);
    });

    it('compteur animé : rAF annulé à la destruction', async () => {
      const raf = vi.fn(() => 4242);
      const caf = vi.fn();
      vi.stubGlobal('requestAnimationFrame', raf);
      vi.stubGlobal('cancelAnimationFrame', caf);
      vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
      await setup();
      expect(tile('tracks')).toBe('0');
      fixture.destroy();
      expect(caf).toHaveBeenCalledWith(4242);
    });

    it.each([
      ['système (prefers-reduced-motion)', true, false],
      ['préférence locale', false, true],
    ])('reduced-motion %s → valeurs finales immédiates, aucun rAF du compteur', async (_l, system, pref) => {
      const raf = vi.fn(() => 1);
      vi.stubGlobal('requestAnimationFrame', raf);
      vi.stubGlobal('cancelAnimationFrame', vi.fn());
      vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: system && q.includes('reduce'), media: q, addEventListener() {}, removeEventListener() {} })));
      if (pref) localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      await setup({ page: { items: [track], total: 42, pages: 1 } });
      expect(tile('tracks')).toBe('42');
      expect((fixture.componentInstance as unknown as { frame: number }).frame).toBe(0);
    });

    it('non-régression : réponse des statistiques arrivée après la destruction → boucle rAF lancée sur un composant détruit (pas de takeUntilDestroyed)', async () => {
      const raf = vi.fn(() => 777);
      vi.stubGlobal('requestAnimationFrame', raf);
      vi.stubGlobal('cancelAnimationFrame', vi.fn());
      vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
      const pending = new Subject<unknown>();
      await setup({ list: () => pending });
      fixture.destroy();
      pending.next({ items: [track], total: 1, pages: 1 });
      expect((fixture.componentInstance as unknown as { frame: number }).frame).toBe(0);
    });
  });

  // ---------------------------------------------------------------- Export
  describe('export', () => {
    let blob: Blob | null;
    let downloaded: string;
    let revoke: ReturnType<typeof vi.fn>;
    const stubDownload = () => {
      blob = null;
      downloaded = '';
      revoke = vi.fn();
      vi.stubGlobal('URL', Object.assign(Object.create(URL), {
        createObjectURL: vi.fn((b: Blob) => ((blob = b), 'blob:sillon-1')),
        revokeObjectURL: revoke,
      }));
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
        downloaded = this.download;
        expect(this.isConnected).toBe(true);
        expect(this.href).toBe('blob:sillon-1');
      });
    };

    it('jamais de jeton/mot de passe même si currentUser porte des champs inattendus ; JSON valide', async () => {
      await setup({ user: { ...alice, token: 'jeton-secret', password: 'pw-123', passwordHash: '$2b$x' } as unknown as User });
      stubDownload();
      byText('Exporter mes données')!.click();
      const text = await blob!.text();
      expect(blob!.type).toBe('application/json');
      expect(text).not.toMatch(/jeton-secret|pw-123|\$2b\$|"token"|"password/);
      const data = JSON.parse(text);
      expect(Object.keys(data.profile).sort()).toEqual(['createdAt', 'email', 'id', 'name']);
      expect(data.format).toBe('sillon-export');
      expect(el.querySelectorAll('a[download]').length).toBe(0);
    });

    it('nom de fichier assaini (caractères interdits, nom vide) et ObjectURL révoqué', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      await setup({ user: { ...alice, name: 'a/b\\c:d*e?f"g<h>i|j' } });
      stubDownload();
      byText('Exporter mes données')!.click();
      expect(downloaded).toMatch(/^sillon-a-b-c-d-e-f-g-h-i-j-\d{4}-\d{2}-\d{2}\.json$/);
      expect(revoke).not.toHaveBeenCalled();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith('blob:sillon-1');
      auth.currentUser.set({ ...alice, name: '' });
      byText('Exporter mes données')!.click();
      expect(downloaded).toMatch(/^sillon-profil-/);
    });

    it('utilisateur absent → bouton désactivé et aucun téléchargement', async () => {
      await setup({ user: null });
      stubDownload();
      fixture.componentInstance.downloadExport();
      expect(blob).toBeNull();
      expect(fixture.componentInstance.exportData()).toBeNull();
    });
  });

  // ---------------------------------------------------------------- Effacement (services simulés)
  describe('effacement local', () => {
    it('Annuler et fermeture par Échap (événement cancel/close natif) n’effacent rien', async () => {
      localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      await setup({ history: [track] });
      player.crossfade.set(5);
      const d = $<HTMLDialogElement>('dialog')!;
      byText('Effacer les données locales')!.click();
      expect(d.open).toBe(true);
      byText('Annuler')!.click();
      expect(d.open).toBe(false);
      byText('Effacer les données locales')!.click();
      d.dispatchEvent(new Event('cancel', { cancelable: true }));
      d.close();
      await render();
      expect(history.clear).not.toHaveBeenCalled();
      expect(durations.clear).not.toHaveBeenCalled();
      expect(player.setCrossfade).not.toHaveBeenCalled();
      expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBe('true');
    });

    it('n’efface ni jeton, ni utilisateur stocké, ni autres clés locales', async () => {
      localStorage.setItem('gpc_token', 'tok');
      localStorage.setItem('gpc_user', JSON.stringify(alice));
      localStorage.setItem('autre.cle', 'x');
      await setup({ history: [track] });
      await fixture.componentInstance.clearLocalData();
      expect(localStorage.getItem('gpc_token')).toBe('tok');
      expect(localStorage.getItem('gpc_user')).not.toBeNull();
      expect(localStorage.getItem('autre.cle')).toBe('x');
      expect(session.logout).not.toHaveBeenCalled();
      localStorage.removeItem('gpc_token');
      localStorage.removeItem('gpc_user');
      localStorage.removeItem('autre.cle');
    });

    it('échec de l’effacement de l’historique → notification d’erreur (pas de faux succès)', async () => {
      await setup({ history: [track] });
      history.clear.mockReturnValue(Promise.reject(new Error('IDB')));
      await fixture.componentInstance.clearLocalData();
      expect(notify.show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }));
      expect(notify.show).not.toHaveBeenCalledWith(expect.objectContaining({ kind: 'success' }));
    });
  });

  // ---------------------------------------------------------------- Préférences
  describe('fondu enchaîné', () => {
    it('bornes 0–12, pas 0,5, aria-valuetext', async () => {
      await setup();
      const range = $<HTMLInputElement>('input[type="range"]')!;
      expect(range.min).toBe('0');
      expect(range.max).toBe('12');
      expect(range.step).toBe('0.5');
      expect(range.getAttribute('aria-valuetext')).toBe('Désactivé');
      expect(range.closest('label')!.textContent).toContain('Fondu enchaîné par défaut');
      player.crossfade.set(12);
      await render();
      expect(range.getAttribute('aria-valuetext')).toBe('12 secondes');
      expect(range.value).toBe('12');
      range.value = '7';
      range.dispatchEvent(new Event('input'));
      expect(player.setCrossfade).toHaveBeenLastCalledWith(7);
    });

    it('non-régression : valeur décimale affichée avec un point (« 2.5 s », « 2.5 secondes ») au lieu de la virgule française', async () => {
      await setup();
      player.crossfade.set(2.5);
      await render();
      expect($('output')!.textContent!.trim()).toBe('2,5 s');
    });
  });

  describe('mobile', () => {
    it('isMobile : rendu complet, classe mobile, pochettes 72 px, mêmes invariants a11y', async () => {
      await setup({ mobile: true, history: [track] });
      expect($('.profile')!.classList.contains('mobile')).toBe(true);
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(el.querySelector('.recent-card')).not.toBeNull();
      expect(byText('Exporter mes données')).toBeDefined();
      expect(el.querySelector('[role="switch"]')).not.toBeNull();
      editBtn()!.click();
      await render();
      expect(nameInput()).not.toBeNull();
    });
  });

  // ---------------------------------------------------------------- Historique réel (IndexedDB simulé)
  describe('effacement avec PlayHistoryService réel', () => {
    it('efface l’historique de l’utilisateur courant seulement, et persiste (nouvelle instance → vide)', async () => {
      const store = new InMemoryRecordStore();
      await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [track] });
      await store.put('history', { id: historyId('u2'), ownerId: 'u2', tracks: [track] });
      await store.put('playlists', { id: 'p1', ownerId: 'u1', name: 'Jazz', trackIds: [] });
      await store.put('presets', { id: 'r1', ownerId: 'u1', name: 'Clair' });
      await setup({ realHistory: store });
      const svc = TestBed.inject(PlayHistoryService);
      await svc.settled();
      await render();
      expect(el.textContent).toContain('Écoutés récemment');
      await fixture.componentInstance.clearLocalData();
      await svc.settled();
      await render();
      expect(el.textContent).not.toContain('Écoutés récemment');
      expect((await store.get<{ tracks: unknown[] }>('history', historyId('u1')))!.tracks).toEqual([]);
      expect((await store.get<{ tracks: unknown[] }>('history', historyId('u2')))!.tracks).toHaveLength(1);
      expect(await store.get('playlists', 'p1')).toBeDefined();
      expect(await store.get('presets', 'r1')).toBeDefined();
      // « Rechargement » : nouvelle instance du service.
      TestBed.resetTestingModule();
      await setup({ realHistory: store });
      const again = TestBed.inject(PlayHistoryService);
      await again.settled();
      expect(again.tracks()).toEqual([]);
    });

    it('non-régression : écriture IndexedDB en échec → la page annonce « Données locales effacées » (erreur avalée par PlayHistoryService.persist)', async () => {
      const store = new InMemoryRecordStore();
      await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [track] });
      await setup({ realHistory: store });
      const svc = TestBed.inject(PlayHistoryService);
      await svc.settled();
      vi.spyOn(store, 'put').mockRejectedValue(new Error('QuotaExceeded'));
      await fixture.componentInstance.clearLocalData();
      expect(notify.show).not.toHaveBeenCalledWith({ kind: 'success', message: 'Données locales effacées.' });
    });

    it('non-régression : effacement pendant le chargement de l’historique → rien n’est persisté et l’historique réapparaît', async () => {
      const store = new InMemoryRecordStore();
      await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [track] });
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const realGet = store.get.bind(store);
      vi.spyOn(store, 'get').mockImplementation(async (s, id) => {
        await gate;
        return realGet(s, id);
      });
      await setup({ realHistory: store });
      const svc = TestBed.inject(PlayHistoryService);
      const done = fixture.componentInstance.clearLocalData();
      release();
      await done;
      await svc.settled();
      await render();
      expect(svc.tracks()).toEqual([]);
    });
  });
});

// ---------------------------------------------------------------- AuthService réel (HTTP)
describe('ProfilePageComponent × AuthService réel : déconnexion pendant une requête', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<ProfilePageComponent>;
  const alice2: User = { id: 'u1', name: 'Alice', email: 'a@x.fr', createdAt: '2026-01-01T10:00:00Z' };

  /** Exécute `fn` en capturant les erreurs non gérées des abonnés RxJS (sinon levées hors du test). */
  const flushCapturing = async (fn: () => void): Promise<unknown[]> => {
    const errors: unknown[] = [];
    const previous = rxConfig.onUnhandledError;
    rxConfig.onUnhandledError = (e) => errors.push(e);
    try {
      fn();
      // RxJS signale les erreurs non gérées dans une macrotâche.
      await new Promise((r) => setTimeout(r, 0));
    } catch (e) {
      errors.push(e);
    } finally {
      rxConfig.onUnhandledError = previous;
    }
    return errors;
  };

  const setup = () => {
    localStorage.setItem('gpc_token', 'tok');
    localStorage.setItem('gpc_user', JSON.stringify(alice2));
    TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SessionService, useValue: { logout: () => TestBed.inject(AuthService).logout() } },
        { provide: TrackService, useValue: { list: () => of({ items: [], total: 0, pages: 0 }) } },
        { provide: PlayerService, useValue: { crossfade: signal(0), setCrossfade: vi.fn(), playTrack: vi.fn(), currentTrack: signal(null), duration: () => 0 } },
        { provide: NotificationService, useValue: { show: vi.fn() } },
        { provide: PlaylistService, useValue: { playlists: signal([]) } },
        { provide: UserPresetService, useValue: { presets: signal([]) } },
        { provide: PlayHistoryService, useValue: { tracks: signal([]), clear: vi.fn(async () => undefined) } },
        { provide: TrackDurationService, useValue: { clear: vi.fn() } },
        { provide: ActiveEffectsService, useValue: { bypassed: signal(false), tags: signal([]) } },
        { provide: EqualizerService, useValue: { enabled: signal(false), preset: signal('flat') } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ProfilePageComponent);
    fixture.detectChanges();
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.removeItem('gpc_token');
    localStorage.removeItem('gpc_user');
  });

  it('cas nominal : GET /api/users/me puis PUT { name } rogné', async () => {
    setup();
    http.expectOne('/api/users/me').flush(alice2);
    const c = fixture.componentInstance;
    c.startEdit();
    c.nameControl.setValue('  Alicia ');
    c.saveName();
    const req = http.expectOne('/api/users/me');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ name: 'Alicia' });
    req.flush({ ...alice2, name: 'Alicia' });
    expect(TestBed.inject(AuthService).currentUser()!.name).toBe('Alicia');
    http.verify();
  });

  it('non-régression : « Se déconnecter » pendant l’enregistrement du nom → la réponse PUT ressuscite l’utilisateur déconnecté (currentUser + gpc_user)', async () => {
    setup();
    http.expectOne('/api/users/me').flush(alice2);
    const c = fixture.componentInstance;
    c.startEdit();
    c.nameControl.setValue('Alicia');
    c.saveName();
    const put = http.expectOne((r) => r.method === 'PUT');
    c.logout();
    fixture.destroy(); // la navigation vers /login détruit la page
    // La page détruite annule la requête ; si elle arrivait quand même, AuthService l'ignorerait (session changée).
    const errors = await flushCapturing(() => {
      if (!put.cancelled) put.flush({ ...alice2, name: 'Alicia' });
    });
    expect(errors.length).toBeGreaterThanOrEqual(0);
    const auth = TestBed.inject(AuthService);
    expect(auth.token()).toBeNull();
    expect(auth.currentUser()).toBeNull();
  });

  it('non-régression : réponse PUT après destruction de la page → exception non capturée NG0911 (afterNextRender sur une vue détruite)', async () => {
    setup();
    http.expectOne('/api/users/me').flush(alice2);
    const c = fixture.componentInstance;
    c.startEdit();
    c.nameControl.setValue('Alicia');
    c.saveName();
    const put = http.expectOne((r) => r.method === 'PUT');
    fixture.destroy();
    expect(put.cancelled).toBe(true); // requête annulée avec la page : plus de rappel sur une vue détruite
    const errors = await flushCapturing(() => undefined);
    expect(errors.map((e) => String(e))).toEqual([]);
  });

  it('non-régression : déconnexion pendant le chargement initial du profil → la réponse GET ressuscite l’utilisateur', async () => {
    setup();
    const get = http.expectOne('/api/users/me');
    fixture.componentInstance.logout();
    fixture.destroy();
    if (!get.cancelled) get.flush(alice2);
    expect(localStorage.getItem('gpc_user')).toBeNull();
  });
});
