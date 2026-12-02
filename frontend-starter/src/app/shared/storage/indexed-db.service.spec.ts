import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { IndexedDbService } from './indexed-db.service';
import { RECORD_STORE } from './record-store';

/* ------------------------------------------------------------------------------------------------
 * Petit faux IndexedDB : juste ce que IndexedDbService utilise.
 * Les requêtes déclenchent onsuccess/onerror en microtâche ; la transaction se termine
 * (oncomplete) une microtâche plus tard, après toutes ses requêtes.
 * ---------------------------------------------------------------------------------------------- */

type Handler = ((this: unknown, ev: unknown) => unknown) | null;

class FakeRequest<T = unknown> {
  result: T | undefined = undefined;
  error: { name: string; message: string } | null = null;
  onsuccess: Handler = null;
  onerror: Handler = null;
}

class FakeOpenRequest extends FakeRequest<FakeDatabase> {
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
}

interface StoreData {
  keyPath: string;
  indexes: Map<string, string>;
  records: Map<string, unknown>;
}

class FakeIndex {
  constructor(
    private readonly tx: FakeTransaction,
    private readonly data: StoreData,
    private readonly keyPath: string,
  ) {}
  getAll(key: unknown): FakeRequest {
    return this.tx.request('getAll', () =>
      [...this.data.records.values()].filter((r) => (r as Record<string, unknown>)[this.keyPath] === key).map((r) => structuredClone(r)),
    );
  }
}

class FakeObjectStore {
  constructor(
    private readonly tx: FakeTransaction | null,
    readonly data: StoreData,
  ) {}
  createIndex(name: string, keyPath: string): void {
    this.data.indexes.set(name, keyPath);
  }
  index(name: string): FakeIndex {
    const kp = this.data.indexes.get(name);
    if (!kp) throw new Error(`NotFoundError: index ${name}`);
    return new FakeIndex(this.tx!, this.data, kp);
  }
  get(id: string): FakeRequest {
    return this.tx!.request('get', () => {
      const v = this.data.records.get(id);
      return v === undefined ? undefined : structuredClone(v);
    });
  }
  put(value: unknown): FakeRequest {
    this.tx!.assertWritable();
    return this.tx!.request('put', () => {
      const key = (value as Record<string, unknown>)[this.data.keyPath];
      if (typeof key !== 'string') throw new Error('DataError');
      this.tx!.pendingWrites.push(() => this.data.records.set(key, structuredClone(value)));
      return key;
    });
  }
  delete(id: string): FakeRequest {
    this.tx!.assertWritable();
    return this.tx!.request('delete', () => {
      this.tx!.pendingWrites.push(() => this.data.records.delete(id));
      return undefined;
    });
  }
}

class FakeTransaction {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  error: { name: string; message: string } | null = null;
  readonly pendingWrites: (() => void)[] = [];
  private pending = 0;
  private aborted = false;
  completed = false;

  constructor(
    private readonly db: FakeDatabase,
    readonly storeName: string,
    readonly mode: string,
  ) {}

  objectStore(name: string): FakeObjectStore {
    if (name !== this.storeName) throw new Error('NotFoundError');
    return new FakeObjectStore(this, this.db.factory.dbData.get(name)!);
  }

  assertWritable(): void {
    if (this.mode !== 'readwrite') throw new Error('ReadOnlyError');
  }

  request(op: string, exec: () => unknown): FakeRequest {
    const req = new FakeRequest();
    this.pending++;
    this.db.factory.log.push(`${this.storeName}.${op}`);
    queueMicrotask(() => {
      const failure = this.db.factory.failOps.get(op);
      if (failure) {
        this.db.factory.failOps.delete(op);
        req.error = { name: 'ConstraintError', message: failure };
        req.onerror?.call(req, {});
        this.error = req.error;
        this.onerror?.call(this, {});
        this.aborted = true;
        queueMicrotask(() => this.onabort?.call(this, {}));
        return;
      }
      try {
        req.result = exec();
      } catch (e) {
        req.error = { name: 'DataError', message: (e as Error).message };
        req.onerror?.call(req, {});
        this.error = req.error;
        this.onerror?.call(this, {});
        this.aborted = true;
        queueMicrotask(() => this.onabort?.call(this, {}));
        return;
      }
      req.onsuccess?.call(req, {});
      this.pending--;
      if (this.pending === 0) this.finish();
    });
    return req;
  }

