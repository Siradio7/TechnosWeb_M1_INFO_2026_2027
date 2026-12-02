/// <reference types="node" />
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, throwError, Subject } from 'rxjs';
import { HttpEvent, HttpEventType, HttpResponse } from '@angular/common/http';
import { NotificationService } from '../../shared/services/notification.service';
import { TracksPageComponent } from './tracks-page';
import { TrackService } from '../../shared/services/track.service';
import { PlayerService } from '../../shared/services/player.service';
import { Track } from '../../shared/models/track.model';
import { RECORD_STORE } from '../../shared/storage/record-store';
import { InMemoryRecordStore } from '../../shared/testing/in-memory-record-store';
import { AuthService } from '../../shared/services/auth.service';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { Playlist } from '../../shared/playlists/playlist';
import { User } from '../../shared/models/user.model';
import { BreakpointService } from '../../shared/services/breakpoint.service';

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
    isPlaying: ReturnType<typeof signal<boolean>>;
    playTrack: ReturnType<typeof vi.fn>;
    enqueue: ReturnType<typeof vi.fn>;
    removeFromQueue: ReturnType<typeof vi.fn>;
    playQueue: ReturnType<typeof vi.fn>;
    shuffle: ReturnType<typeof signal<boolean>>;
    toggleShuffle: ReturnType<typeof vi.fn>;
  };
  let notifier: { show: ReturnType<typeof vi.fn> };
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
      isPlaying: signal(true),
      playTrack: vi.fn(),
      enqueue: vi.fn(),
      removeFromQueue: vi.fn(),
      playQueue: vi.fn(),
      shuffle: signal(false),
      toggleShuffle: vi.fn(),
    };
    notifier = { show: vi.fn(() => 1) };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    confirmMock = vi.fn(() => true);
    window.confirm = confirmMock as unknown as typeof window.confirm;
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: trackService },
        { provide: PlayerService, useValue: player },
        { provide: NotificationService, useValue: notifier },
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

  it('UX3 : un clic sur la ligne lance la lecture, pas un clic sur un bouton de la ligne', () => {
    const rows = el.querySelectorAll<HTMLTableRowElement>('tr.track-item');
    rows[0].click();
    expect(player.playTrack).toHaveBeenCalledWith(items[0]);
    player.playTrack.mockClear();
    btn('Ajouter Titre a à la file').click();
    expect(player.playTrack).not.toHaveBeenCalled();
  });

  it('UX3 : Entrée sur la ligne lance la lecture', () => {
    const row = el.querySelectorAll<HTMLTableRowElement>('tr.track-item')[1];
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(player.playTrack).toHaveBeenCalledWith(items[1]);
  });

  it('UX3 : durée inconnue affichée « — » et égaliseur sur le morceau courant', async () => {
    expect(el.querySelector('td.col-duration')?.textContent).toContain('—');
    player.currentTrack.set(items[0]);
    await render();
    expect(el.querySelector('tr.active .eq')).not.toBeNull();
    player.isPlaying.set(false);
    await render();
    expect(el.querySelector('tr.active .eq.paused')).not.toBeNull();
  });

  it('UX3 : le tri par titre est mémorisé', async () => {
    const select = el.querySelector('.sort select') as HTMLSelectElement;
    select.value = 'title';
    select.dispatchEvent(new Event('change'));
    await render();
    expect(localStorage.getItem('sillon.librarySort')).toBe('title');
    localStorage.removeItem('sillon.librarySort');
  });

  it('UX3 : un fichier non audio déposé est refusé avec un message', () => {
    fixture.componentInstance.dropFiles([new File(['x'], 'image.png', { type: 'image/png' })]);
    expect(notifier.show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error' }));
    expect(trackService.upload).not.toHaveBeenCalled();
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

/* ------------------------------------------------------------------ */
/* UI2 — bibliothèque « studio sombre »                                */
/* ------------------------------------------------------------------ */

const mk = (id: string, extra: Partial<Track> = {}): Track => ({
  id,
  title: `Titre ${id}`,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 2048,
  createdAt: '2026-10-01T12:00:00.000Z',
  ...extra,
});

type ListResponse = { items: Track[]; page: number; limit: number; total: number; pages: number };

describe('TracksPageComponent (UI2 bibliothèque)', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let comp: TracksPageComponent;
  let el: HTMLElement;
  let trackService: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; upload: ReturnType<typeof vi.fn> };
  let player: {
    currentTrack: ReturnType<typeof signal<Track | null>>;
    isPlaying: ReturnType<typeof signal<boolean>>;
    playTrack: ReturnType<typeof vi.fn>;
    enqueue: ReturnType<typeof vi.fn>;
    removeFromQueue: ReturnType<typeof vi.fn>;
    playQueue: ReturnType<typeof vi.fn>;
    shuffle: ReturnType<typeof signal<boolean>>;
    toggleShuffle: ReturnType<typeof vi.fn>;
  };
  let notifier: { show: ReturnType<typeof vi.fn> };
  const originalConfirm = window.confirm;

  const lib = [
    mk('a', { title: 'Été indien', originalName: 'joe-dassin.mp3', size: 2621440, createdAt: '2026-09-28T12:00:00.000Z' }),
    mk('b', { title: 'Blues', originalName: 'Fichier-SECRET.wav', mimeType: 'audio/wav' }),
    mk('c', { title: 'Café noir', originalName: 'cafe.ogg', mimeType: 'audio/ogg' }),
  ];
  const resp = (items: Track[], page = 1, pages = 1, total = items.length): ListResponse => ({ items, page, limit: 20, total, pages });

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const btn = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const btnText = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
  const search = () => el.querySelector('input[type="search"]') as HTMLInputElement;
  const type = async (value: string) => {
    search().value = value;
    search().dispatchEvent(new Event('input'));
    await render();
  };
  const dialog = () => el.querySelector('dialog') as HTMLDialogElement;
  const isOpen = () => dialog().hasAttribute('open');
  const rows = () => Array.from(el.querySelectorAll('tbody tr.track-item')) as HTMLTableRowElement[];

  const setup = async (list: (page: number, limit: number) => unknown = () => of(resp(lib))) => {
    trackService = { list: vi.fn(list), delete: vi.fn(() => of(undefined)), upload: vi.fn() };
    player = {
      currentTrack: signal<Track | null>(null),
      isPlaying: signal(true),
      playTrack: vi.fn(),
      enqueue: vi.fn(),
      removeFromQueue: vi.fn(),
      playQueue: vi.fn(),
      shuffle: signal(false),
      toggleShuffle: vi.fn(),
    };
    notifier = { show: vi.fn(() => 1) };
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: trackService },
        { provide: PlayerService, useValue: player },
        { provide: NotificationService, useValue: notifier },
      ],
    });
    fixture = TestBed.createComponent(TracksPageComponent);
    comp = fixture.componentInstance;
    el = fixture.nativeElement;
    await render();
  };

  /** Sélectionne un fichier valide dans le formulaire du dialog. */
  const pickFile = async (file = new File(['x'], 'son.mp3', { type: 'audio/mpeg' })) => {
    const input = el.querySelector('input[type="file"]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await render();
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    window.confirm = vi.fn(() => true) as unknown as typeof window.confirm;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    window.confirm = originalConfirm;
  });

  describe('chargement et compteur', () => {
    it('demande la liste avec limit 20', async () => {
      await setup();
      expect(trackService.list).toHaveBeenCalledWith(1, 20);
    });

    it('TrackService.list envoie limit=20 dans la requête HTTP', async () => {
      const { provideHttpClient } = await import('@angular/common/http');
      const { provideHttpClientTesting, HttpTestingController } = await import('@angular/common/http/testing');
      TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
      const service = TestBed.inject(TrackService);
      service.list(2, 20).subscribe();
      const req = TestBed.inject(HttpTestingController).expectOne((r) => r.url === '/api/tracks');
      expect(req.request.params.get('limit')).toBe('20');
      expect(req.request.params.get('page')).toBe('2');
      req.flush(resp([]));
    });

    it('affiche le total de l’API avec accord pluriel', async () => {
      await setup(() => of(resp(lib, 1, 3, 42)));
      expect(comp.total()).toBe(42);
      expect(el.querySelector('.page-count')?.textContent?.trim()).toBe('42 morceaux');
    });

    it('accorde au singulier pour 1 et 0', async () => {
      await setup(() => of(resp([lib[0]])));
      expect(el.querySelector('.page-count')?.textContent?.trim()).toBe('1 morceau');
      TestBed.resetTestingModule();
      await setup(() => of(resp([])));
      expect(el.querySelector('.page-count')?.textContent?.trim()).toBe('0 morceau');
    });
  });

  describe('recherche', () => {
    it('a un champ search avec un label sr-only', async () => {
      await setup();
      const label = search().closest('label')!;
      expect(label.querySelector('.sr-only')?.textContent?.trim()).toBe('Rechercher dans la bibliothèque');
    });

    it('filtre insensible à la casse et aux accents (« ete » trouve « Été indien »)', async () => {
      await setup();
      await type('ete');
      expect(rows().map((r) => r.querySelector('.track-title')?.textContent)).toEqual(['Été indien']);
      await type('CAFÉ');
      expect(rows().map((r) => r.querySelector('.track-title')?.textContent)).toEqual(['Café noir']);
    });

    it('filtre aussi sur le nom de fichier', async () => {
      await setup();
      await type('secret');
      expect(rows().map((r) => r.querySelector('.track-title')?.textContent)).toEqual(['Blues']);
    });

    it('aucun résultat : message et bouton « Effacer la recherche » qui vide la recherche', async () => {
      await setup();
      await type('zzz');
      expect(rows().length).toBe(0);
      expect(el.textContent).toContain('Aucun morceau ne correspond à « zzz ».');
      btnText('Effacer la recherche')!.click();
      await render();
      expect(comp.query()).toBe('');
      expect(search().value).toBe('');
      expect(rows().length).toBe(3);
    });

    it('le filtre reste appliqué après un changement de page', async () => {
      const p2 = [mk('d', { title: 'Été 85' }), mk('e', { title: 'Hiver' })];
      await setup((page) => of(page === 1 ? resp(lib, 1, 2, 5) : resp(p2, 2, 2, 5)));
      await type('ete');
      btn('Page suivante')!.click();
      await render();
      expect(rows().map((r) => r.querySelector('.track-title')?.textContent)).toEqual(['Été 85']);
      expect(search().value).toBe('ete');
    });
  });

  describe('Tout lire / Lecture aléatoire', () => {
    it('« Tout lire » joue les pistes filtrées depuis l’index 0', async () => {
      await setup();
      btn('Tout lire')!.click();
      expect(player.playQueue).toHaveBeenCalledWith(lib, 0);
      await type('secret');
      btn('Tout lire')!.click();
      expect(player.playQueue).toHaveBeenLastCalledWith([lib[1]], 0);
    });

    it('« Tout lire » et « Lecture aléatoire » sont désactivés si la liste filtrée est vide', async () => {
      await setup();
      expect(btn('Tout lire')!.disabled).toBe(false);
      await type('zzz');
      expect(btn('Tout lire')!.disabled).toBe(true);
      expect(btn('Lecture aléatoire')!.disabled).toBe(true);
      comp.playAll();
      comp.playShuffled();
      expect(player.playQueue).not.toHaveBeenCalled();
    });

    it('« Lecture aléatoire » active l’aléatoire puis joue à un index aléatoire', async () => {
      await setup();
      vi.spyOn(Math, 'random').mockReturnValue(0.5);
      btn('Lecture aléatoire')!.click();
      expect(player.toggleShuffle).toHaveBeenCalledTimes(1);
      expect(player.playQueue).toHaveBeenCalledWith(lib, 1);
    });

    it('ne bascule pas l’aléatoire s’il est déjà actif', async () => {
      await setup();
      player.shuffle.set(true);
      vi.spyOn(Math, 'random').mockReturnValue(0);
      btn('Lecture aléatoire')!.click();
      expect(player.toggleShuffle).not.toHaveBeenCalled();
      expect(player.playQueue).toHaveBeenCalledWith(lib, 0);
    });

    it('l’index aléatoire reste dans les bornes (Math.random proche de 1) et respecte le filtre', async () => {
      await setup();
      await type('a'); // Été indien (joe-dassin), Café noir, Blues? -> on filtre
      const filtered = comp.filteredTracks();
      vi.spyOn(Math, 'random').mockReturnValue(0.9999999);
      btn('Lecture aléatoire')!.click();
      const [list, index] = player.playQueue.mock.calls[0];
      expect(list).toEqual(filtered);
      expect(index).toBe(filtered.length - 1);
    });
  });

  describe('tableau', () => {
    it('a une caption sr-only et des th scope="col"', async () => {
      await setup();
      const table = el.querySelector('table')!;
      expect(table.querySelector('caption')?.classList.contains('sr-only')).toBe(true);
      const ths = Array.from(table.querySelectorAll('thead th'));
      expect(ths.every((th) => th.getAttribute('scope') === 'col')).toBe(true);
      expect(ths.map((th) => th.textContent?.trim())).toEqual(['#', 'Titre', 'Format', 'Ajouté le', 'Durée', 'Actions']);
      expect(ths[5].querySelector('.sr-only')?.textContent).toBe('Actions');
    });

    it('numérote les lignes (page−1)×20+index+1 sur la page 2', async () => {
      await setup((page) => of(page === 1 ? resp(lib, 1, 2, 23) : resp(lib, 2, 2, 23)));
      expect(rows()[0].querySelector('.col-num')?.textContent?.trim()).toBe('1');
      btn('Page suivante')!.click();
      await render();
      expect(trackService.list).toHaveBeenLastCalledWith(2, 20);
      expect(rows().map((r) => r.querySelector('.col-num')?.textContent?.trim())).toEqual(['21', '22', '23']);
    });

    it('affiche « nomFichier · X,Y Mo », le format et la date française', async () => {
      await setup();
      const r = rows()[0];
      expect(r.querySelector('small')?.textContent?.trim()).toBe('joe-dassin.mp3 · 2,5 Mo');
      expect(r.querySelector('.col-format')?.textContent?.trim()).toBe('MP3');
      expect(r.querySelector('.col-date')?.textContent?.trim()).toBe('28 sept. 2026');
      expect(rows()[1].querySelector('.col-format')?.textContent?.trim()).toBe('WAV');
      expect(rows()[2].querySelector('.col-format')?.textContent?.trim()).toBe('OGG');
    });

    it('piste en cours : égaliseur + « En cours de lecture » sr-only et aria-current', async () => {
      await setup();
      player.currentTrack.set(lib[1]);
      await render();
      const cell = rows()[1].querySelector('.col-num')!;
      expect(cell.querySelector('.sr-only')?.textContent).toBe('En cours de lecture');
      expect(cell.querySelector('.eq')).not.toBeNull();
      expect(cell.textContent).not.toContain('2');
      expect(rows()[1].getAttribute('aria-current')).toBe('true');
      expect(rows()[0].hasAttribute('aria-current')).toBe(false);
    });

    it('boutons icône nommés par piste ; icônes décoratives masquées', async () => {
      await setup();
      for (const tr of lib) {
        expect(btn(`Lire ${tr.title}`)).not.toBeNull();
        expect(btn(`Ajouter ${tr.title} à la file`)).not.toBeNull();
        expect(btn(`Supprimer ${tr.title}`)).not.toBeNull();
      }
      const svgs = Array.from(el.querySelectorAll('svg'));
      expect(svgs.length).toBeGreaterThan(0);
      expect(svgs.every((s) => s.getAttribute('aria-hidden') === 'true')).toBe(true);
      const unnamed = Array.from(el.querySelectorAll('button')).filter(
        (b) => !b.getAttribute('aria-label') && !b.textContent?.trim(),
      );
      expect(unnamed).toEqual([]);
    });

    it('« Supprimer » est désactivé pendant une suppression', async () => {
      await setup();
      const pending = new Subject<void>();
      trackService.delete.mockReturnValue(pending);
      btn('Supprimer Été indien')!.click();
      await render();
      expect(btn('Supprimer Blues')!.disabled).toBe(true);
      expect(btn('Supprimer Été indien')!.disabled).toBe(true);
      pending.next();
      pending.complete();
      await render();
      expect(btn('Supprimer Blues')!.disabled).toBe(false);
    });

    it('supprimer le dernier élément d’une page > 1 revient à la page précédente avec une notification', async () => {
      await setup((page) => of(page === 1 ? resp(lib, 1, 2, 21) : resp([mk('z')], 2, 2, 21)));
      btn('Page suivante')!.click();
      await render();
      expect(rows()[0].querySelector('.col-num')?.textContent?.trim()).toBe('21');
      btn('Supprimer Titre z')!.click();
      await render();
      expect(comp.page()).toBe(1);
      expect(trackService.list).toHaveBeenLastCalledWith(1, 20);
      expect(notifier.show).toHaveBeenCalled();
      expect(player.removeFromQueue).toHaveBeenCalledWith('z');
    });
  });

  describe('fenêtre d’import', () => {
    it('« Importer » ouvre le dialog via showModal quand il existe', async () => {
      await setup();
      const d = dialog();
      const showModal = vi.fn(() => d.setAttribute('open', ''));
      Object.defineProperty(d, 'showModal', { value: showModal, configurable: true });
      btnText('Importer')!.click();
      expect(showModal).toHaveBeenCalledTimes(1);
      expect(isOpen()).toBe(true);
    });

    it('repli sur l’attribut open si showModal est absent', async () => {
      await setup();
      Object.defineProperty(dialog(), 'showModal', { value: undefined, configurable: true });
      Object.defineProperty(dialog(), 'close', { value: undefined, configurable: true });
      btnText('Importer')!.click();
      expect(isOpen()).toBe(true);
      btnText('Annuler')!.click();
      expect(isOpen()).toBe(false);
    });

    it('titre h2 relié par aria-labelledby', async () => {
      await setup();
      const id = dialog().getAttribute('aria-labelledby')!;
      const h2 = el.querySelector(`#${id}`)!;
      expect(h2.tagName).toBe('H2');
      expect(h2.textContent?.trim()).toBe('Importer un morceau');
    });

    it('se ferme par Annuler, Fermer et Échap (cancel) et rend le focus à « Importer »', async () => {
      await setup();
      const importBtn = btnText('Importer')!;
      for (const close of [
        () => btnText('Annuler')!.click(),
        () => btn('Fermer')!.click(),
        () => dialog().dispatchEvent(new Event('cancel', { cancelable: true })),
      ]) {
        importBtn.click();
        await render();
        expect(isOpen()).toBe(true);
        (el.querySelector('dialog input') as HTMLInputElement).focus();
        close();
        await render();
        expect(isOpen()).toBe(false);
        expect(document.activeElement).toBe(importBtn);
      }
    });

    it('fermeture bloquée pendant un envoi (cancel empêché, Annuler/Fermer désactivés)', async () => {
      await setup();
      const pending = new Subject<HttpEvent<Track>>();
      trackService.upload.mockReturnValue(pending);
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      expect(comp.uploading()).toBe(true);
      const ev = new Event('cancel', { cancelable: true });
      dialog().dispatchEvent(ev);
      await render();
      expect(ev.defaultPrevented).toBe(true);
      expect(isOpen()).toBe(true);
      expect(btnText('Annuler')!.disabled).toBe(true);
      expect(btn('Fermer')!.disabled).toBe(true);
      comp.closeUpload();
      expect(isOpen()).toBe(true);
    });

    it('progression 0–100 % puis fermeture automatique après succès (notification + rechargement avant)', async () => {
      await setup();
      const pending = new Subject<HttpEvent<Track>>();
      trackService.upload.mockReturnValue(pending);
      const importBtn = btnText('Importer')!;
      importBtn.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      expect(el.querySelector('.progress-text b')?.textContent).toBe('0%');
      pending.next({ type: HttpEventType.UploadProgress, loaded: 50, total: 100 } as HttpEvent<Track>);
      await render();
      expect(el.querySelector('.progress-text b')?.textContent).toBe('50%');
      expect(isOpen()).toBe(true);
      const order: string[] = [];
      notifier.show.mockImplementation(() => order.push('notification'));
      trackService.list.mockImplementation(() => {
        order.push('load');
        return of(resp(lib));
      });
      const closeSpy = vi.spyOn(comp, 'closeUpload').mockImplementation(function (this: TracksPageComponent) {
        order.push('close');
        closeSpy.mockRestore();
        return comp.closeUpload();
      });
      pending.next(new HttpResponse({ body: mk('n', { title: 'Nouveau' }) }));
      await render();
      expect(order).toEqual(['notification', 'load', 'close']);
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(importBtn);
    });

    it('double soumission impossible pendant l’envoi', async () => {
      await setup();
      trackService.upload.mockReturnValue(new Subject());
      btnText('Importer')!.click();
      await pickFile();
      const send = btnText('Envoyer le morceau')!;
      send.click();
      await render();
      comp.upload(el.querySelector('input[type="file"]') as HTMLInputElement);
      expect(trackService.upload).toHaveBeenCalledTimes(1);
      expect((el.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(true);
    });

    it('le dialog reste ouvert sur un échec d’envoi avec message d’erreur', async () => {
      await setup();
      trackService.upload.mockReturnValue(throwError(() => ({ error: { message: 'Trop gros' } })));
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      expect(isOpen()).toBe(true);
      expect(el.querySelector('dialog [role="alert"]')?.textContent).toContain('Trop gros');
    });

    it('validation locale : > 25 Mo et format refusés', async () => {
      await setup();
      btnText('Importer')!.click();
      const big = new File(['x'], 'gros.mp3', { type: 'audio/mpeg' });
      Object.defineProperty(big, 'size', { value: 26 * 1024 * 1024 });
      await pickFile(big);
      expect(comp.uploadError()).toContain('25 Mo');
      await pickFile(new File(['x'], 'doc.pdf', { type: 'application/pdf' }));
      expect(comp.uploadError()).toContain('Format');
      expect(btnText('Envoyer le morceau')!.disabled).toBe(true);
    });

    it('[défaut] rouvrir le dialog après un succès ne réaffiche pas l’ancien message de réussite', async () => {
      await setup();
      trackService.upload.mockReturnValue(of(new HttpResponse({ body: mk('n', { title: 'Nouveau' }) })));
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      expect(isOpen()).toBe(false);
      btnText('Importer')!.click();
      await render();
      expect(el.querySelector('dialog .success-message')).toBeNull();
    });
  });

  describe('état vide et pagination', () => {
    it('bibliothèque vide : message + bouton « Importer un morceau » qui ouvre le dialog', async () => {
      await setup(() => of(resp([])));
      expect(el.textContent).toContain('Votre bibliothèque est vide.');
      expect(el.querySelector('table')).toBeNull();
      btnText('Importer un morceau')!.click();
      expect(isOpen()).toBe(true);
    });

    it('pas d’état vide pendant le chargement initial ni en cas d’erreur réseau', async () => {
      const pending = new Subject<ListResponse>();
      await setup(() => pending);
      expect(el.textContent).not.toContain('Votre bibliothèque est vide.');
      expect(el.querySelector('[role="status"]')).not.toBeNull();
      pending.error({ error: { message: 'Serveur injoignable' } });
      await render();
      expect(el.textContent).not.toContain('Votre bibliothèque est vide.');
      expect(el.querySelector('[role="alert"]')?.textContent).toContain('Serveur injoignable');
    });

    it('une seule page sans recherche : pagination masquée, « Actualiser » dans l’en-tête', async () => {
      await setup();
      expect(el.querySelector('nav.pager')).toBeNull();
      const refresh = el.querySelector('.page-head') && btnText('Actualiser');
      expect(refresh).toBeTruthy();
      expect(el.querySelector('.page-head')!.contains(refresh as Node)).toBe(true);
      (refresh as HTMLButtonElement).click();
      expect(trackService.list).toHaveBeenCalledTimes(2);
    });

    it('une seule page avec recherche : pagination visible', async () => {
      await setup();
      await type('blu');
      expect(el.querySelector('nav.pager')).not.toBeNull();
      expect(el.querySelector('.page-head button.btn-secondary')).toBeNull();
    });

    it('plusieurs pages : Page X sur Y, bornes et « Actualiser » dans la pagination', async () => {
      await setup((page) => of(resp(lib, page, 2, 23)));
      const nav = el.querySelector('nav.pager')!;
      expect(nav.textContent).toContain('Page 1 sur 2');
      expect(btn('Page précédente')!.disabled).toBe(true);
      expect(btn('Page suivante')!.disabled).toBe(false);
      btn('Page suivante')!.click();
      await render();
      expect(nav.textContent).toContain('Page 2 sur 2');
      expect(btn('Page suivante')!.disabled).toBe(true);
      const refresh = Array.from(nav.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Actualiser')!;
      refresh.click();
      expect(trackService.list).toHaveBeenLastCalledWith(2, 20);
    });
  });

  describe('notifications (UX1)', () => {
    const upload = async (body: Track) => {
      const pending = new Subject<HttpEvent<Track>>();
      trackService.upload.mockReturnValue(pending);
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      pending.next(new HttpResponse({ body }));
      await render();
    };

    it('import réussi : notification de succès avec l’action « Lire » qui lance le morceau importé', async () => {
      await setup();
      const imported = mk('n', { title: 'Nouveau' });
      await upload(imported);
      expect(notifier.show).toHaveBeenCalledTimes(1);
      const opts = notifier.show.mock.calls[0][0];
      expect(opts.kind).toBe('success');
      expect(opts.message).toContain('Nouveau');
      expect(opts.action?.label).toBe('Lire');
      expect(player.playTrack).not.toHaveBeenCalled();
      opts.action.run();
      expect(player.playTrack).toHaveBeenCalledWith(imported);
    });

    it('échec d’import : notification d’erreur avec le message du serveur', async () => {
      await setup();
      trackService.upload.mockReturnValue(throwError(() => ({ error: { message: 'Trop gros' } })));
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      expect(notifier.show).toHaveBeenCalledWith(expect.objectContaining({ kind: 'error', message: 'Trop gros' }));
    });

    it('suppression : succès → notification de succès ; 404 et autre erreur → notification d’erreur', async () => {
      await setup();
      btn('Supprimer Été indien')!.click();
      await render();
      expect(notifier.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'success' }));
      trackService.delete.mockReturnValue(throwError(() => ({ status: 404 })));
      btn('Supprimer Blues')!.click();
      await render();
      expect(notifier.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'error' }));
      trackService.delete.mockReturnValue(throwError(() => ({ status: 500, error: { message: 'Panne' } })));
      btn('Supprimer Café noir')!.click();
      await render();
      expect(notifier.show).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'error', message: 'Panne' }));
    });

    it('avec le vrai NotificationService : l’action « Lire » joue le morceau puis la notification se ferme', async () => {
      await setup();
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        imports: [TracksPageComponent],
        providers: [
          { provide: TrackService, useValue: trackService },
          { provide: PlayerService, useValue: player },
        ],
      });
      fixture = TestBed.createComponent(TracksPageComponent);
      comp = fixture.componentInstance;
      el = fixture.nativeElement;
      await render();
      const real = TestBed.inject(NotificationService);
      const imported = mk('n', { title: 'Nouveau' });
      await upload(imported);
      const [n] = real.notifications();
      expect(n.action?.label).toBe('Lire');
      n.action!.run();
      expect(player.playTrack).toHaveBeenCalledWith(imported);
      real.dismiss(n.id);
      expect(real.notifications()).toEqual([]);
    });
  });

  describe('pochettes (UX1)', () => {
    it('chaque ligne affiche une pochette app-cover décorative dérivée de l’id', async () => {
      await setup();
      const covers = rows().map((r) => r.querySelector('app-cover'));
      expect(covers.every((c) => c !== null)).toBe(true);
      expect(covers.every((c) => c!.getAttribute('aria-hidden') === 'true')).toBe(true);
      expect(covers[0]!.getAttribute('style')).not.toBe(covers[1]!.getAttribute('style'));
    });

    it('non-régression : la pochette du morceau en cours ne doit pas être « playing » quand la lecture est en pause', async () => {
      await setup();
      (player as unknown as { isPlaying: ReturnType<typeof signal<boolean>> }).isPlaying = signal(false);
      player.currentTrack.set(lib[0]);
      await render();
      const cover = rows()[0].querySelector('app-cover')!;
      expect(cover.classList.contains('playing')).toBe(false);
    });
  });

  describe('robustesse', () => {
    it('[défaut] un envoi en cours ne déclenche plus d’effet après destruction du composant', async () => {
      await setup();
      const pending = new Subject<HttpEvent<Track>>();
      trackService.upload.mockReturnValue(pending);
      btnText('Importer')!.click();
      await pickFile();
      btnText('Envoyer le morceau')!.click();
      await render();
      fixture.destroy();
      trackService.list.mockClear();
      pending.next(new HttpResponse({ body: mk('n') }));
      expect(trackService.list).not.toHaveBeenCalled();
      expect(notifier.show).not.toHaveBeenCalled();
    });
  });
});

