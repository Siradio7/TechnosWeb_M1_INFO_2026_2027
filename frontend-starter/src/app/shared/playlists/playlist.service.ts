import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Track } from '../models/track.model';
import { AuthService } from '../services/auth.service';
import { IndexedDbService } from '../storage/indexed-db.service';
import { RECORD_STORE } from '../storage/record-store';
import { PLAYLIST_NAME_MAX, PLAYLIST_TRACKS_MAX, Playlist, PlaylistTrack } from './playlist';
import { validatePlaylist } from './validate-playlist';

const STORE = 'playlists';

/** Clé de tri insensible à la casse et aux accents. */
function sortKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
}

function sortPlaylists(list: readonly Playlist[]): Playlist[] {
  return [...list].sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name), 'fr'));
}

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `playlist-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Instantané d'affichage d'une piste de l'API. */
function snapshot(t: Track | PlaylistTrack): PlaylistTrack {
  return { id: t.id, title: t.title, originalName: t.originalName, mimeType: t.mimeType, size: t.size };
}

/** Contexte capturé au moment de l'appel : propriétaire et génération de la liste. */
interface Captured {
  ownerId: string;
  token: number;
}

/**
 * Playlists de l'utilisateur connecté, stockées dans IndexedDB.
 * Mêmes protections que UserPresetService : jeton de chargement, propriétaire capturé à l'appel,
 * écritures sérialisées dans une file, ids étrangers refusés.
 */
@Injectable({ providedIn: 'root' })
export class PlaylistService {
  private readonly auth = inject(AuthService);
  private readonly db = inject(IndexedDbService);
  private readonly store = inject(RECORD_STORE);

  private readonly _playlists = signal<readonly Playlist[]>([]);
  /** Playlists triées par nom (casse et accents ignorés). */
  readonly playlists = this._playlists.asReadonly();
  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();
  private readonly _error = signal<string | null>(null);
  /** Dernière erreur de stockage (message en français). */
  readonly error = this._error.asReadonly();
  /** Faux si le stockage persistant est indisponible (IndexedDB absent et dépôt par défaut). */
  readonly available = this.store !== this.db || this.db.available;

  private loadToken = 0;
  /** Écritures sérialisées : deux actions rapprochées ne s'écrasent pas. */
  private writeQueue: Promise<unknown> = Promise.resolve();
  /** Chargement en cours : les écritures l'attendent (sinon la liste lue écraserait l'écriture et l'unicité serait contournée). */
  private loadPromise: Promise<void> = Promise.resolve();

  constructor() {
    effect(() => {
      const userId = this.auth.currentUser()?.id ?? null;
      untracked(() => void this.reload(userId));
    });
  }

  /** Efface le message d'erreur (nouvelle action de l'utilisateur). */
  clearError(): void {
    this._error.set(null);
  }

  /** Playlist de l'utilisateur par id (undefined si inconnue). */
  find(id: string): Playlist | undefined {
    return this._playlists().find((p) => p.id === id);
  }

  /** Crée une playlist vide (nom de 1 à 60 caractères, unique). */
  create(name: string): Promise<Playlist> {
    let clean: string;
    let c: Captured;
    try {
      clean = this.checkName(name);
      c = this.capture();
    } catch (e) {
      return Promise.reject(e);
    }
    return this.enqueue(async () => {
      this.checkFresh(c);
      this.checkUnique(clean);
      const now = new Date().toISOString();
      const playlist: Playlist = { id: newId(), ownerId: c.ownerId, name: clean, createdAt: now, updatedAt: now, tracks: [] };
      await this.persist(playlist, c.token);
      return playlist;
    });
  }

  /** Renomme une playlist. */
  rename(id: string, name: string): Promise<void> {
    let clean: string;
    try {
      clean = this.checkName(name);
    } catch (e) {
      return Promise.reject(e);
    }
    return this.mutate(id, (p) => {
      this.checkUnique(clean, id);
      return p.name === clean ? null : { ...p, name: clean };
    }).then(() => undefined);
  }

  /** Supprime une playlist. */
  remove(id: string): Promise<void> {
    let c: Captured;
    try {
      c = this.capture();
      this.requireOwned(id);
    } catch (e) {
      return Promise.reject(e);
    }
    return this.enqueue(async () => {
      this.checkFresh(c);
      try {
        await this.store.delete(STORE, id);
      } catch (e) {
        this._error.set(message(e, 'Impossible de supprimer la playlist.'));
        throw e;
      }
      if (c.token !== this.loadToken) return;
      this._playlists.update((l) => l.filter((p) => p.id !== id));
      this._error.set(null);
    });
  }

  /** Ajoute une piste à la fin d'une playlist ; renvoie false si elle y était déjà. */
  async addTrack(playlistId: string, track: Track): Promise<boolean> {
    const changed = await this.mutate(playlistId, (p) => {
      if (p.tracks.some((t) => t.id === track.id)) return null;
      if (p.tracks.length >= PLAYLIST_TRACKS_MAX) {
        throw this.fail(`Une playlist ne peut pas contenir plus de ${PLAYLIST_TRACKS_MAX} morceaux.`);
      }
      return { ...p, tracks: [...p.tracks, snapshot(track)] };
    });
    return changed;
  }

  /** Retire une piste d'une playlist. */
  removeTrack(playlistId: string, trackId: string): Promise<void> {
    return this.mutate(playlistId, (p) =>
      p.tracks.some((t) => t.id === trackId) ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : null,
    ).then(() => undefined);
  }

  /**
   * Déplace un morceau, identifié par son id, vers la position `to`. La position de départ est calculée
   * au moment de l'écriture : une autre écriture en file (ex. un retrait) ne fait pas déplacer le mauvais morceau.
   */
  moveTrackTo(playlistId: string, trackId: string, to: number): Promise<void> {
    return this.mutate(playlistId, (p) => {
      const from = p.tracks.findIndex((t) => t.id === trackId);
      if (from < 0) throw this.fail('Ce morceau n\'est plus dans la playlist.');
      const target = Math.min(p.tracks.length - 1, Math.max(0, Math.round(to)));
      if (from === target) return null;
      const tracks = [...p.tracks];
      const [moved] = tracks.splice(from, 1);
      tracks.splice(target, 0, moved);
      return { ...p, tracks };
    }).then(() => undefined);
  }

  /** Déplace un morceau de la position `from` à la position `to` (bornes vérifiées). */
  moveTrack(playlistId: string, from: number, to: number): Promise<void> {
    return this.mutate(playlistId, (p) => {
      const n = p.tracks.length;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= n || to >= n) {
        throw this.fail('Position de morceau invalide.');
      }
      if (from === to) return null;
      const tracks = [...p.tracks];
      const [moved] = tracks.splice(from, 1);
      tracks.splice(to, 0, moved);
      return { ...p, tracks };
    }).then(() => undefined);
  }

  /** Retire une piste de toutes les playlists de l'utilisateur (après sa suppression de la bibliothèque). */
  removeTrackEverywhere(trackId: string): Promise<void> {
    return this.mutateAll((p) =>
      p.tracks.some((t) => t.id === trackId) ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : null,
    );
  }

  /** Met à jour les instantanés (titre, nom de fichier…) des pistes connues de la bibliothèque. */
  refreshSnapshots(tracks: readonly Track[]): Promise<void> {
    const byId = new Map(tracks.map((t) => [t.id, snapshot(t)]));
    return this.mutateAll((p) => {
      let changed = false;
      const next = p.tracks.map((t) => {
        const fresh = byId.get(t.id);
        if (!fresh) return t;
        if (fresh.title !== t.title || fresh.originalName !== t.originalName || fresh.mimeType !== t.mimeType || fresh.size !== t.size) {
          changed = true;
          return fresh;
        }
        return t;
      });
      return changed ? { ...p, tracks: next } : null;
    });
  }

  /**
   * Modifie une playlist de l'utilisateur via la file d'écriture.
   * `fn` reçoit l'état le plus récent et renvoie null si rien ne change. Renvoie vrai si une écriture a eu lieu.
   */
  private mutate(id: string, fn: (p: Playlist) => Playlist | null): Promise<boolean> {
    let c: Captured;
    try {
      c = this.capture();
      this.requireOwned(id);
    } catch (e) {
      return Promise.reject(e);
    }
    return this.enqueue(async () => {
      this.checkFresh(c);
      const current = this.find(id);
      if (!current) throw this.fail('Playlist introuvable.');
      const next = fn(current);
      if (!next) return false;
      await this.persist({ ...next, updatedAt: new Date().toISOString() }, c.token);
      return true;
    });
  }

  /** Applique `fn` à toutes les playlists de l'utilisateur (écritures uniquement pour celles qui changent). */
  private mutateAll(fn: (p: Playlist) => Playlist | null): Promise<void> {
    let c: Captured;
    try {
      c = this.capture();
    } catch (e) {
      return Promise.reject(e);
    }
    return this.enqueue(async () => {
      for (const p of this._playlists()) {
        // L'utilisateur a changé : on n'écrit plus rien dans la liste d'un autre.
        if (c.token !== this.loadToken) return;
        const next = fn(p);
        if (next) await this.persist({ ...next, updatedAt: new Date().toISOString() }, c.token);
      }
    });
  }

  private enqueue<T>(op: () => Promise<T>): Promise<T> {
    const run = this.writeQueue.then(() => this.loadPromise).then(op);
    this.writeQueue = run.catch(() => undefined);
    return run;
  }

  private reload(userId: string | null): Promise<void> {
    const run = this.doReload(userId);
    this.loadPromise = run.catch(() => undefined);
    return run;
  }

  private async doReload(userId: string | null): Promise<void> {
    const token = ++this.loadToken;
    this._playlists.set([]);
    this._error.set(null);
    if (!userId || !this.available) {
      this._loading.set(false);
      return;
    }
    this._loading.set(true);
    try {
      const raw = await this.store.getAllByOwner<unknown>(STORE, userId);
      if (token !== this.loadToken) return;
      const valid: Playlist[] = [];
      for (const p of raw) {
        const v = validatePlaylist(p, userId);
        if (v) valid.push(v);
      }
      this._playlists.set(sortPlaylists(valid));
    } catch (e) {
      if (token === this.loadToken) this._error.set(message(e, 'Impossible de charger vos playlists.'));
    } finally {
      if (token === this.loadToken) this._loading.set(false);
    }
  }

  private async persist(playlist: Playlist, token: number): Promise<void> {
    try {
      await this.store.put(STORE, playlist);
      // L'utilisateur a changé pendant l'écriture : cette playlist n'appartient pas à la liste affichée.
      if (token !== this.loadToken || playlist.ownerId !== this.auth.currentUser()?.id) return;
      this._playlists.update((l) => sortPlaylists([...l.filter((p) => p.id !== playlist.id), playlist]));
      this._error.set(null);
    } catch (e) {
      this._error.set(message(e, "Impossible d'enregistrer la playlist."));
      throw e;
    }
  }

  private capture(): Captured {
    const ownerId = this.auth.currentUser()?.id;
    if (!ownerId) throw this.fail('Connectez-vous pour gérer vos playlists.');
    if (!this.available) throw this.fail("Le stockage local n'est pas disponible dans ce navigateur.");
    return { ownerId, token: this.loadToken };
  }

  /** Refuse une action lancée pour un utilisateur qui n'est plus connecté. */
  private checkFresh(c: Captured): void {
    if (c.token !== this.loadToken) throw this.fail("L'utilisateur a changé : action annulée.");
  }

  /** Refuse les ids qui ne sont pas dans la liste de l'utilisateur. */
  private requireOwned(id: string): void {
    if (!this.find(id)) throw this.fail('Playlist introuvable.');
  }

  private checkName(name: string): string {
    const clean = name.trim();
    if (clean.length < 1 || clean.length > PLAYLIST_NAME_MAX) {
      throw this.fail(`Le nom doit contenir entre 1 et ${PLAYLIST_NAME_MAX} caractères.`);
    }
    return clean;
  }

  private checkUnique(name: string, exceptId?: string): void {
    const key = sortKey(name);
    if (this._playlists().some((p) => p.id !== exceptId && sortKey(p.name) === key)) {
      throw this.fail(`Une playlist nommée « ${name} » existe déjà.`);
    }
  }

  private fail(text: string): Error {
    this._error.set(text);
    return new Error(text);
  }
}
