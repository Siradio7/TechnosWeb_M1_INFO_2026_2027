import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { PlaylistService } from './playlist.service';
import { PLAYLIST_TRACKS_MAX, Playlist, PlaylistTrack } from './playlist';
import { RECORD_STORE, RecordStore, StoreName } from '../storage/record-store';
import { InMemoryRecordStore } from '../testing/in-memory-record-store';
import { IndexedDbService } from '../storage/indexed-db.service';
import { AuthService } from '../services/auth.service';
import { User } from '../models/user.model';
import { Track } from '../models/track.model';

const user = (id: string): User => ({ id, name: id, email: `${id}@x.fr`, createdAt: '2026-01-01' });
const track = (id: string, title = `Titre ${id}`): Track => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
  createdAt: '2026-01-01',
});
const snap = (id: string, title = `Titre ${id}`): PlaylistTrack => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
});
const playlist = (over: Partial<Playlist> = {}): Playlist => ({
  id: 'id-' + Math.random().toString(36).slice(2),
  ownerId: 'u1',
  name: 'Playlist',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  tracks: [],
  ...over,
});
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

/** Dépôt dont chaque opération attend une libération manuelle. */
class DeferredStore implements RecordStore {
  readonly inner = new InMemoryRecordStore();
  readonly pending: { op: string; release: () => void }[] = [];
  private gate<T>(op: string, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({ op, release: () => fn().then(resolve, reject) });
    });
  }
  getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]> {
    return this.gate(`getAll:${ownerId}`, () => this.inner.getAllByOwner<T>(store, ownerId));
  }
  get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return this.inner.get<T>(store, id);
  }
  put<T>(store: StoreName, value: T): Promise<void> {
    return this.gate('put', () => this.inner.put(store, value));
  }
  delete(store: StoreName, id: string): Promise<void> {
    return this.gate('delete', () => this.inner.delete(store, id));
  }
  release(op: string): void {
    const i = this.pending.findIndex((p) => p.op === op);
    if (i < 0) throw new Error(`aucune opération ${op} en attente`);
    this.pending.splice(i, 1)[0].release();
  }
}

/** Comme IndexedDB : la lecture voit l'état au moment de l'appel (transaction ouverte avant l'écriture). */
class SnapshotReadStore extends DeferredStore {
  override getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]> {
    const snapshot = this.inner.getAllByOwner<T>(store, ownerId);
    return new Promise<T[]>((resolve, reject) => {
      this.pending.push({ op: `getAll:${ownerId}`, release: () => snapshot.then(resolve, reject) });
    });
  }
}

