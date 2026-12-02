import { RecordStore, StoreName } from '../storage/record-store';

/** Dépôt en mémoire pour les tests (copies profondes, comme IndexedDB). */
export class InMemoryRecordStore implements RecordStore {
  private readonly stores = new Map<StoreName, Map<string, unknown>>();

  private store(name: StoreName): Map<string, unknown> {
    let s = this.stores.get(name);
    if (!s) {
      s = new Map();
      this.stores.set(name, s);
    }
    return s;
  }

  async getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]> {
    return [...this.store(store).values()]
      .filter((v) => (v as { ownerId?: unknown }).ownerId === ownerId)
      .map((v) => structuredClone(v) as T);
  }

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    const v = this.store(store).get(id);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }

  async put<T>(store: StoreName, value: T): Promise<void> {
    const id = (value as { id?: unknown }).id;
    if (typeof id !== 'string') throw new Error('Enregistrement sans id');
    this.store(store).set(id, structuredClone(value));
  }

  async delete(store: StoreName, id: string): Promise<void> {
    this.store(store).delete(id);
  }
}
