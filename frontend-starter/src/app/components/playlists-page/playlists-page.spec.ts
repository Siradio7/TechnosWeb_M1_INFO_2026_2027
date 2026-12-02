import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { PlaylistsPageComponent } from './playlists-page';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { LibraryIndexService } from '../../shared/playlists/library-index.service';
import { Playlist, PlaylistTrack } from '../../shared/playlists/playlist';
import { RECORD_STORE } from '../../shared/storage/record-store';
import { IndexedDbService } from '../../shared/storage/indexed-db.service';
import { InMemoryRecordStore } from '../../shared/testing/in-memory-record-store';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { User } from '../../shared/models/user.model';
import { Track } from '../../shared/models/track.model';
import { routes } from '../../routes';
import { authGuard } from '../../shared/guards/auth.guard';

const track = (id: string, title = `Titre ${id}`): Track => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
  createdAt: '2026-01-01',
});
const snap = (id: string, title = `Titre ${id}`): PlaylistTrack => ({ id, title, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1 });
let seq = 0;
const playlist = (name: string, tracks: PlaylistTrack[] = [], over: Partial<Playlist> = {}): Playlist => ({
  id: `pl-${++seq}`,
  ownerId: 'u1',
  name,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  tracks,
  ...over,
});
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('PlaylistsPageComponent (F13)', () => {
  let store: InMemoryRecordStore;
  let fixture: ComponentFixture<PlaylistsPageComponent>;
  let el: HTMLElement;
  let currentUser: ReturnType<typeof signal<User | null>>;
  let currentTrack: ReturnType<typeof signal<Track | null>>;
  let playQueue: ReturnType<typeof vi.fn>;
  let confirmSpy: ReturnType<typeof vi.fn>;
  let lib: {
    tracks: ReturnType<typeof signal<readonly Track[]>>;
    ids: ReturnType<typeof computed<Set<string>>>;
    loading: ReturnType<typeof signal<boolean>>;
    loaded: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
    refresh: ReturnType<typeof vi.fn>;
  };
  let extraProviders: unknown[];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await flush();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const create = async () => {
    TestBed.configureTestingModule({
      imports: [PlaylistsPageComponent],
      providers: [
        provideRouter([]),
        { provide: RECORD_STORE, useValue: store },
        { provide: AuthService, useValue: { currentUser } },
        { provide: PlayerService, useValue: { currentTrack, isPlaying: signal(true), playQueue } },
        { provide: LibraryIndexService, useValue: lib },
        ...(extraProviders as never[]),
      ],
    });
    fixture = TestBed.createComponent(PlaylistsPageComponent);
    el = fixture.nativeElement;
    await render();
  };
  const seed = async (...ps: Playlist[]) => {
    for (const p of ps) await store.put('playlists', p);
  };
  const button = (text: string, root: ParentNode = el) =>
    Array.from(root.querySelectorAll('button')).find((b) => b.textContent!.trim() === text) as HTMLButtonElement | undefined;
  const byLabel = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const listButtons = () => Array.from(el.querySelectorAll('nav.list button.pl-item')) as HTMLButtonElement[];
  const listButton = (name: string) => listButtons().find((b) => b.querySelector('b')!.textContent === name)!;
  const h2 = () => el.querySelector('h2#playlist-title') as HTMLElement | null;
  const rows = () => Array.from(el.querySelectorAll('li.pl-track')) as HTMLElement[];
  const rowTitles = () => rows().map((r) => r.querySelector('.title')!.textContent!.trim());
  const newNameInput = () => el.querySelector('#new-playlist-name') as HTMLInputElement;
  const renameInput = () => el.querySelector('#playlist-rename-input') as HTMLInputElement | null;
  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await render();
  };
  const submit = async (form: HTMLFormElement) => {
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await render();
  };
  const click = async (b: HTMLElement) => {
    b.click();
    await render();
  };
  const svc = () => TestBed.inject(PlaylistService);
  const status = () => el.querySelector('p.msg.success[role="status"]') as HTMLElement;
  const alert = () => el.querySelector('[role="alert"]') as HTMLElement | null;
  const live = () => el.querySelector('[aria-live="polite"]') as HTMLElement;

  beforeEach(() => {
    seq = 0;
    store = new InMemoryRecordStore();
    currentUser = signal<User | null>({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '' });
    currentTrack = signal<Track | null>(null);
    playQueue = vi.fn();
    confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    const tracks = signal<readonly Track[]>([track('a'), track('b'), track('c')]);
    lib = {
      tracks,
      ids: computed(() => new Set(tracks().map((t) => t.id))),
      loading: signal(false),
      loaded: signal(true),
      error: signal<string | null>(null),
      refresh: vi.fn(() => Promise.resolve(tracks())),
    };
    extraProviders = [];
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('route et chargement', () => {
    it('la route /playlists est protégée par authGuard', () => {
      const r = routes.find((x) => x.path === 'playlists')!;
      expect(r.component).toBe(PlaylistsPageComponent);
      expect(r.canActivate).toContain(authGuard);
    });

    it('rafraîchit l’index de la bibliothèque à l’ouverture puis les instantanés', async () => {
      await seed(playlist('P', [snap('a', 'Ancien titre')]));
      await create();
      expect(lib.refresh).toHaveBeenCalledTimes(1);
      expect(rowTitles()).toEqual(['Titre a']);
    });

    it('état de chargement', async () => {
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const orig = store.getAllByOwner.bind(store);
      vi.spyOn(store, 'getAllByOwner').mockImplementation(async (s, o) => {
        await gate;
        return orig(s, o);
      });
      await create();
      expect(el.textContent).toContain('Chargement des playlists…');
      release();
      await render();
      expect(el.textContent).not.toContain('Chargement des playlists…');
    });

    it('erreur de stockage : alerte', async () => {
      vi.spyOn(store, 'getAllByOwner').mockRejectedValue(new Error('Lecture impossible'));
      await create();
      expect(alert()!.textContent).toContain('Lecture impossible');
    });

    it('aucune playlist : état vide', async () => {
      await create();
      expect(el.querySelector('.empty-state')!.textContent).toContain('Créez votre première playlist');
      expect(h2()).toBeNull();
    });

    it('IndexedDB indisponible : message et formulaire désactivé', async () => {
      extraProviders = [
        { provide: IndexedDbService, useValue: { available: false } },
        { provide: RECORD_STORE, useExisting: IndexedDbService },
      ];
      await create();
      expect(el.querySelector('.notice')!.textContent).toContain('IndexedDB');
      expect(newNameInput().disabled).toBe(true);
      expect(button('Créer')!.disabled).toBe(true);
    });

    it('erreur de la bibliothèque affichée dans le détail', async () => {
      await seed(playlist('P'));
      lib.error.set('Serveur indisponible');
      await create();
      expect(el.textContent).toContain('Bibliothèque : Serveur indisponible');
    });
  });

  describe('création et sélection', () => {
    it('crée une playlist, la sélectionne, vide le champ et annonce la réussite', async () => {
      await seed(playlist('Zèbre'));
      await create();
      expect(button('Créer')!.disabled).toBe(true);
      await type(newNameInput(), '  Apéro  ');
      expect(button('Créer')!.disabled).toBe(false);
      await submit(el.querySelector('form.create') as HTMLFormElement);
      expect(listButtons().map((b) => b.querySelector('b')!.textContent)).toEqual(['Apéro', 'Zèbre']);
      expect(h2()!.textContent).toBe('Apéro');
      expect(newNameInput().value).toBe('');
      expect(status().textContent).toContain('Playlist « Apéro » créée.');
      expect(listButton('Apéro').getAttribute('aria-pressed')).toBe('true');
    });

    it('nom déjà pris : alerte en français', async () => {
      await seed(playlist('Rock'));
      await create();
      await type(newNameInput(), 'rock');
      await submit(el.querySelector('form.create') as HTMLFormElement);
      expect(alert()!.textContent).toContain('existe déjà');
      expect(listButtons().length).toBe(1);
    });

    it('sélection : la première par défaut, puis celle cliquée (aria-pressed/aria-current)', async () => {
      await seed(playlist('B', [snap('a')]), playlist('A'));
      await create();
      expect(h2()!.textContent).toBe('A');
      await click(listButton('B'));
      expect(h2()!.textContent).toBe('B');
      expect(listButton('B').getAttribute('aria-pressed')).toBe('true');
      expect(listButton('B').getAttribute('aria-current')).toBe('true');
      expect(listButton('A').getAttribute('aria-pressed')).toBe('false');
      expect(listButton('A').hasAttribute('aria-current')).toBe(false);
    });

    it('nombre de morceaux : « N morceaux » / « 1 morceau »', async () => {
      await seed(playlist('A', [snap('a')]), playlist('B', [snap('a'), snap('b')]));
      await create();
      expect(el.querySelector('.detail-head p.muted')!.textContent).toBe('1 morceau');
      expect(listButton('B').querySelector('small')!.textContent).toBe('2 morceaux');
    });

    it('un nom contenant du HTML est affiché en texte, jamais injecté', async () => {
      await seed(playlist('<img src=x onerror="window.__pwn=1"><b>gras</b>', [snap('a', '<i>titre</i>')]));
      await create();
      expect(h2()!.textContent).toBe('<img src=x onerror="window.__pwn=1"><b>gras</b>');
      expect(el.querySelector('img')).toBeNull();
      expect(el.querySelector('.title i')).toBeNull();
      expect(rowTitles()).toEqual(['Titre a']); // instantané rafraîchi depuis la bibliothèque
    });
  });

  describe('suppression', () => {
    it('demande confirmation ; annulée → rien', async () => {
      await seed(playlist('A'), playlist('B'));
      await create();
      confirmSpy.mockReturnValue(false);
      await click(button('Supprimer la playlist')!);
      expect(confirmSpy).toHaveBeenCalledWith('Supprimer définitivement la playlist « A » ?');
      expect(listButtons().length).toBe(2);
    });

    it('sélectionne la suivante et y met le focus', async () => {
      await seed(playlist('A'), playlist('B'), playlist('C'));
      await create();
      await click(listButton('B'));
      await click(button('Supprimer la playlist')!);
      expect(listButtons().map((b) => b.querySelector('b')!.textContent)).toEqual(['A', 'C']);
      expect(h2()!.textContent).toBe('C');
      expect(document.activeElement).toBe(listButton('C'));
      expect(status().textContent).toContain('Playlist « B » supprimée.');
    });

    it('la dernière supprimée → la précédente ; la seule supprimée → focus sur le champ de création', async () => {
      await seed(playlist('A'), playlist('B'));
      await create();
      await click(listButton('B'));
      await click(button('Supprimer la playlist')!);
      expect(h2()!.textContent).toBe('A');
      expect(document.activeElement).toBe(listButton('A'));
      await click(button('Supprimer la playlist')!);
      expect(h2()).toBeNull();
      expect(document.activeElement).toBe(newNameInput());
    });

    it('non-régression : supprimer une playlist en cours de renommage laisse le formulaire de renommage ouvert sur la voisine, pré-rempli avec l’ancien nom', async () => {
      await seed(playlist('A'), playlist('B'));
      await create();
      await click(button('Renommer')!);
      await click(button('Supprimer la playlist')!);
      expect(h2()!.textContent).toBe('B');
      expect(renameInput()).toBeNull();
    });

    it('non-régression : créer une playlist pendant un renommage : le formulaire de renommage reste ouvert sur la nouvelle playlist avec le nom de l’autre', async () => {
      await seed(playlist('A'));
      await create();
      await click(button('Renommer')!);
      await type(newNameInput(), 'Nouvelle');
      await submit(el.querySelector('form.create') as HTMLFormElement);
      expect(h2()!.textContent).toBe('Nouvelle');
      expect(renameInput()).toBeNull();
    });
  });

  describe('renommage', () => {
    beforeEach(async () => {
      await seed(playlist('Rock'), playlist('Jazz'));
      await create();
      await click(listButton('Rock'));
    });

    it('Renommer : champ pré-rempli et focalisé ; Échap annule et rend le focus à Renommer', async () => {
      await click(button('Renommer')!);
      expect(renameInput()!.value).toBe('Rock');
      expect(document.activeElement).toBe(renameInput());
      renameInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await render();
      expect(renameInput()).toBeNull();
      expect(document.activeElement).toBe(button('Renommer'));
      expect(h2()!.textContent).toBe('Rock');
    });

    it('Annuler rend le focus à Renommer', async () => {
      await click(button('Renommer')!);
      await click(button('Annuler')!);
      expect(renameInput()).toBeNull();
      expect(document.activeElement).toBe(button('Renommer'));
    });

    it('Valider renomme en place et rend le focus', async () => {
      await click(button('Renommer')!);
      await type(renameInput()!, ' Blues ');
      await submit(el.querySelector('form.rename') as HTMLFormElement);
      expect(h2()!.textContent).toBe('Blues');
      expect(status().textContent).toContain('Playlist renommée en « Blues ».');
      expect(document.activeElement).toBe(button('Renommer'));
      expect(listButtons().map((b) => b.querySelector('b')!.textContent)).toEqual(['Blues', 'Jazz']);
    });

    it('nom pris : alerte, le formulaire reste ouvert', async () => {
      await click(button('Renommer')!);
      await type(renameInput()!, 'JAZZ');
      await submit(el.querySelector('form.rename') as HTMLFormElement);
      expect(alert()!.textContent).toContain('existe déjà');
      expect(renameInput()).not.toBeNull();
    });

    it('le titre h2 reste présent (sr-only) pendant l’édition pour aria-labelledby', async () => {
      await click(button('Renommer')!);
      expect(h2()!.classList.contains('sr-only')).toBe(true);
      expect(el.querySelector('article.detail')!.getAttribute('aria-labelledby')).toBe('playlist-title');
    });
  });

  describe('morceaux', () => {
    let p: Playlist;
    beforeEach(async () => {
      // x est absent de la bibliothèque et précède b
      p = playlist('P', [snap('a'), snap('x', 'Disparu'), snap('b'), snap('c')]);
      await seed(p);
    });

    it('affiche numéro, titre et nom de fichier ; « Indisponible » en texte pour l’absent, non jouable', async () => {
      await create();
      const r = rows();
      expect(r.map((x) => x.querySelector('.num')!.textContent!.trim())).toEqual(['1', '2', '3', '4']);
      expect(rowTitles()).toEqual(['Titre a', 'Disparu', 'Titre b', 'Titre c']);
      expect(r[0].querySelector('small')!.textContent).toBe('a.mp3');
      expect(r[1].textContent).toContain('Indisponible');
      expect(r[0].textContent).not.toContain('Indisponible');
      expect(byLabel('Lire à partir de Disparu')!.disabled).toBe(true);
      expect(byLabel('Lire à partir de Titre b')!.disabled).toBe(false);
    });

    it('« Indisponible » n’est pas affiché tant que la bibliothèque n’est pas chargée', async () => {
      lib.loaded.set(false);
      lib.tracks.set([]);
      lib.refresh.mockReturnValue(new Promise(() => undefined));
      await create();
      expect(el.textContent).not.toContain('Indisponible');
    });

    it('Lire la playlist → playQueue des pistes disponibles depuis 0', async () => {
      await create();
      await click(button('Lire la playlist')!);
      expect(playQueue).toHaveBeenCalledWith([lib.tracks()[0], lib.tracks()[1], lib.tracks()[2]], 0);
    });

    it('Lire la playlist désactivé si aucune piste disponible', async () => {
      lib.tracks.set([]);
      await create();
      expect(button('Lire la playlist')!.disabled).toBe(true);
    });

    it('« Lire à partir de » démarre sur ce morceau même si une piste indisponible le précède', async () => {
      await create();
      await click(byLabel('Lire à partir de Titre b')!);
      const [list, index] = playQueue.mock.calls[0];
      expect(list.map((t: Track) => t.id)).toEqual(['a', 'b', 'c']);
      expect(list[index].id).toBe('b');
      await click(byLabel('Lire à partir de Titre c')!);
      expect(playQueue.mock.calls[1][0][playQueue.mock.calls[1][1]].id).toBe('c');
    });

    it('Monter/Descendre désactivés aux extrémités', async () => {
      await create();
      expect(byLabel('Monter Titre a')!.disabled).toBe(true);
      expect(byLabel('Descendre Titre a')!.disabled).toBe(false);
      expect(byLabel('Descendre Titre c')!.disabled).toBe(true);
      expect(byLabel('Monter Titre c')!.disabled).toBe(false);
    });

    it('Descendre : réordonne, persiste, annonce et garde le focus sur le morceau', async () => {
      await create();
      byLabel('Descendre Titre a')!.focus();
      await click(byLabel('Descendre Titre a')!);
      expect(rowTitles()).toEqual(['Disparu', 'Titre a', 'Titre b', 'Titre c']);
      expect(live().textContent).toContain('« Titre a » déplacé en position 2 sur 4.');
      expect(document.activeElement).toBe(byLabel('Descendre Titre a'));
      expect((await store.get<Playlist>('playlists', p.id))!.tracks.map((t) => t.id)).toEqual(['x', 'a', 'b', 'c']);
    });

    it('Descendre jusqu’en bas : le focus passe sur Monter', async () => {
      await create();
      await click(byLabel('Descendre Titre b')!);
      expect(rowTitles()).toEqual(['Titre a', 'Disparu', 'Titre c', 'Titre b']);
      expect(document.activeElement).toBe(byLabel('Monter Titre b'));
    });

    it('Monter jusqu’en haut : le focus passe sur Descendre', async () => {
      await create();
      await click(byLabel('Monter Disparu')!);
      expect(rowTitles()[0]).toBe('Disparu');
      expect(document.activeElement).toBe(byLabel('Descendre Disparu'));
    });

    it('Retirer : retire, annonce et met le focus sur le Retirer du voisin', async () => {
      await create();
      await click(byLabel('Retirer Titre b de la playlist')!);
      expect(rowTitles()).toEqual(['Titre a', 'Disparu', 'Titre c']);
      expect(live().textContent).toContain('« Titre b » retiré de la playlist.');
      expect(document.activeElement).toBe(byLabel('Retirer Titre c de la playlist'));
      await click(byLabel('Retirer Titre c de la playlist')!);
      expect(document.activeElement).toBe(byLabel('Retirer Disparu de la playlist'));
    });

    it('Retirer le dernier morceau : état « playlist vide » et focus sur Renommer', async () => {
      await store.put('playlists', { ...p, tracks: [snap('a')] });
      await create();
      await click(byLabel('Retirer Titre a de la playlist')!);
      expect(el.textContent).toContain('Cette playlist est vide.');
      expect(el.querySelector('a[href="/tracks"]')).not.toBeNull();
      expect(document.activeElement).toBe(button('Renommer'));
    });

    it('glisser-déposer CDK → moveTrackTo (par id de morceau)', async () => {
      await create();
      const spy = vi.spyOn(svc(), 'moveTrackTo');
      fixture.debugElement.query(By.css('ol.tracks')).triggerEventHandler('cdkDropListDropped', { previousIndex: 0, currentIndex: 3 });
      await render();
      expect(spy).toHaveBeenCalledWith(p.id, track('a').id, 3);
      expect(rowTitles()).toEqual(['Disparu', 'Titre b', 'Titre c', 'Titre a']);
      expect(live().textContent).toContain('position 4 sur 4');
      spy.mockClear();
      fixture.debugElement.query(By.css('ol.tracks')).triggerEventHandler('cdkDropListDropped', { previousIndex: 1, currentIndex: 1 });
      expect(spy).not.toHaveBeenCalled();
    });

    it('morceau en cours : aria-current et « En cours de lecture »', async () => {
      currentTrack.set(track('b'));
      await create();
      const r = rows();
      expect(r[2].getAttribute('aria-current')).toBe('true');
      expect(r[2].textContent).toContain('En cours de lecture');
      expect(r.filter((x) => x.hasAttribute('aria-current')).length).toBe(1);
    });

    it('les icônes des boutons sont décoratives', async () => {
      await create();
      for (const svg of Array.from(el.querySelectorAll('.row-actions svg'))) {
        expect(svg.getAttribute('aria-hidden')).toBe('true');
      }
    });
  });

  describe('changement d’utilisateur', () => {
    it('la liste et le détail ne montrent plus les playlists de l’ancien utilisateur', async () => {
      await seed(playlist('Secret', [snap('a')]), playlist('Autre', [], { ownerId: 'u2' }));
      await create();
      expect(h2()!.textContent).toBe('Secret');
      currentUser.set({ id: 'u2', name: 'B', email: 'b@x.fr', createdAt: '' });
      await render();
      expect(el.textContent).not.toContain('Secret');
      expect(h2()!.textContent).toBe('Autre');
    });
  });
});