describe('PlaylistService (F13)', () => {
  let store: InMemoryRecordStore;
  let currentUser: ReturnType<typeof signal<User | null>>;

  function setup(recordStore: RecordStore = store): PlaylistService {
    TestBed.configureTestingModule({
      providers: [
        { provide: RECORD_STORE, useValue: recordStore },
        { provide: AuthService, useValue: { currentUser } },
      ],
    });
    return TestBed.inject(PlaylistService);
  }
  const settle = async () => {
    TestBed.tick();
    await flush();
    TestBed.tick();
    await flush();
  };
  const names = (s: PlaylistService) => s.playlists().map((p) => p.name);
  const seed = async (...ps: Playlist[]) => {
    for (const p of ps) await store.put('playlists', p);
  };

  beforeEach(() => {
    store = new InMemoryRecordStore();
    currentUser = signal<User | null>(user('u1'));
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('chargement', () => {
    it('charge les playlists du propriétaire, triées sans tenir compte de la casse ni des accents', async () => {
      await seed(
        playlist({ name: 'zèbre' }),
        playlist({ name: 'Été' }),
        playlist({ name: 'abc' }),
        playlist({ name: 'Ecole' }),
        playlist({ name: 'autre', ownerId: 'u2' }),
      );
      const s = setup();
      await settle();
      expect(names(s)).toEqual(['abc', 'Ecole', 'Été', 'zèbre']);
      expect(s.loading()).toBe(false);
      expect(s.error()).toBeNull();
    });

    it('ignore les enregistrements invalides', async () => {
      await seed(playlist({ name: 'ok' }), playlist({ name: '' }));
      await store.put('playlists', { id: 'bad', ownerId: 'u1' });
      const s = setup();
      await settle();
      expect(names(s)).toEqual(['ok']);
    });

    it('loading vaut true pendant le chargement', async () => {
      const d = new DeferredStore();
      const s = setup(d);
      TestBed.tick();
      expect(s.loading()).toBe(true);
      d.release('getAll:u1');
      await settle();
      expect(s.loading()).toBe(false);
    });

    it('recharge au changement d’utilisateur et vide à la déconnexion', async () => {
      await seed(playlist({ name: 'A1' }), playlist({ name: 'B1', ownerId: 'u2' }));
      const s = setup();
      await settle();
      expect(names(s)).toEqual(['A1']);
      currentUser.set(user('u2'));
      await settle();
      expect(names(s)).toEqual(['B1']);
      currentUser.set(null);
      await settle();
      expect(s.playlists()).toEqual([]);
      expect(s.loading()).toBe(false);
    });

    it('la réponse lente d’un ancien utilisateur est ignorée', async () => {
      const d = new DeferredStore();
      await d.inner.put('playlists', playlist({ name: 'A1' }));
      await d.inner.put('playlists', playlist({ name: 'B1', ownerId: 'u2' }));
      const s = setup(d);
      TestBed.tick();
      currentUser.set(user('u2'));
      TestBed.tick();
      d.release('getAll:u2');
      await settle();
      expect(names(s)).toEqual(['B1']);
      d.release('getAll:u1');
      await settle();
      expect(names(s)).toEqual(['B1']);
      expect(s.loading()).toBe(false);
    });

    it('erreur de lecture → signal error en français', async () => {
      vi.spyOn(store, 'getAllByOwner').mockRejectedValue(new Error('boom'));
      const s = setup();
      await settle();
      expect(s.error()).toBe('boom');
      expect(s.loading()).toBe(false);
    });

    it('stockage indisponible (IndexedDB absent) : available faux, aucune lecture, actions refusées', async () => {
      TestBed.configureTestingModule({
        providers: [{ provide: AuthService, useValue: { currentUser } }, { provide: IndexedDbService, useValue: { available: false } }],
      });
      // RECORD_STORE par défaut = IndexedDbService
      const s = TestBed.inject(PlaylistService);
      await settle();
      expect(s.available).toBe(false);
      expect(s.loading()).toBe(false);
      await expect(s.create('X')).rejects.toThrow(/stockage local/);
    });
  });

  describe('create', () => {
    it('crée une playlist vide, persistée, insérée triée', async () => {
      await seed(playlist({ name: 'B' }));
      const s = setup();
      await settle();
      const p = await s.create('  A  ');
      expect(p.name).toBe('A');
      expect(p.ownerId).toBe('u1');
      expect(p.tracks).toEqual([]);
      expect(names(s)).toEqual(['A', 'B']);
      expect(await store.get('playlists', p.id)).toEqual(p);
    });

    it('refuse un nom vide ou trop long', async () => {
      const s = setup();
      await settle();
      await expect(s.create('   ')).rejects.toThrow('entre 1 et 60');
      await expect(s.create('x'.repeat(61))).rejects.toThrow('entre 1 et 60');
      await expect(s.create('x'.repeat(60))).resolves.toBeTruthy();
    });

    it('refuse un nom déjà pris (casse et accents ignorés) avec un message français', async () => {
      await seed(playlist({ name: 'Été' }));
      const s = setup();
      await settle();
      await expect(s.create('ete')).rejects.toThrow('Une playlist nommée « ete » existe déjà.');
      expect(s.error()).toContain('existe déjà');
      expect(s.playlists().length).toBe(1);
    });

    it('deux create simultanés du même nom → une seule playlist', async () => {
      const s = setup();
      await settle();
      const r = await Promise.allSettled([s.create('Rock'), s.create('rock')]);
      expect(r.map((x) => x.status)).toEqual(['fulfilled', 'rejected']);
      expect(names(s)).toEqual(['Rock']);
      expect((await store.getAllByOwner('playlists', 'u1')).length).toBe(1);
    });

    it('refuse sans utilisateur connecté', async () => {
      currentUser.set(null);
      const s = setup();
      await settle();
      await expect(s.create('X')).rejects.toThrow('Connectez-vous');
    });

    it('changement d’utilisateur pendant l’écriture : rien n’apparaît chez le nouvel utilisateur', async () => {
      const d = new DeferredStore();
      const s = setup(d);
      TestBed.tick();
      d.release('getAll:u1');
      await settle();
      const pr = s.create('Secret');
      await flush();
      currentUser.set(user('u2'));
      TestBed.tick();
      d.release('getAll:u2');
      await settle();
      d.release('put');
      const p = await pr;
      await settle();
      expect(p.ownerId).toBe('u1');
      expect(s.playlists()).toEqual([]);
      expect((await d.inner.get<Playlist>('playlists', p.id))!.ownerId).toBe('u1');
    });

    it('create mis en file avant un changement d’utilisateur est annulé', async () => {
      const d = new DeferredStore();
      const s = setup(d);
      TestBed.tick();
      d.release('getAll:u1');
      await settle();
      // occupe la file
      const first = s.create('Premier');
      await flush();
      const second = s.create('Second');
      currentUser.set(user('u2'));
      TestBed.tick();
      d.release('put');
      await first;
      // Les écritures attendent la fin du chargement du nouvel utilisateur avant de s'exécuter.
      d.release('getAll:u2');
      await expect(second).rejects.toThrow('utilisateur a changé');
      await settle();
      expect(s.playlists()).toEqual([]);
      expect(d.pending.length).toBe(0);
    });

    it('non-régression : une création pendant le chargement initial attend la fin de la lecture et reste dans la liste', async () => {
      const d = new SnapshotReadStore();
      await d.inner.put('playlists', playlist({ name: 'Ancienne' }));
      const s = setup(d);
      TestBed.tick();
      expect(s.loading()).toBe(true);
      const pr = s.create('Nouvelle');
      await flush();
      // L'écriture n'a pas commencé : elle attend la fin du chargement.
      expect(d.pending.some((p) => p.op === 'put')).toBe(false);
      d.release('getAll:u1');
      await settle();
      d.release('put');
      await pr;
      await settle();
      expect(names(s)).toEqual(['Ancienne', 'Nouvelle']);
    });

    it('non-régression : pendant le chargement initial, le contrôle « nom déjà pris » s\'applique (pas de doublon)', async () => {
      const d = new DeferredStore();
      await d.inner.put('playlists', playlist({ name: 'Rock' }));
      const s = setup(d);
      TestBed.tick();
      const pr = s.create('Rock').catch((e: Error) => e);
      await flush();
      d.release('getAll:u1');
      const result = await pr;
      await settle();
      expect(result).toBeInstanceOf(Error);
      expect(d.pending.some((p) => p.op === 'put')).toBe(false);
      expect((await d.inner.getAllByOwner<Playlist>('playlists', 'u1')).length).toBe(1);
    });
  });

  describe('rename / remove', () => {
    it('rename met à jour, persiste et retrie', async () => {
      const a = playlist({ name: 'A' });
      await seed(a, playlist({ name: 'B' }));
      const s = setup();
      await settle();
      await s.rename(a.id, 'C');
      expect(names(s)).toEqual(['B', 'C']);
      expect((await store.get<Playlist>('playlists', a.id))!.name).toBe('C');
    });

    it('rename refuse un nom pris par une autre playlist mais accepte la même (changement de casse)', async () => {
      const a = playlist({ name: 'Rock' });
      await seed(a, playlist({ name: 'Jazz' }));
      const s = setup();
      await settle();
      await expect(s.rename(a.id, 'JAZZ')).rejects.toThrow('existe déjà');
      await s.rename(a.id, 'ROCK');
      expect(s.find(a.id)!.name).toBe('ROCK');
      await expect(s.rename(a.id, '')).rejects.toThrow('entre 1 et 60');
    });

    it('rename sans changement n’écrit pas', async () => {
      const a = playlist({ name: 'A' });
      await seed(a);
      const s = setup();
      await settle();
      const put = vi.spyOn(store, 'put');
      await s.rename(a.id, ' A ');
      expect(put).not.toHaveBeenCalled();
    });

    it('remove supprime du stockage et de la liste', async () => {
      const a = playlist({ name: 'A' });
      await seed(a, playlist({ name: 'B' }));
      const s = setup();
      await settle();
      await s.remove(a.id);
      expect(names(s)).toEqual(['B']);
      expect(await store.get('playlists', a.id)).toBeUndefined();
    });

    it('erreur de stockage à la suppression → error, liste inchangée ; clearError efface', async () => {
      const a = playlist({ name: 'A' });
      await seed(a);
      const s = setup();
      await settle();
      vi.spyOn(store, 'delete').mockRejectedValue(new Error('disque plein'));
      await expect(s.remove(a.id)).rejects.toThrow('disque plein');
      expect(s.error()).toBe('disque plein');
      expect(names(s)).toEqual(['A']);
      s.clearError();
      expect(s.error()).toBeNull();
    });

    it('erreur de stockage à l’écriture → error, liste inchangée', async () => {
      const s = setup();
      await settle();
      vi.spyOn(store, 'put').mockRejectedValue(new Error(''));
      await expect(s.create('X')).rejects.toBeTruthy();
      expect(s.error()).toBe("Impossible d'enregistrer la playlist.");
      expect(s.playlists()).toEqual([]);
    });

    it('une écriture en échec ne bloque pas la file', async () => {
      const s = setup();
      await settle();
      const put = vi.spyOn(store, 'put').mockRejectedValueOnce(new Error('x'));
      await expect(s.create('X')).rejects.toThrow();
      put.mockRestore();
      await s.create('Y');
      expect(names(s)).toEqual(['Y']);
    });
  });

  describe('pistes', () => {
    let s: PlaylistService;
    let p: Playlist;
    beforeEach(async () => {
      p = playlist({ name: 'P', tracks: [snap('a'), snap('b'), snap('c')] });
      await seed(p);
      s = setup();
      await settle();
    });
    const ids = () => s.find(p.id)!.tracks.map((t) => t.id);

    it('addTrack ajoute un instantané à la fin et renvoie true ; false si déjà présente', async () => {
      expect(await s.addTrack(p.id, track('d'))).toBe(true);
      expect(ids()).toEqual(['a', 'b', 'c', 'd']);
      expect(s.find(p.id)!.tracks[3]).toEqual(snap('d'));
      expect('createdAt' in s.find(p.id)!.tracks[3]).toBe(false);
      expect(await s.addTrack(p.id, track('a'))).toBe(false);
      expect(ids()).toEqual(['a', 'b', 'c', 'd']);
      expect((await store.get<Playlist>('playlists', p.id))!.tracks.length).toBe(4);
    });

    it('addTrack met à jour updatedAt', async () => {
      await s.addTrack(p.id, track('d'));
      expect(s.find(p.id)!.updatedAt).not.toBe(p.updatedAt);
    });

    it('deux addTrack simultanés de la même piste → une seule fois', async () => {
      const r = await Promise.all([s.addTrack(p.id, track('z')), s.addTrack(p.id, track('z'))]);
      expect(r).toEqual([true, false]);
      expect(ids()).toEqual(['a', 'b', 'c', 'z']);
    });

    it('addTrack refuse au-delà de 500 morceaux', async () => {
      const full = playlist({ name: 'Pleine', tracks: Array.from({ length: PLAYLIST_TRACKS_MAX }, (_, i) => snap(`t${i}`)) });
      await store.put('playlists', full);
      TestBed.resetTestingModule();
      s = setup();
      await settle();
      await expect(s.addTrack(full.id, track('x'))).rejects.toThrow('500');
      expect(s.error()).toContain('500');
      expect(await s.addTrack(full.id, track('t0'))).toBe(false);
    });

    it('removeTrack retire et persiste ; piste absente : pas d’écriture', async () => {
      await s.removeTrack(p.id, 'b');
      expect(ids()).toEqual(['a', 'c']);
      const put = vi.spyOn(store, 'put');
      await s.removeTrack(p.id, 'zz');
      expect(put).not.toHaveBeenCalled();
    });

    it('moveTrack déplace (vers le bas et le haut) et persiste', async () => {
      await s.moveTrack(p.id, 0, 2);
      expect(ids()).toEqual(['b', 'c', 'a']);
      await s.moveTrack(p.id, 2, 0);
      expect(ids()).toEqual(['a', 'b', 'c']);
      expect((await store.get<Playlist>('playlists', p.id))!.tracks.map((t) => t.id)).toEqual(['a', 'b', 'c']);
    });

    it.each([
      [-1, 0],
      [0, 3],
      [3, 0],
      [0.5, 1],
      [Number.NaN, 1],
    ])('moveTrack refuse des bornes invalides (%s → %s)', async (from, to) => {
      await expect(s.moveTrack(p.id, from, to)).rejects.toThrow('Position de morceau invalide.');
      expect(ids()).toEqual(['a', 'b', 'c']);
    });

    it('moveTrack sur place : pas d’écriture', async () => {
      const put = vi.spyOn(store, 'put');
      await s.moveTrack(p.id, 1, 1);
      expect(put).not.toHaveBeenCalled();
    });

    it('removeTrackEverywhere retire la piste de toutes les playlists, n’écrit que celles qui changent', async () => {
      const q = playlist({ name: 'Q', tracks: [snap('b'), snap('x')] });
      const r = playlist({ name: 'R', tracks: [snap('y')] });
      await store.put('playlists', q);
      await store.put('playlists', r);
      TestBed.resetTestingModule();
      s = setup();
      await settle();
      const put = vi.spyOn(store, 'put');
      await s.removeTrackEverywhere('b');
      expect(s.find(p.id)!.tracks.map((t) => t.id)).toEqual(['a', 'c']);
      expect(s.find(q.id)!.tracks.map((t) => t.id)).toEqual(['x']);
      expect(put).toHaveBeenCalledTimes(2);
    });

    it('refreshSnapshots met à jour titres et noms, sans écrire si rien ne change', async () => {
      const put = vi.spyOn(store, 'put');
      await s.refreshSnapshots([track('a'), track('b')]);
      expect(put).not.toHaveBeenCalled();
      await s.refreshSnapshots([track('b', 'Nouveau titre'), track('zz')]);
      expect(put).toHaveBeenCalledTimes(1);
      expect(s.find(p.id)!.tracks.map((t) => t.title)).toEqual(['Titre a', 'Nouveau titre', 'Titre c']);
      expect(ids()).toEqual(['a', 'b', 'c']);
    });

    it('ids étrangers ou inconnus refusés par toutes les opérations', async () => {
      const foreign = playlist({ ownerId: 'u2', name: 'Autre', tracks: [snap('a')] });
      await store.put('playlists', foreign);
      const put = vi.spyOn(store, 'put');
      const del = vi.spyOn(store, 'delete');
      for (const id of [foreign.id, 'inconnu']) {
        await expect(s.rename(id, 'X')).rejects.toThrow('introuvable');
        await expect(s.remove(id)).rejects.toThrow('introuvable');
        await expect(s.addTrack(id, track('z'))).rejects.toThrow('introuvable');
        await expect(s.removeTrack(id, 'a')).rejects.toThrow('introuvable');
        await expect(s.moveTrack(id, 0, 0)).rejects.toThrow('introuvable');
      }
      expect(put).not.toHaveBeenCalled();
      expect(del).not.toHaveBeenCalled();
      expect((await store.get<Playlist>('playlists', foreign.id))!.name).toBe('Autre');
    });

    it('removeTrack pendant un changement d’utilisateur n’écrit pas dans la liste du nouvel utilisateur', async () => {
      const pr = s.removeTrack(p.id, 'a');
      currentUser.set(user('u2'));
      TestBed.tick();
      await expect(pr).rejects.toThrow('utilisateur a changé');
      await settle();
      expect(s.playlists()).toEqual([]);
      expect((await store.get<Playlist>('playlists', p.id))!.tracks.length).toBe(3);
    });

    it('non-régression : moveTrackTo (par id) mis en file derrière un removeTrack déplace le bon morceau', async () => {
      // L'utilisateur voit [a, b, c] : il retire « a » puis, aussitôt, fait descendre « b » (vers la position 2).
      const rm = s.removeTrack(p.id, 'a');
      const mv = s.moveTrackTo(p.id, 'b', 2).catch((e: Error) => e);
      await rm;
      await mv;
      // Attendu : [c, b] (b descendu). Obtenu : la position 1 vaut « c » après le retrait → erreur ou mauvais morceau.
      expect(ids()).toEqual(['c', 'b']);
    });
  });
});