describe('TracksPage CSS (UI2)', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('n’utilise aucune couleur codée en dur et masque Format/Ajouté le sous 720 px', async () => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: { list: () => of({ items: [], page: 1, limit: 20, total: 0, pages: 1 }) } },
        { provide: PlayerService, useValue: { currentTrack: signal(null), isPlaying: signal(false), shuffle: signal(false) } },
        { provide: NotificationService, useValue: { show: vi.fn() } },
      ],
    });
    TestBed.createComponent(TracksPageComponent).detectChanges();
    const css = Array.from(document.querySelectorAll('style'))
      .map((s) => s.textContent ?? '')
      .find((c) => c.includes('.tracks-table'))!;
    expect(css).toBeTruthy();
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgba?|hsla?)\(/);
    expect(css).not.toMatch(/:\s*(white|black|red|blue|green|gray|grey)\b/);
    expect(css).toMatch(/@media \(max-width: 720px\)\s*\{[^}]*\.col-format[^,{]*,\s*\.col-date[^{]*\{\s*display: none;?\s*\}/);
  });
});

/* ------------------------------------------------------------------ */
/* F13 — « Ajouter à une playlist » depuis la Bibliothèque             */
/* ------------------------------------------------------------------ */

describe('TracksPageComponent (F13 playlists)', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let el: HTMLElement;
  let store: InMemoryRecordStore;
  let trackService: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; upload: ReturnType<typeof vi.fn> };
  let currentUser: ReturnType<typeof signal<User | null>>;
  const originalConfirm = window.confirm;
  const lib = [mk('a'), mk('b')];
  const pl = (id: string, name: string, trackIds: string[] = []): Playlist => ({
    id,
    ownerId: 'u1',
    name,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    tracks: trackIds.map((t) => ({ id: t, title: `Titre ${t}`, originalName: `${t}.mp3`, mimeType: 'audio/mpeg', size: 1 })),
  });

  const ticks = async (n = 10) => {
    for (let i = 0; i < n; i++) await Promise.resolve();
  };
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>((r) => setTimeout(r, 0));
    fixture.detectChanges();
  };
  /** Rendu sous minuteries simulées (whenStable n’est pas utilisable). */
  const renderFake = async () => {
    fixture.detectChanges();
    await ticks();
    fixture.detectChanges();
    await ticks();
    fixture.detectChanges();
  };
  const btn = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const pdialog = () => el.querySelector('dialog.playlist-dialog') as HTMLDialogElement;
  const isOpen = () => pdialog().hasAttribute('open');
  const choice = (name: string) =>
    Array.from(pdialog().querySelectorAll('button.playlist-choice')).find((b) => b.textContent!.includes(name)) as HTMLButtonElement;
  const result = () => pdialog().querySelector('.playlist-result[role="status"]') as HTMLElement;
  const svc = () => TestBed.inject(PlaylistService);

  const setup = async (...seed: Playlist[]) => {
    store = new InMemoryRecordStore();
    for (const p of seed) await store.put('playlists', p);
    currentUser = signal<User | null>({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '' });
    trackService = {
      list: vi.fn(() => of({ items: lib, page: 1, limit: 20, total: 2, pages: 1 })),
      delete: vi.fn(() => of(undefined)),
      upload: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: trackService },
        {
          provide: PlayerService,
          useValue: { currentTrack: signal(null), isPlaying: signal(false), shuffle: signal(false), removeFromQueue: vi.fn(), playTrack: vi.fn(), enqueue: vi.fn() },
        },
        { provide: NotificationService, useValue: { show: vi.fn() } },
        { provide: RECORD_STORE, useValue: store },
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    fixture = TestBed.createComponent(TracksPageComponent);
    el = fixture.nativeElement;
    await render();
    await render();
  };
  const open = async (title = 'Titre a') => {
    const b = btn(`Ajouter ${title} à une playlist`)!;
    b.focus();
    b.click();
    await render();
    return b;
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    window.confirm = vi.fn(() => true) as unknown as typeof window.confirm;
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    window.confirm = originalConfirm;
  });

  it('un bouton « Ajouter <titre> à une playlist » par piste ; les aria-label existants sont conservés', async () => {
    await setup();
    for (const t of lib) {
      expect(btn(`Ajouter ${t.title} à une playlist`)).not.toBeNull();
      expect(btn(`Lire ${t.title}`)).not.toBeNull();
      expect(btn(`Ajouter ${t.title} à la file`)).not.toBeNull();
      expect(btn(`Supprimer ${t.title}`)).not.toBeNull();
    }
    expect(btn('Ajouter Titre a à une playlist')!.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('ouvre un dialog natif (showModal) titré par aria-labelledby, avec le morceau visé', async () => {
    await setup();
    const d = pdialog();
    const showModal = vi.fn(() => d.setAttribute('open', ''));
    Object.defineProperty(d, 'showModal', { value: showModal, configurable: true });
    await open();
    expect(showModal).toHaveBeenCalledTimes(1);
    expect(isOpen()).toBe(true);
    const h2 = el.querySelector(`#${d.getAttribute('aria-labelledby')}`)!;
    expect(h2.tagName).toBe('H2');
    expect(h2.textContent!.trim()).toBe('Ajouter à une playlist');
    expect(d.textContent).toContain('Morceau : Titre a');
    expect(d.textContent).toContain('aucune playlist');
  });

  it('repli sur l’attribut open sans showModal', async () => {
    await setup();
    Object.defineProperty(pdialog(), 'showModal', { value: undefined, configurable: true });
    Object.defineProperty(pdialog(), 'close', { value: undefined, configurable: true });
    await open();
    expect(isOpen()).toBe(true);
    (pdialog().querySelector('button[aria-label="Fermer"]') as HTMLButtonElement).click();
    expect(isOpen()).toBe(false);
  });

  it('Fermer et Échap (cancel) ferment et rendent le focus au bouton d’origine', async () => {
    await setup();
    for (const close of [
      () => (pdialog().querySelector('button[aria-label="Fermer"]') as HTMLButtonElement).click(),
      () => pdialog().dispatchEvent(new Event('cancel', { cancelable: true })),
    ]) {
      const origin = await open('Titre b');
      (pdialog().querySelector('input') as HTMLInputElement).focus();
      close();
      await render();
      expect(isOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    }
  });

  it('liste les playlists ; « déjà présent » désactivé avec mention', async () => {
    await setup(pl('p1', 'Rock', ['a']), pl('p2', 'Jazz'));
    await open('Titre a');
    expect(choice('Rock').disabled).toBe(true);
    expect(choice('Rock').textContent).toContain('déjà présent');
    expect(choice('Jazz').disabled).toBe(false);
    expect(choice('Jazz').textContent).not.toContain('déjà présent');
  });

  it('ajoute à une playlist : message role status, puis fermeture automatique après 1,2 s et focus rendu', async () => {
    await setup(pl('p2', 'Jazz'));
    const origin = await open('Titre a');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    choice('Jazz').click();
    await renderFake();
    expect(svc().find('p2')!.tracks.map((t) => t.id)).toEqual(['a']);
    expect(result().textContent).toBe('« Titre a » ajouté à « Jazz ».');
    expect(choice('Jazz').disabled).toBe(true);
    vi.advanceTimersByTime(1100);
    expect(isOpen()).toBe(true);
    vi.advanceTimersByTime(200);
    await renderFake();
    expect(isOpen()).toBe(false);
    expect(document.activeElement).toBe(origin);
  });

  it('double clic sur une playlist : un seul ajout', async () => {
    await setup(pl('p2', 'Jazz'));
    await open('Titre a');
    const spy = vi.spyOn(svc(), 'addTrack');
    const b = choice('Jazz');
    b.click();
    b.click();
    await render();
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('« Nouvelle playlist » crée la playlist et y ajoute le morceau', async () => {
    await setup();
    await open('Titre b');
    const input = pdialog().querySelector('form.new-playlist input') as HTMLInputElement;
    const submit = pdialog().querySelector('form.new-playlist button[type="submit"]') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    input.value = 'Soirée';
    input.dispatchEvent(new Event('input'));
    await render();
    expect(submit.disabled).toBe(false);
    pdialog().querySelector('form.new-playlist')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await render();
    const p = svc().playlists()[0];
    expect(p.name).toBe('Soirée');
    expect(p.tracks.map((t) => t.id)).toEqual(['b']);
    expect(result().textContent).toBe('Playlist « Soirée » créée avec « Titre b ».');
  });

  it('nom déjà pris dans le mini-formulaire : erreur role alert, dialog ouvert', async () => {
    await setup(pl('p1', 'Rock'));
    await open('Titre b');
    const input = pdialog().querySelector('form.new-playlist input') as HTMLInputElement;
    input.value = 'ROCK';
    input.dispatchEvent(new Event('input'));
    await render();
    pdialog().querySelector('form.new-playlist')!.dispatchEvent(new Event('submit', { cancelable: true }));
    await render();
    expect(pdialog().querySelector('[role="alert"]')!.textContent).toContain('existe déjà');
    expect(isOpen()).toBe(true);
    expect(svc().playlists().length).toBe(1);
  });

  it('un nom de playlist contenant du HTML n’est jamais injecté', async () => {
    await setup(pl('p1', '<img src=x>'));
    await open();
    expect(pdialog().querySelector('img')).toBeNull();
    expect(choice('<img src=x>')).toBeDefined();
  });

  it('removeTrackEverywhere après une suppression réussie et sur 404, pas sur une autre erreur', async () => {
    await setup(pl('p1', 'Rock', ['a', 'b']));
    const spy = vi.spyOn(svc(), 'removeTrackEverywhere');
    btn('Supprimer Titre a')!.click();
    await render();
    expect(spy).toHaveBeenCalledWith('a');
    expect(svc().find('p1')!.tracks.map((t) => t.id)).toEqual(['b']);
    spy.mockClear();
    trackService.delete.mockReturnValue(throwError(() => ({ status: 500 })));
    btn('Supprimer Titre b')!.click();
    expect(spy).not.toHaveBeenCalled();
    trackService.delete.mockReturnValue(throwError(() => ({ status: 404 })));
    btn('Supprimer Titre b')!.click();
    await render();
    expect(spy).toHaveBeenCalledWith('b');
    expect(svc().find('p1')!.tracks).toEqual([]);
  });

  it('non-régression : la minuterie de fermeture d’un ajout précédent ferme le dialog rouvert pour un autre morceau', async () => {
    await setup(pl('p2', 'Jazz'));
    await open('Titre a');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    choice('Jazz').click();
    await renderFake();
    // L'utilisateur ferme tout de suite puis rouvre pour « Titre b »
    (pdialog().querySelector('button[aria-label="Fermer"]') as HTMLButtonElement).click();
    await renderFake();
    btn('Ajouter Titre b à une playlist')!.click();
    await renderFake();
    expect(isOpen()).toBe(true);
    vi.advanceTimersByTime(1300);
    await renderFake();
    expect(isOpen()).toBe(true);
  });

  it('non-régression : la minuterie de fermeture survit à la destruction du composant', async () => {
    await setup(pl('p2', 'Jazz'));
    await open('Titre a');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    choice('Jazz').click();
    await renderFake();
    const d = pdialog();
    const close = vi.spyOn(d, 'close');
    fixture.destroy();
    vi.advanceTimersByTime(1300);
    expect(close).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* UX1 — garde-fou : plus aucune dépendance à MatSnackBar              */
describe('garde-fou UX1 : MatSnackBar retiré du code de production', () => {
  it('aucun fichier source (hors spec) n’importe MatSnackBar ni @angular/material/snack-bar', async () => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const root = join(process.cwd(), 'src');
    const walk = (d: string): string[] =>
      readdirSync(d).flatMap((x) => {
        const p = join(d, x);
        return statSync(p).isDirectory() ? walk(p) : [p];
      });
    const offenders = walk(root)
      .filter((p) => /\.(ts|html)$/.test(p) && !p.endsWith('.spec.ts'))
      .filter((p) => /MatSnackBar|snack-bar/.test(readFileSync(p, 'utf8')))
      .map((p) => relative(root, p));
    expect(offenders).toEqual([]);
  });
});


/* ------------------------------------------------------------------ */
/* UX2 — bibliothèque mobile : liste et panneau d’actions              */
/* ------------------------------------------------------------------ */

describe('TracksPageComponent (UX2 mobile)', () => {
  let fixture: ComponentFixture<TracksPageComponent>;
  let el: HTMLElement;
  let isMobile: ReturnType<typeof signal<boolean>>;
  let lib: Track[];
  let trackService: { list: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn>; upload: ReturnType<typeof vi.fn> };
  let player: {
    currentTrack: ReturnType<typeof signal<Track | null>>;
    isPlaying: ReturnType<typeof signal<boolean>>;
    shuffle: ReturnType<typeof signal<boolean>>;
    playTrack: ReturnType<typeof vi.fn>;
    enqueue: ReturnType<typeof vi.fn>;
    removeFromQueue: ReturnType<typeof vi.fn>;
  };
  let confirmMock: ReturnType<typeof vi.fn>;
  const originalConfirm = window.confirm;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise<void>((r) => setTimeout(r, 0));
    fixture.detectChanges();
  };
  const sheet = () => el.querySelector('dialog.action-sheet') as HTMLDialogElement;
  const sheetOpen = () => sheet().hasAttribute('open');
  const more = (title: string) => el.querySelector(`button[aria-label="Actions pour ${title}"]`) as HTMLButtonElement | null;
  const sheetBtn = (text: string) =>
    Array.from(sheet().querySelectorAll('button')).find((b) => b.textContent!.trim().startsWith(text)) as HTMLButtonElement;
  const rows = () => Array.from(el.querySelectorAll('ul.track-list > li')) as HTMLLIElement[];
  const openSheet = async (title: string) => {
    const b = more(title)!;
    b.focus();
    b.click();
    await render();
    return b;
  };

  const setup = async (opts: { mobile?: boolean; items?: Track[] } = {}) => {
    isMobile = signal(opts.mobile ?? true);
    lib = opts.items ?? [mk('a'), mk('b'), mk('c')];
    trackService = {
      list: vi.fn(() => of({ items: lib, page: 1, limit: 20, total: lib.length, pages: 1 })),
      delete: vi.fn((id: string) => {
        lib = lib.filter((x) => x.id !== id);
        return of(undefined);
      }),
      upload: vi.fn(),
    };
    player = {
      currentTrack: signal<Track | null>(null),
      isPlaying: signal(false),
      shuffle: signal(false),
      playTrack: vi.fn(),
      enqueue: vi.fn(),
      removeFromQueue: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [TracksPageComponent],
      providers: [
        { provide: TrackService, useValue: trackService },
        { provide: PlayerService, useValue: player },
        { provide: NotificationService, useValue: { show: vi.fn() } },
        { provide: RECORD_STORE, useValue: new InMemoryRecordStore() },
        { provide: AuthService, useValue: { currentUser: signal<User | null>({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '' }) } },
        { provide: BreakpointService, useValue: { isMobile } },
      ],
    });
    fixture = TestBed.createComponent(TracksPageComponent);
    el = fixture.nativeElement;
    await render();
    await render();
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    confirmMock = vi.fn(() => true);
    window.confirm = confirmMock as unknown as typeof window.confirm;
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    window.confirm = originalConfirm;
  });

  describe('liste', () => {
    it('mobile : liste ul/li (pas de tableau), une ligne par piste', async () => {
      await setup();
      expect(el.querySelector('table')).toBeNull();
      expect(rows().length).toBe(3);
      expect(el.querySelector('ul.track-list')!.getAttribute('aria-label')?.trim()).toBeTruthy();
      expect(rows().map((r) => r.querySelector('.track-title')!.textContent!.trim())).toEqual(['Titre a', 'Titre b', 'Titre c']);
    });

    it('bureau : le tableau d’origine est toujours rendu, sans liste mobile', async () => {
      await setup({ mobile: false });
      expect(el.querySelector('table.tracks-table')).not.toBeNull();
      expect(el.querySelector('ul.track-list')).toBeNull();
      expect(more('Titre a')).toBeNull();
      expect(el.querySelector('button[aria-label="Lire Titre a"]')).not.toBeNull();
    });

    it('bascule bureau → mobile en direct', async () => {
      await setup({ mobile: false });
      isMobile.set(true);
      await render();
      expect(el.querySelector('table')).toBeNull();
      expect(rows().length).toBe(3);
    });

    it('aria-current="true" sur la piste en cours et elle seule', async () => {
      await setup();
      expect(rows().some((r) => r.hasAttribute('aria-current'))).toBe(false);
      player.currentTrack.set(lib[1]);
      await render();
      expect(rows().map((r) => r.getAttribute('aria-current'))).toEqual([null, 'true', null]);
      expect(rows()[1].classList.contains('active')).toBe(true);
    });

    it('bouton « Actions pour <titre> » par piste, type button, aria-haspopup="dialog", icône décorative', async () => {
      await setup();
      for (const t of lib) {
        const b = more(t.title)!;
        expect(b, t.title).not.toBeNull();
        expect(b.getAttribute('type')).toBe('button');
        expect(b.getAttribute('aria-haspopup')).toBe('dialog');
        expect(b.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
      }
    });
  });

  describe('panneau d’actions', () => {
    it('fermé au départ ; « ⋯ » ouvre le dialog (showModal) titré par le h2 du morceau', async () => {
      await setup();
      expect(sheetOpen()).toBe(false);
      const showModal = vi.fn(() => sheet().setAttribute('open', ''));
      Object.defineProperty(sheet(), 'showModal', { value: showModal, configurable: true });
      await openSheet('Titre b');
      expect(showModal).toHaveBeenCalledTimes(1);
      expect(sheetOpen()).toBe(true);
      const id = sheet().getAttribute('aria-labelledby')!;
      const h2 = el.querySelector(`#${id}`)!;
      expect(h2.tagName).toBe('H2');
      expect(sheet().contains(h2)).toBe(true);
      expect(h2.textContent!.trim()).toBe('Titre b');
    });

    it('repli sur l’attribut open sans showModal/close', async () => {
      await setup();
      Object.defineProperty(sheet(), 'showModal', { value: undefined, configurable: true });
      Object.defineProperty(sheet(), 'close', { value: undefined, configurable: true });
      await openSheet('Titre a');
      expect(sheetOpen()).toBe(true);
      sheetBtn('Annuler').click();
      await render();
      expect(sheetOpen()).toBe(false);
    });

    it('actions : Lire maintenant, Ajouter à la file, Ajouter à une playlist, Supprimer, Annuler ; aria-label existants conservés', async () => {
      await setup();
      await openSheet('Titre a');
      const q = (l: string) => sheet().querySelector(`button[aria-label="${l}"]`) as HTMLButtonElement | null;
      expect(q('Lire Titre a')!.textContent).toContain('Lire maintenant');
      expect(q('Ajouter Titre a à la file')!.textContent).toContain('Ajouter à la file');
      expect(q('Ajouter Titre a à une playlist')!.textContent).toContain('Ajouter à une playlist');
      expect(q('Supprimer Titre a')!.textContent).toContain('Supprimer');
      expect(sheetBtn('Annuler')).toBeDefined();
      for (const b of Array.from(sheet().querySelectorAll('button'))) expect(b.getAttribute('type')).toBe('button');
    });

    it('Lire maintenant → playTrack(piste), panneau fermé, focus rendu au « ⋯ »', async () => {
      await setup();
      const origin = await openSheet('Titre b');
      sheetBtn('Lire maintenant').focus();
      sheetBtn('Lire maintenant').click();
      await render();
      expect(player.playTrack).toHaveBeenCalledWith(lib[1]);
      expect(sheetOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('Ajouter à la file → enqueue(piste), panneau fermé, focus rendu au « ⋯ »', async () => {
      await setup();
      const origin = await openSheet('Titre c');
      sheetBtn('Ajouter à la file').click();
      await render();
      expect(player.enqueue).toHaveBeenCalledWith(lib[2]);
      expect(player.playTrack).not.toHaveBeenCalled();
      expect(sheetOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('Ajouter à une playlist → panneau fermé, fenêtre playlist ouverte pour cette piste ; à sa fermeture, focus au « ⋯ »', async () => {
      await setup();
      const origin = await openSheet('Titre b');
      sheetBtn('Ajouter à une playlist').click();
      await render();
      expect(sheetOpen()).toBe(false);
      const pd = el.querySelector('dialog.playlist-dialog') as HTMLDialogElement;
      expect(pd.hasAttribute('open')).toBe(true);
      expect(pd.textContent).toContain('Morceau : Titre b');
      (pd.querySelector('button[aria-label="Fermer"]') as HTMLButtonElement).click();
      await render();
      expect(pd.hasAttribute('open')).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('Annuler ferme sans action et rend le focus au « ⋯ »', async () => {
      await setup();
      const origin = await openSheet('Titre a');
      sheetBtn('Annuler').click();
      await render();
      expect(sheetOpen()).toBe(false);
      expect(player.playTrack).not.toHaveBeenCalled();
      expect(trackService.delete).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(origin);
    });

    it('Échap (événement cancel) : preventDefault, fermeture, focus rendu au « ⋯ »', async () => {
      await setup();
      const origin = await openSheet('Titre a');
      const e = new Event('cancel', { cancelable: true });
      sheet().dispatchEvent(e);
      await render();
      expect(e.defaultPrevented).toBe(true);
      expect(sheetOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('clic sur le fond (le dialog lui-même) ferme ; clic dans le contenu ne ferme pas', async () => {
      await setup();
      const origin = await openSheet('Titre a');
      (sheet().querySelector('h2') as HTMLElement).dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await render();
      expect(sheetOpen()).toBe(true);
      sheet().dispatchEvent(new MouseEvent('click', { bubbles: true }));
      await render();
      expect(sheetOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('Supprimer : confirmation, suppression, panneau fermé, focus au « ⋯ » suivant', async () => {
      await setup();
      await openSheet('Titre a');
      sheetBtn('Supprimer').click();
      await render();
      expect(confirmMock).toHaveBeenCalledWith('Supprimer définitivement "Titre a" ?');
      expect(trackService.delete).toHaveBeenCalledWith('a');
      expect(player.removeFromQueue).toHaveBeenCalledWith('a');
      expect(sheetOpen()).toBe(false);
      expect(rows().length).toBe(2);
      expect(document.activeElement).toBe(more('Titre b'));
    });

    it('Supprimer le dernier de la liste : focus au « ⋯ » précédent (devenu dernier)', async () => {
      await setup();
      await openSheet('Titre c');
      sheetBtn('Supprimer').click();
      await render();
      expect(trackService.delete).toHaveBeenCalledWith('c');
      expect(document.activeElement).toBe(more('Titre b'));
    });

    it('Supprimer annulé : rien n’est supprimé, focus rendu au « ⋯ » d’origine', async () => {
      await setup();
      confirmMock.mockReturnValue(false);
      const origin = await openSheet('Titre b');
      sheetBtn('Supprimer').click();
      await render();
      expect(trackService.delete).not.toHaveBeenCalled();
      expect(sheetOpen()).toBe(false);
      expect(document.activeElement).toBe(origin);
    });

    it('le panneau fait partie de l’hôte du composant (retiré avec lui lors d’un changement de page)', async () => {
      await setup();
      await openSheet('Titre a');
      expect(el.contains(sheet())).toBe(true);
      expect(sheet().parentElement!.closest('dialog')).toBeNull();
    });

    it('non-régression : supprimer l’unique morceau laisse le focus sur <body> (aucune cible de repli)', async () => {
      await setup({ items: [mk('a')] });
      await openSheet('Titre a');
      sheetBtn('Supprimer').click();
      await render();
      await render();
      expect(trackService.delete).toHaveBeenCalledWith('a');
      expect(el.querySelector('.empty-state')).not.toBeNull();
      expect(document.activeElement).not.toBe(document.body);
      expect(el.contains(document.activeElement)).toBe(true);
    });

    it('non-régression : après un échec de suppression (500), un « Actualiser » ultérieur vole le focus vers un « ⋯ »', async () => {
      await setup();
      const pending = new Subject<void>();
      trackService.delete.mockReturnValue(pending);
      await openSheet('Titre b');
      sheetBtn('Supprimer').click();
      await render();
      pending.error({ status: 500 });
      await render();
      const refresh = Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === 'Actualiser') as HTMLButtonElement;
      refresh.focus();
      refresh.click();
      await render();
      expect(document.activeElement).toBe(refresh);
    });

    it('non-régression : le panneau reste ouvert (modal) quand l’affichage repasse en bureau, alors que son bouton d’origine a disparu', async () => {
      await setup();
      await openSheet('Titre a');
      isMobile.set(false);
      await render();
      expect(sheetOpen()).toBe(false);
    });
  });
});
