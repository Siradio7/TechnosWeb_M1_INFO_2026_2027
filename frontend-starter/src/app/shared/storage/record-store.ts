import { inject, InjectionToken } from '@angular/core';
import { IndexedDbService } from './indexed-db.service';

/** Nom d'un magasin d'enregistrements. */
export type StoreName = 'presets' | 'playlists' | 'history';

/** Dépôt générique d'enregistrements possédés par un utilisateur (clé `id`, index `ownerId`). */
export interface RecordStore {
  /** Tous les enregistrements d'un propriétaire. */
  getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]>;
  /** Un enregistrement par identifiant (undefined s'il n'existe pas). */
  get<T>(store: StoreName, id: string): Promise<T | undefined>;
  /** Crée ou remplace un enregistrement. */
  put<T>(store: StoreName, value: T): Promise<void>;
  /** Supprime un enregistrement. */
  delete(store: StoreName, id: string): Promise<void>;
}

/** Jeton du dépôt ; IndexedDB par défaut, remplaçable en test par un dépôt en mémoire. */
export const RECORD_STORE = new InjectionToken<RecordStore>('RECORD_STORE', {
  providedIn: 'root',
  factory: () => inject(IndexedDbService),
});
