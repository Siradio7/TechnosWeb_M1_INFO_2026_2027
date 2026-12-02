import { Injectable } from '@angular/core';
import { RecordStore, StoreName } from './record-store';

const DB_NAME = 'sillon';
const DB_VERSION = 2;
const STORES: readonly StoreName[] = ['presets', 'playlists', 'history'];

/** Accès promisifié à la base IndexedDB « sillon ». */
@Injectable({ providedIn: 'root' })
export class IndexedDbService implements RecordStore {
  /** Vrai si IndexedDB existe dans ce navigateur. */
  readonly available = typeof indexedDB !== 'undefined' && indexedDB !== null;
  private dbPromise: Promise<IDBDatabase> | null = null;

  getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]> {
    return this.run<T[]>(store, 'readonly', (s) => s.index('byOwner').getAll(ownerId));
  }

  get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return this.run<T | undefined>(store, 'readonly', (s) => s.get(id));
  }

  async put<T>(store: StoreName, value: T): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.put(value));
  }

  async delete(store: StoreName, id: string): Promise<void> {
    await this.run(store, 'readwrite', (s) => s.delete(id));
  }

  /** Ouvre la base une seule fois (Promise mise en cache, réinitialisée en cas d'échec). */
  private open(): Promise<IDBDatabase> {
    if (!this.available) {
      return Promise.reject(new Error("IndexedDB n'est pas disponible dans ce navigateur."));
    }
    if (!this.dbPromise) {
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          for (const name of STORES) {
            if (!db.objectStoreNames.contains(name)) {
              db.createObjectStore(name, { keyPath: 'id' }).createIndex('byOwner', 'ownerId');
            }
          }
        };
        let settled = false;
        req.onblocked = () => {
          settled = true;
          reject(new Error('Ouverture de la base bloquée : fermez les autres onglets de l’application.'));
        };
        req.onerror = () =>
          reject(new Error(`Impossible d'ouvrir la base de données : ${req.error?.message ?? 'erreur inconnue'}`));
        req.onsuccess = () => {
          const db = req.result;
          // Ouverture aboutie après un rejet (onblocked) : connexion orpheline, on la ferme aussitôt.
          if (settled) {
            db.close();
            return;
          }
          db.onversionchange = () => {
            db.close();
            this.dbPromise = null;
          };
          resolve(db);
        };
      });
      this.dbPromise.catch(() => (this.dbPromise = null));
    }
    return this.dbPromise;
  }

  private async run<R>(
    store: StoreName,
    mode: IDBTransactionMode,
    op: (s: IDBObjectStore) => IDBRequest,
  ): Promise<R> {
    const db = await this.open();
    return new Promise<R>((resolve, reject) => {
      const tx = db.transaction(store, mode);
      const req = op(tx.objectStore(store));
      let result: R;
      req.onsuccess = () => (result = req.result as R);
      tx.oncomplete = () => resolve(result);
      const fail = () =>
        reject(new Error(`Erreur de la base de données : ${(req.error ?? tx.error)?.message ?? 'erreur inconnue'}`));
      tx.onerror = fail;
      tx.onabort = fail;
    });
  }
}
