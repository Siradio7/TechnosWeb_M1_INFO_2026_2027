import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { Subscription } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { HttpEvent, HttpEventType } from '@angular/common/http';
import { Track } from '../models/track.model';
import { TrackService } from '../services/track.service';
import { validateAudioFile } from './audio-file';

export type ImportStatus = 'pending' | 'uploading' | 'done' | 'error';

export interface ImportItem {
  id: number;
  name: string;
  status: ImportStatus;
  progress: number;
  error?: string;
  track?: Track;
}

/** Libellés français des états d'import. */
export const IMPORT_STATUS_LABELS: Record<ImportStatus, string> = {
  pending: 'En attente',
  uploading: 'En cours',
  done: 'Terminé',
  error: 'Erreur',
};

/**
 * File d'imports (glisser-déposer) : un fichier à la fois, via TrackService.upload
 * et la même validation que la fenêtre d'import. Les fichiers refusés sont signalés sans être envoyés.
 */
@Injectable({ providedIn: 'root' })
export class ImportQueueService {
  private readonly service = inject(TrackService);
  private readonly auth = inject(AuthService);
  private current: Subscription | null = null;
  private readonly files = new Map<number, File>();
  private nextId = 1;
  private readonly listeners = new Set<(track: Track) => void>();

  private readonly _items = signal<readonly ImportItem[]>([]);
  readonly items = this._items.asReadonly();
  private readonly _busy = signal(false);
  readonly busy = this._busy.asReadonly();

  constructor() {
    // Changement de compte (déconnexion comprise) : les envois en attente sont abandonnés et la liste vidée.
    let owner: string | null | undefined;
    effect(() => {
      const id = this.auth.currentUser()?.id ?? null;
      if (owner !== undefined && id !== owner) untracked(() => this.reset());
      owner = id;
    });
  }

  /** Abandonne l'envoi en cours et vide la file. */
  reset(): void {
    this.current?.unsubscribe();
    this.current = null;
    this.files.clear();
    this._items.set([]);
    this._busy.set(false);
  }

  /** Appelé à chaque import réussi ; renvoie une fonction de désabonnement. */
  onImported(listener: (track: Track) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /**
   * Ajoute des fichiers à la file. Les fichiers non audio (ou trop gros) sont refusés :
   * renvoie la liste des messages de refus.
   */
  add(files: Iterable<File>): string[] {
    const rejected: string[] = [];
    const accepted: ImportItem[] = [];
    for (const file of files) {
      const error = validateAudioFile(file);
      if (error) {
        rejected.push(`${file.name} : ${error}`);
        continue;
      }
      const id = this.nextId++;
      this.files.set(id, file);
      accepted.push({ id, name: file.name, status: 'pending', progress: 0 });
    }
    if (accepted.length) {
      this._items.update((l) => [...l, ...accepted]);
      this.processNext();
    }
    return rejected;
  }

  /** Retire les imports terminés ou en erreur. */
  clearFinished(): void {
    this._items.update((l) => l.filter((i) => i.status === 'pending' || i.status === 'uploading'));
  }

  private patch(id: number, change: Partial<ImportItem>): void {
    this._items.update((l) => l.map((i) => (i.id === id ? { ...i, ...change } : i)));
  }

  private processNext(): void {
    if (this._busy()) return;
    const item = this._items().find((i) => i.status === 'pending');
    if (!item) return;
    const file = this.files.get(item.id);
    if (!file) {
      this.patch(item.id, { status: 'error', error: 'Fichier introuvable' });
      this.processNext();
      return;
    }
    this._busy.set(true);
    this.patch(item.id, { status: 'uploading', progress: 0 });
    const title = file.name.replace(/\.[^.]+$/, '') || file.name;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      this.current = null;
      this.files.delete(item.id);
      this._busy.set(false);
      this.processNext();
    };
    const fail = (message: string) => {
      this.patch(item.id, { status: 'error', error: message });
      finish();
    };
    this.current = this.service.upload(file, title).subscribe({
      next: (event: HttpEvent<Track>) => {
        if (event.type === HttpEventType.UploadProgress) {
          const percent = event.total ? Math.round((100 * event.loaded) / event.total) : 0;
          this.patch(item.id, { progress: percent });
        } else if (event.type === HttpEventType.Response) {
          const track = event.body;
          if (!track) {
            fail('Réponse du serveur vide');
            return;
          }
          console.debug('[ImportQueue] Piste importée', track.id);
          this.patch(item.id, { status: 'done', progress: 100, track });
          try {
            for (const l of this.listeners) {
              try {
                l(track);
              } catch (e) {
                console.error('[ImportQueue] Écouteur en échec', e);
              }
            }
          } finally {
            finish();
          }
        }
      },
      error: (err: { error?: { message?: string } }) => {
        console.error('[ImportQueue] Échec du téléversement', err);
        fail(err.error?.message ?? 'Échec du téléversement');
      },
      // Fin sans réponse exploitable : l'élément passe en erreur et la file continue.
      complete: () => {
        if (!finished) fail('Envoi interrompu');
      },
    });
    // Envoi synchrone déjà terminé (ex. EMPTY) : ne pas garder d'abonnement mort.
    if (finished) this.current = null;
  }
}