  private finish(): void {
    // La transaction se termine une (macro)tâche plus tard : un put qui « réussit » avant oncomplete
    // ne doit pas être considéré comme écrit.
    setTimeout(() => {
      if (this.aborted) return;
      for (const w of this.pendingWrites) w();
      this.completed = true;
      this.db.factory.log.push(`${this.storeName}.complete`);
      this.oncomplete?.call(this, {});
    }, 0);
  }
}

class FakeDatabase {
  onversionchange: Handler = null;
  closed = false;
  constructor(
    readonly factory: FakeIDBFactory,
    readonly name: string,
    readonly version: number,
  ) {}
  get objectStoreNames(): { contains(n: string): boolean } {
    return { contains: (n: string) => this.factory.dbData.has(n) };
  }
  createObjectStore(name: string, opts: { keyPath: string }): FakeObjectStore {
    const data: StoreData = { keyPath: opts.keyPath, indexes: new Map(), records: new Map() };
    this.factory.dbData.set(name, data);
    this.factory.log.push(`createObjectStore:${name}`);
    return new FakeObjectStore(null, data);
  }
  transaction(store: string, mode: string): FakeTransaction {
    if (this.closed) throw new Error('InvalidStateError: database closed');
    if (!this.factory.dbData.has(store)) throw new Error('NotFoundError');
    return new FakeTransaction(this, store, mode);
  }
  close(): void {
    this.closed = true;
  }
}

class FakeIDBFactory {
  readonly dbData = new Map<string, StoreData>();
  readonly log: string[] = [];
  readonly failOps = new Map<string, string>();
  readonly opens: { name: string; version: number }[] = [];
  readonly connections: FakeDatabase[] = [];
  storedVersion = 0;
  /** Mode d'ouverture forcé : 'blocked' ou 'error'. */
  openMode: 'ok' | 'blocked' | 'error' | 'blocked-then-ok' = 'ok';

  open(name: string, version: number): FakeOpenRequest {
    this.opens.push({ name, version });
    const req = new FakeOpenRequest();
    queueMicrotask(() => {
      if (this.openMode === 'blocked') {
        req.onblocked?.call(req, {});
        return;
      }
      if (this.openMode === 'blocked-then-ok') {
        // comme un vrai navigateur : onblocked, puis l'ouverture aboutit quand l'autre onglet se ferme
        req.onblocked?.call(req, {});
        this.openMode = 'ok';
      }
      if (this.openMode === 'error') {
        req.error = { name: 'UnknownError', message: 'disque plein' };
        req.onerror?.call(req, {});
        return;
      }
      const db = new FakeDatabase(this, name, version);
      req.result = db;
      if (version > this.storedVersion) {
        this.log.push(`upgrade:${this.storedVersion}->${version}`);
        req.onupgradeneeded?.call(req, { oldVersion: this.storedVersion, newVersion: version });
        this.storedVersion = version;
      }
      this.connections.push(db);
      req.onsuccess?.call(req, {});
    });
    return req;
  }
}

const caught = (p: Promise<unknown>): Promise<Error> => p.then(() => new Error("pas de rejet"), (e: Error) => e);
const flush = () => new Promise<void>((r) => setTimeout(r, 5));

