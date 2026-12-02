import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { AuthService } from '../services/auth.service';
import { PlayerService } from '../services/player.service';
import { RECORD_STORE } from '../storage/record-store';
import { HistoryTrack, PlayHistoryRecord, pushHistory } from './play-history';

const STORE = 'history';

/** Identifiant de l'enregistrement d'historique d'un utilisateur. */
export function historyId(ownerId: string): string {
  return `history-${ownerId}`;
}

/**
 * « Écoutés récemment » : historique local (IndexedDB) des morceaux lus, par utilisateur.
 * Au plus 8 entrées, plus récent d'abord, sans doublon.
 */
@Injectable({ providedIn: 'root' })
export class PlayHistoryService {
  private readonly auth = inject(AuthService);
  private readonly player = inject(PlayerService);
  private readonly store = inject(RECORD_STORE);

  private readonly _tracks = signal<readonly HistoryTrack[]>([]);
  readonly tracks = this._tracks.asReadonly();

  private ownerId: string | null = null;
  private loadToken = 0;
  /** Jeton du dernier chargement réussi : tant qu'il diffère, rien n'est écrit (on n'écrase pas un historique non lu). */
  private loadedToken = -1;
  /** Écritures sérialisées (et après le chargement). */
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(() => {
      const userId = this.auth.currentUser()?.id ?? null;
      untracked(() => this.reload(userId));
    });
    effect(() => {
      const track = this.player.currentTrack();
      if (track) untracked(() => void this.record(track));
    });
  }

  private reload(userId: string | null): void {
    const token = ++this.loadToken;
    this.ownerId = userId;
    this._tracks.set([]);
    if (!userId) return;
    this.queue = this.queue
      .catch(() => undefined)
      .then(async () => {
        const rec = await this.store.get<PlayHistoryRecord>(STORE, historyId(userId));
        if (token !== this.loadToken) return;
        const stored = rec && rec.ownerId === userId && Array.isArray(rec.tracks) ? rec.tracks : [];
        // Entrées valides seulement, sans doublon et bornées (de la plus ancienne à la plus récente).
        let list: readonly HistoryTrack[] = [];
        for (const t of [...stored].reverse()) {
          if (t && typeof t === 'object' && typeof t.id === 'string' && t.id) list = pushHistory(list, t);
        }
        // On garde les lectures survenues pendant le chargement, devant l'historique stocké.
        for (const t of [...this._tracks()].reverse()) list = pushHistory(list, t);
        this._tracks.set(list);
        this.loadedToken = token;
      })
      .catch((e: unknown) => console.error('[PlayHistory] Chargement impossible', e));
  }

  /** Ajoute un morceau lu et persiste l'historique de l'utilisateur courant. */
  record(track: HistoryTrack): Promise<void> {
    if (!this.ownerId) return Promise.resolve();
    this._tracks.update((l) => pushHistory(l, track));
    return this.persist();
  }

  /** Retire un morceau (ex. supprimé de la bibliothèque) et persiste. */
  remove(trackId: string): Promise<void> {
    if (!this.ownerId || !this._tracks().some((t) => t.id === trackId)) return Promise.resolve();
    this._tracks.update((l) => l.filter((t) => t.id !== trackId));
    return this.persist();
  }

  /** Vide l'historique de l'utilisateur courant et persiste. */
  clear(): Promise<void> {
    const ownerId = this.ownerId;
    if (!ownerId) return Promise.resolve();
    const token = this.loadToken;
    this._tracks.set([]);
    // Écrit l'historique vide même si le chargement n'est pas terminé (il ne doit pas réapparaître ensuite),
    // et laisse remonter l'erreur d'écriture à l'appelant (pas de faux succès).
    const write = this.queue
      .catch(() => undefined)
      .then(async () => {
        if (token !== this.loadToken) return;
        this._tracks.set([]);
        this.loadedToken = token;
        await this.store.put(STORE, { id: historyId(ownerId), ownerId, tracks: [] } satisfies PlayHistoryRecord);
      });
    this.queue = write.catch((e: unknown) => console.error('[PlayHistory] Effacement impossible', e));
    return write;
  }

  private persist(): Promise<void> {
    const ownerId = this.ownerId as string;
    const token = this.loadToken;
    // Instantané pris maintenant : il sera écrit même si l'utilisateur se déconnecte avant l'écriture.
    const snapshot = this.loadedToken === token ? [...this._tracks()] : null;
    const next = this.queue
      .catch(() => undefined)
      .then(async () => {
        // Chargement échoué ou pas encore fait pour ce compte : ne pas écraser l'historique stocké.
        if (this.loadedToken !== token) return;
        const tracks = token === this.loadToken ? [...this._tracks()] : snapshot;
        if (!tracks) return;
        const value: PlayHistoryRecord = { id: historyId(ownerId), ownerId, tracks };
        await this.store.put(STORE, value);
      });
    this.queue = next.catch((e: unknown) => console.error('[PlayHistory] Enregistrement impossible', e));
    return this.queue as Promise<void>;
  }

  /** Promesse résolue quand les opérations en attente sont terminées (tests). */
  settled(): Promise<void> {
    return this.queue.then(() => undefined, () => undefined);
  }
}
