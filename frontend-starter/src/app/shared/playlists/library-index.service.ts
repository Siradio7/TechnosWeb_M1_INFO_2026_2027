import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { Track } from '../models/track.model';
import { AuthService } from '../services/auth.service';
import { TrackService } from '../services/track.service';

/** Taille de page maximale acceptée par le backend. */
const PAGE_SIZE = 20;
/** Limite de sécurité : au plus 50 pages (1000 pistes). */
const MAX_PAGES = 50;

/** Index de la bibliothèque complète de l'utilisateur (toutes les pages de /api/tracks). */
@Injectable({ providedIn: 'root' })
export class LibraryIndexService {
  private readonly service = inject(TrackService);
  private readonly auth = inject(AuthService);

  private readonly _tracks = signal<readonly Track[]>([]);
  /** Toutes les pistes connues. */
  readonly tracks = this._tracks.asReadonly();
  /** Ids des pistes disponibles. */
  readonly ids = computed(() => new Set(this._tracks().map((t) => t.id)));
  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();
  private readonly _error = signal<string | null>(null);
  readonly error = this._error.asReadonly();
  private readonly _loaded = signal(false);
  /** Vrai après un chargement complet réussi. */
  readonly loaded = this._loaded.asReadonly();

  private current: Subscription | null = null;
  /** Résout la promesse d'un chargement annulé (null). */
  private settlePending: (() => void) | null = null;
  private generation = 0;

  constructor() {
    // Changement d'utilisateur : l'index d'un autre compte ne doit pas rester visible.
    effect(() => {
      this.auth.currentUser();
      untracked(() => this.reset());
    });
  }

  /** Recharge toutes les pages ; une ancienne requête en cours est annulée. Résout avec les pistes (ou null). */
  refresh(): Promise<readonly Track[] | null> {
    this.cancel();
    const gen = ++this.generation;
    this._loading.set(true);
    this._error.set(null);
    const acc: Track[] = [];
    return new Promise((resolve) => {
      this.settlePending = () => resolve(null);
      const fetchPage = (page: number): void => {
        this.current = this.service.list(page, PAGE_SIZE).subscribe({
          next: (res) => {
            if (gen !== this.generation) return resolve(null);
            acc.push(...res.items);
            if (page < res.pages && page < MAX_PAGES && res.items.length > 0) {
              fetchPage(page + 1);
              return;
            }
            this._tracks.set(acc);
            this._loaded.set(true);
            this._loading.set(false);
            resolve(acc);
          },
          error: (err: { error?: { message?: string } }) => {
            console.error('[LibraryIndex] Chargement impossible', err);
            if (gen !== this.generation) return resolve(null);
            this._error.set(err.error?.message ?? 'Impossible de charger la bibliothèque.');
            this._loading.set(false);
            resolve(null);
          },
        });
      };
      fetchPage(1);
    });
  }

  private cancel(): void {
    this.current?.unsubscribe();
    this.current = null;
    this.settlePending?.();
    this.settlePending = null;
  }

  private reset(): void {
    this.cancel();
    this.generation++;
    this._tracks.set([]);
    this._loaded.set(false);
    this._loading.set(false);
    this._error.set(null);
  }
}
