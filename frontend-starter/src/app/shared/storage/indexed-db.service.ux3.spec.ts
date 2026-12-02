import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { IndexedDbService } from './indexed-db.service';

/* UX3 — migration de la base « sillon » v1 → v2 (ajout du magasin history) sans perte des presets/playlists.
 * Faux IndexedDB minimal (même principe que indexed-db.service.spec.ts) avec une base v1 pré-remplie. */

interface StoreData {
  keyPath: string;
  indexes: Map<string, string>;
  records: Map<string, unknown>;
}

class MiniFactory {
  /** Base persistée : version + magasins. */
  version = 0;
  stores = new Map<string, StoreData>();
  upgrades: { oldVersion: number; newVersion: number }[] = [];
  created: string[] = [];
  deleted: string[] = [];

  open(_name: string, version: number) {
    const req: Record<string, unknown> & { result?: unknown; error?: unknown } = {};
    queueMicrotask(() => {
      if (version < this.version) {
        req['error'] = { message: 'VersionError' };
        (req['onerror'] as () => void)?.();
        return;
      }
      const factory = this;
      const db = {
        objectStoreNames: { contains: (n: string) => factory.stores.has(n) },
        createObjectStore(name: string, opts: { keyPath: string }) {
          const data: StoreData = { keyPath: opts.keyPath, indexes: new Map(), records: new Map() };
          factory.stores.set(name, data);
          factory.created.push(name);
          return { createIndex: (n: string, kp: string) => data.indexes.set(n, kp) };
        },
        deleteObjectStore(name: string) {
          factory.stores.delete(name);
          factory.deleted.push(name);
        },
        onversionchange: null as unknown,
        close() {},
        transaction(store: string, _mode: string) {
          const data = factory.stores.get(store);
          if (!data) throw new Error('NotFoundError');
          const tx: Record<string, unknown> = {};
          const writes: (() => void)[] = [];
          const request = (exec: () => unknown) => {
            const r: Record<string, unknown> = {};
            queueMicrotask(() => {
              r['result'] = exec();
              (r['onsuccess'] as () => void)?.();
              setTimeout(() => {
                writes.forEach((w) => w());
                (tx['oncomplete'] as () => void)?.();
              }, 0);
            });
            return r;
          };
          tx['objectStore'] = () => ({
            get: (id: string) => request(() => structuredClone(data.records.get(id))),
            put: (v: Record<string, unknown>) =>
              request(() => {
                writes.push(() => data.records.set(v[data.keyPath] as string, structuredClone(v)));
                return v[data.keyPath];
              }),
            delete: (id: string) => request(() => writes.push(() => data.records.delete(id))),
            index: (n: string) => ({
              getAll: (key: unknown) =>
                request(() =>
                  [...data.records.values()].filter((r) => (r as Record<string, unknown>)[data.indexes.get(n)!] === key),
                ),
            }),
          });
          return tx;
        },
      };
      req.result = db;
      if (version > this.version) {
        this.upgrades.push({ oldVersion: this.version, newVersion: version });
        (req['onupgradeneeded'] as (e: unknown) => void)?.({ oldVersion: this.version, newVersion: version });
        this.version = version;
      }
      (req['onsuccess'] as () => void)?.();
    });
    return req;
  }
}

const v1Store = (records: Record<string, unknown>[]): StoreData => ({
  keyPath: 'id',
  indexes: new Map([['byOwner', 'ownerId']]),
  records: new Map(records.map((r) => [r['id'] as string, r])),
});

describe('IndexedDbService — migration v1 → v2 (UX3)', () => {
  let factory: MiniFactory;
  let previous: unknown;
  let had: boolean;

  beforeEach(() => {
    had = 'indexedDB' in globalThis;
    previous = (globalThis as Record<string, unknown>)['indexedDB'];
    factory = new MiniFactory();
    // Base existante en version 1 (UX antérieur) : presets et playlists remplis.
    factory.version = 1;
    factory.stores.set('presets', v1Store([{ id: 'p1', ownerId: 'u1', name: 'Rock' }, { id: 'p2', ownerId: 'u2', name: 'Jazz' }]));
    factory.stores.set('playlists', v1Store([{ id: 'l1', ownerId: 'u1', name: 'Soirée', tracks: [{ id: 't1' }] }]));
    (globalThis as Record<string, unknown>)['indexedDB'] = factory;
    TestBed.configureTestingModule({});
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    if (had) (globalThis as Record<string, unknown>)['indexedDB'] = previous;
    else delete (globalThis as Record<string, unknown>)['indexedDB'];
  });

  it('ouvre en version 2 : une seule migration 1 → 2 qui crée uniquement « history »', async () => {
    const s = TestBed.inject(IndexedDbService);
    await s.get('history', 'history-u1');
    expect(factory.upgrades).toEqual([{ oldVersion: 1, newVersion: 2 }]);
    expect(factory.created).toEqual(['history']);
    expect(factory.deleted).toEqual([]);
    expect(factory.stores.get('history')?.indexes.get('byOwner')).toBe('ownerId');
  });

  it('les presets et playlists existants sont intacts après la migration', async () => {
    const s = TestBed.inject(IndexedDbService);
    expect(await s.getAllByOwner('presets', 'u1')).toEqual([{ id: 'p1', ownerId: 'u1', name: 'Rock' }]);
    expect(await s.getAllByOwner('presets', 'u2')).toEqual([{ id: 'p2', ownerId: 'u2', name: 'Jazz' }]);
    expect(await s.get('playlists', 'l1')).toEqual({ id: 'l1', ownerId: 'u1', name: 'Soirée', tracks: [{ id: 't1' }] });
  });

  it('le nouveau magasin history est utilisable (put / get / getAllByOwner) sans toucher aux autres', async () => {
    const s = TestBed.inject(IndexedDbService);
    await s.put('history', { id: 'history-u1', ownerId: 'u1', tracks: [] });
    expect(await s.get('history', 'history-u1')).toEqual({ id: 'history-u1', ownerId: 'u1', tracks: [] });
    expect(await s.getAllByOwner('history', 'u1')).toHaveLength(1);
    expect(factory.stores.get('presets')!.records.size).toBe(2);
    expect(factory.stores.get('playlists')!.records.size).toBe(1);
  });

  it('base déjà en v2 : aucune nouvelle migration', async () => {
    factory.version = 2;
    factory.stores.set('history', v1Store([]));
    const s = TestBed.inject(IndexedDbService);
    await s.get('presets', 'p1');
    expect(factory.upgrades).toEqual([]);
  });
});