describe('IndexedDbService (faux IndexedDB)', () => {
  let factory: FakeIDBFactory;
  let service: IndexedDbService;
  let hadIdb: boolean;
  let previous: unknown;

  beforeEach(() => {
    hadIdb = 'indexedDB' in globalThis;
    previous = (globalThis as Record<string, unknown>)['indexedDB'];
    factory = new FakeIDBFactory();
    (globalThis as Record<string, unknown>)['indexedDB'] = factory;
    TestBed.configureTestingModule({});
    service = TestBed.inject(IndexedDbService);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    if (hadIdb) (globalThis as Record<string, unknown>)['indexedDB'] = previous;
    else delete (globalThis as Record<string, unknown>)['indexedDB'];
    vi.restoreAllMocks();
  });

  it('est disponible quand indexedDB existe et RECORD_STORE le fournit par défaut', () => {
    expect(service.available).toBe(true);
    expect(TestBed.inject(RECORD_STORE)).toBe(service);
  });

  it("ouvre la base « sillon » en version 1 une seule fois (Promise mise en cache) même pour des appels concurrents", async () => {
    await Promise.all([
      service.getAllByOwner('presets', 'u1'),
      service.get('presets', 'x'),
      service.getAllByOwner('playlists', 'u1'),
    ]);
    await service.put('presets', { id: 'a', ownerId: 'u1' });
    expect(factory.opens).toEqual([{ name: 'sillon', version: 2 }]);
  });

  it("onupgradeneeded crée les magasins presets et playlists (keyPath id, index byOwner sur ownerId)", async () => {
    await service.getAllByOwner('presets', 'u1');
    expect(factory.log).toContain('upgrade:0->2');
    for (const name of ['presets', 'playlists', 'history']) {
      const data = factory.dbData.get(name)!;
      expect(data).toBeDefined();
      expect(data.keyPath).toBe('id');
      expect(data.indexes.get('byOwner')).toBe('ownerId');
    }
  });

  it("l'upgrade ne recrée pas un magasin existant", async () => {
    factory.dbData.set('presets', { keyPath: 'id', indexes: new Map([['byOwner', 'ownerId']]), records: new Map([['k', { id: 'k', ownerId: 'u' }]]) });
    await service.get('presets', 'k');
    expect(factory.log.filter((l) => l === 'createObjectStore:presets')).toHaveLength(0);
    expect(factory.log).toContain('createObjectStore:playlists');
    expect(await service.get('presets', 'k')).toEqual({ id: 'k', ownerId: 'u' });
  });

  it('put / get / getAllByOwner / delete fonctionnent et isolent les magasins', async () => {
    await service.put('presets', { id: 'a', ownerId: 'u1', name: 'A' });
    await service.put('presets', { id: 'b', ownerId: 'u2', name: 'B' });
    await service.put('playlists', { id: 'p', ownerId: 'u1' });
    expect(await service.get('presets', 'a')).toEqual({ id: 'a', ownerId: 'u1', name: 'A' });
    expect(await service.get('presets', 'zzz')).toBeUndefined();
    expect(await service.getAllByOwner('presets', 'u1')).toEqual([{ id: 'a', ownerId: 'u1', name: 'A' }]);
    expect(await service.getAllByOwner('presets', 'u2')).toEqual([{ id: 'b', ownerId: 'u2', name: 'B' }]);
    expect(await service.getAllByOwner('playlists', 'u1')).toEqual([{ id: 'p', ownerId: 'u1' }]);
    await service.delete('presets', 'a');
    expect(await service.get('presets', 'a')).toBeUndefined();
    expect(await service.getAllByOwner('presets', 'u1')).toEqual([]);
  });

  it("put ne se résout qu'après la fin de la transaction (oncomplete), pas au succès de la requête", async () => {
    let resolved = false;
    const p = service.put('presets', { id: 'a', ownerId: 'u1' }).then(() => {
      resolved = true;
      // l'écriture est effective au moment de la résolution
      expect(factory.dbData.get('presets')!.records.has('a')).toBe(true);
      expect(factory.log).toContain('presets.complete');
    });
    // laisser passer les microtâches (succès de la requête) sans la macrotâche de fin de transaction
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(resolved).toBe(false);
    await p;
    expect(resolved).toBe(true);
  });

  it('put utilise une transaction readwrite et get une transaction readonly', async () => {
    const spy = vi.spyOn(FakeDatabase.prototype, 'transaction');
    await service.put('presets', { id: 'a', ownerId: 'u1' });
    await service.get('presets', 'a');
    await service.getAllByOwner('presets', 'u1');
    await service.delete('presets', 'a');
    expect(spy.mock.calls.map((c) => c[1])).toEqual(['readwrite', 'readonly', 'readonly', 'readwrite']);
  });

  it("une erreur de requête rejette la Promise avec une Error explicite et rien n'est écrit", async () => {
    await service.getAllByOwner('presets', 'u1');
    factory.failOps.set('put', 'quota dépassé');
    const err = await caught(service.put('presets', { id: 'a', ownerId: 'u1' }));
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toContain('Erreur de la base de données');
    expect(err.message).toContain('quota dépassé');
    expect(factory.dbData.get('presets')!.records.has('a')).toBe(false);
    // la base reste utilisable ensuite
    await service.put('presets', { id: 'a', ownerId: 'u1' });
    expect(await service.get('presets', 'a')).toEqual({ id: 'a', ownerId: 'u1' });
  });

  it('une erreur de lecture (getAll) rejette aussi', async () => {
    factory.failOps.set('getAll', 'lecture impossible');
    await expect(service.getAllByOwner('presets', 'u1')).rejects.toThrow(/lecture impossible/);
  });

  it("échec d'ouverture → Error explicite, puis nouvelle tentative possible (cache réinitialisé)", async () => {
    factory.openMode = 'error';
    const err = await caught(service.get('presets', 'a'));
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toMatch(/Impossible d'ouvrir la base de données/);
    expect(err.message).toContain('disque plein');
    await flush();
    factory.openMode = 'ok';
    await service.put('presets', { id: 'a', ownerId: 'u1' });
    expect(factory.opens).toHaveLength(2);
  });

  it('ouverture bloquée (onblocked) → rejet explicite', async () => {
    factory.openMode = 'blocked';
    await expect(service.get('presets', 'a')).rejects.toThrow(/bloquée/);
    await flush();
    factory.openMode = 'ok';
    await expect(service.get('presets', 'a')).resolves.toBeUndefined();
  });

  it("non-régression : après onblocked, la connexion qui finit par s'ouvrir n'est ni utilisée ni fermée (fuite)", async () => {
    factory.openMode = 'blocked-then-ok';
    await expect(service.get('presets', 'a')).rejects.toThrow(/bloquée/);
    await flush();
    await service.get('presets', 'a');
    expect(factory.connections).toHaveLength(2);
    // la première connexion (ouverte après le rejet) devrait être fermée
    expect(factory.connections[0].closed).toBe(true);
  });

  it('onversionchange ferme la connexion et une opération suivante rouvre la base', async () => {
    await service.put('presets', { id: 'a', ownerId: 'u1' });
    const db = factory.connections[0];
    expect(typeof db.onversionchange).toBe('function');
    db.onversionchange!.call(db, {});
    expect(db.closed).toBe(true);
    expect(await service.get('presets', 'a')).toEqual({ id: 'a', ownerId: 'u1' });
    expect(factory.opens).toHaveLength(2);
    expect(factory.connections[1].closed).toBe(false);
  });

  it("une transaction impossible (connexion fermée par le navigateur sans versionchange) rejette au lieu de bloquer", async () => {
    await service.get('presets', 'a');
    factory.connections[0].close();
    const err = await caught(service.get('presets', 'a'));
    expect(err.message).not.toBe('pas de rejet');
  });
});

describe('IndexedDbService sans indexedDB', () => {
  let hadIdb: boolean;
  let previous: unknown;

  beforeEach(() => {
    hadIdb = 'indexedDB' in globalThis;
    previous = (globalThis as Record<string, unknown>)['indexedDB'];
    delete (globalThis as Record<string, unknown>)['indexedDB'];
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    if (hadIdb) (globalThis as Record<string, unknown>)['indexedDB'] = previous;
  });

  it('available est faux et toutes les méthodes rejettent avec un message français', async () => {
    const s = TestBed.inject(IndexedDbService);
    expect(s.available).toBe(false);
    await expect(s.getAllByOwner('presets', 'u')).rejects.toThrow(/IndexedDB n'est pas disponible/);
    await expect(s.get('presets', 'a')).rejects.toThrow(/IndexedDB n'est pas disponible/);
    await expect(s.put('presets', { id: 'a' })).rejects.toThrow(/IndexedDB n'est pas disponible/);
    await expect(s.delete('presets', 'a')).rejects.toThrow(/IndexedDB n'est pas disponible/);
  });

  it('available est faux si indexedDB vaut null', () => {
    (globalThis as Record<string, unknown>)['indexedDB'] = null;
    expect(TestBed.inject(IndexedDbService).available).toBe(false);
    delete (globalThis as Record<string, unknown>)['indexedDB'];
  });
});
