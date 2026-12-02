import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { pushHistory, HISTORY_MAX, PlayHistoryRecord } from './play-history';
import { PlayHistoryService, historyId } from './play-history.service';
import { Track } from '../models/track.model';
import { User } from '../models/user.model';
import { AuthService } from '../services/auth.service';
import { PlayerService } from '../services/player.service';
import { RECORD_STORE, StoreName } from '../storage/record-store';
import { InMemoryRecordStore } from '../testing/in-memory-record-store';

/* UX3 — tests adverses de l'historique « Écoutés récemment ». */

const t = (id: string): Track => ({
  id,
  title: `T ${id}`,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
  createdAt: '2026-01-01T00:00:00Z',
});
const ids = (l: readonly { id: string }[] | undefined) => (l ?? []).map((x) => x.id);

/** Dépôt en mémoire instrumentable : lectures lentes ou en échec. */
class ControlledStore extends InMemoryRecordStore {
  failNextGet = false;
  getGate: Promise<void> | null = null;
  puts: { store: StoreName; value: unknown }[] = [];
  override async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    if (this.getGate) await this.getGate;
    if (this.failNextGet) {
      this.failNextGet = false;
      throw new Error('lecture impossible');
    }
    return super.get<T>(store, id);
  }
  override async put<T>(store: StoreName, value: T): Promise<void> {
    this.puts.push({ store, value: structuredClone(value) });
    return super.put(store, value);
  }
}

describe('pushHistory (UX3, adverse)', () => {
  it('ne garde que les champs d\'affichage (pas de champs supplémentaires de l\'objet Track)', () => {
    const extra = { ...t('a'), secret: 'x' } as Track;
    const [entry] = pushHistory([], extra);
    expect(Object.keys(entry).sort()).toEqual(['createdAt', 'id', 'mimeType', 'originalName', 'size', 'title']);
  });

  it('remonte un doublon en tête au lieu de l\'ajouter, sans modifier la liste source', () => {
    const src = pushHistory(pushHistory(pushHistory([], t('a')), t('b')), t('c'));
    const copy = structuredClone(src);
    const next = pushHistory(src, t('a'));
    expect(ids(next)).toEqual(['a', 'c', 'b']);
    expect(src).toEqual(copy);
  });

  it('limite exactement à 8 et évince le plus ancien', () => {
    let list: ReturnType<typeof pushHistory> = [];
    for (let i = 0; i < HISTORY_MAX; i++) list = pushHistory(list, t(`n${i}`));
    expect(list).toHaveLength(8);
    list = pushHistory(list, t('new'));
    expect(list).toHaveLength(8);
    expect(ids(list)[0]).toBe('new');
    expect(ids(list)).not.toContain('n0');
  });

  it("rejouer un morceau déjà présent dans une liste pleine n'évince personne", () => {
    let list: ReturnType<typeof pushHistory> = [];
    for (let i = 0; i < 8; i++) list = pushHistory(list, t(`n${i}`));
    list = pushHistory(list, t('n0'));
    expect(list).toHaveLength(8);
    expect(new Set(ids(list)).size).toBe(8);
    expect(ids(list)[0]).toBe('n0');
  });
});

describe('PlayHistoryService (UX3, adverse)', () => {
  let store: ControlledStore;
  const currentUser = signal<User | null>(null);
  const currentTrack = signal<Track | null>(null);

  const setup = () => {
    const service = TestBed.inject(PlayHistoryService);
    TestBed.tick();
    return service;
  };
  const play = (track: Track | null) => {
    currentTrack.set(track);
    TestBed.tick();
  };
  const stored = async (owner: string) => store.get<PlayHistoryRecord>('history', historyId(owner));

  beforeEach(() => {
    store = new ControlledStore();
    currentUser.set({ id: 'u1' } as User);
    currentTrack.set(null);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        { provide: RECORD_STORE, useValue: store },
        { provide: AuthService, useValue: { currentUser } },
        { provide: PlayerService, useValue: { currentTrack } },
      ],
    });
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('doublons : rejouer un morceau le remonte en tête (mémoire et IndexedDB)', async () => {
    const s = setup();
    for (const id of ['a', 'b', 'c']) play(t(id));
    play(t('a'));
    await s.settled();
    expect(ids(s.tracks())).toEqual(['a', 'c', 'b']);
    expect(ids((await stored('u1'))?.tracks)).toEqual(['a', 'c', 'b']);
  });

  it('limite 8 en mémoire comme dans le stockage', async () => {
    const s = setup();
    for (let i = 0; i < 12; i++) play(t(`n${i}`));
    await s.settled();
    expect(s.tracks()).toHaveLength(8);
    expect((await stored('u1'))?.tracks).toHaveLength(8);
    expect(ids(s.tracks())[0]).toBe('n11');
  });

  it('écritures concurrentes (appels record rapprochés sans attente) : la dernière écriture contient tout, dans l\'ordre', async () => {
    const s = setup();
    await s.settled();
    const all = ['a', 'b', 'c', 'd', 'e'].map((id) => s.record(t(id)));
    await Promise.all(all);
    await s.settled();
    expect(ids((await stored('u1'))?.tracks)).toEqual(['e', 'd', 'c', 'b', 'a']);
    // Les écritures sont sérialisées : chaque put contient au moins autant d'entrées que le précédent.
    const lengths = store.puts.map((p) => (p.value as PlayHistoryRecord).tracks.length);
    expect([...lengths].sort((x, y) => x - y)).toEqual(lengths);
  });

  it('chargement avant écriture : une lecture pendant le chargement est fusionnée devant l\'historique stocké', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [t('x'), t('y')] });
    let open!: () => void;
    store.getGate = new Promise<void>((r) => (open = r));
    const s = setup();
    // lecture alors que le get est encore bloqué
    play(t('a'));
    expect(ids(s.tracks())).toEqual(['a']);
    open();
    store.getGate = null;
    await s.settled();
    expect(ids(s.tracks())).toEqual(['a', 'x', 'y']);
    expect(ids((await stored('u1'))?.tracks)).toEqual(['a', 'x', 'y']);
  });

  it('chargement : une lecture d\'un morceau déjà stocké n\'est pas dupliquée lors de la fusion', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [t('x'), t('a')] });
    let open!: () => void;
    store.getGate = new Promise<void>((r) => (open = r));
    const s = setup();
    play(t('a'));
    open();
    store.getGate = null;
    await s.settled();
    expect(ids(s.tracks())).toEqual(['a', 'x']);
  });

  it("changement d'utilisateur : isolement strict, aucun morceau de u1 écrit chez u2 et inversement", async () => {
    const s = setup();
    play(t('a'));
    await s.settled();
    currentUser.set({ id: 'u2' } as User);
    TestBed.tick();
    await s.settled();
    expect(s.tracks()).toEqual([]);
    play(t('b'));
    await s.settled();
    expect(ids((await stored('u2'))?.tracks)).toEqual(['b']);
    expect(ids((await stored('u1'))?.tracks)).toEqual(['a']);
    currentUser.set({ id: 'u1' } as User);
    TestBed.tick();
    await s.settled();
    expect(ids(s.tracks())).toEqual(['a']);
  });

  it('changement d\'utilisateur pendant le chargement : la réponse tardive de u1 ne s\'affiche pas chez u2', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [t('x')] });
    let open!: () => void;
    store.getGate = new Promise<void>((r) => (open = r));
    const s = setup();
    currentUser.set({ id: 'u2' } as User);
    TestBed.tick();
    open();
    store.getGate = null;
    await s.settled();
    expect(ids(s.tracks())).toEqual([]);
  });

  it('déconnexion : historique vidé à l\'écran, rien n\'est écrit ensuite', async () => {
    const s = setup();
    play(t('a'));
    await s.settled();
    currentUser.set(null);
    TestBed.tick();
    expect(s.tracks()).toEqual([]);
    const before = store.puts.length;
    play(t('b'));
    await s.settled();
    expect(store.puts.length).toBe(before);
    expect(ids((await stored('u1'))?.tracks)).toEqual(['a']);
  });

  it('un enregistrement stocké pour un autre propriétaire (id forgé) est ignoré', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'intrus', tracks: [t('x')] });
    const s = setup();
    await s.settled();
    expect(s.tracks()).toEqual([]);
  });

  it('un enregistrement stocké sans tableau tracks est ignoré sans planter', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: 'oops' });
    const s = setup();
    await s.settled();
    expect(s.tracks()).toEqual([]);
  });

  it('non-régression : un historique stocké de plus de 8 entrées (ou avec doublons) est affiché tel quel au chargement', async () => {
    const many = Array.from({ length: 12 }, (_, i) => t(`s${i}`));
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [...many, t('s0')] });
    const s = setup();
    await s.settled();
    expect(s.tracks().length).toBeLessThanOrEqual(HISTORY_MAX);
    expect(new Set(ids(s.tracks())).size).toBe(s.tracks().length);
  });

  it('non-régression : des entrées corrompues (null, sans id) dans l\'historique stocké sont propagées (le gabarit lit r.id)', async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [null, { title: 'sans id' }, t('ok')] });
    const s = setup();
    await s.settled();
    expect(s.tracks().every((x) => x && typeof x.id === 'string')).toBe(true);
  });

  it("non-régression : un échec de lecture de l'historique au démarrage, suivi d'une écoute, écrase l'historique stocké", async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [t('x'), t('y')] });
    store.failNextGet = true;
    const s = setup();
    play(t('a'));
    await s.settled();
    // attendu : l'historique existant n'est pas perdu (pas d'écriture tant que le chargement a échoué, ou fusion)
    expect(ids((await stored('u1'))?.tracks)).toEqual(expect.arrayContaining(['x', 'y']));
  });

  it("non-régression : une écoute suivie d'une déconnexion avant la fin de l'écriture n'est jamais persistée", async () => {
    const s = setup();
    await s.settled();
    play(t('a'));
    // déconnexion dans la même tâche (ex. : écriture IndexedDB encore en file)
    currentUser.set(null);
    TestBed.tick();
    await s.settled();
    expect(ids((await stored('u1'))?.tracks)).toEqual(['a']);
  });

  it('IndexedDB indisponible (put rejeté) : l\'historique reste utilisable en mémoire et la file ne se bloque pas', async () => {
    const s = setup();
    await s.settled();
    const put = vi.spyOn(store, 'put').mockRejectedValue(new Error('quota'));
    play(t('a'));
    await s.settled();
    play(t('b'));
    await s.settled();
    expect(ids(s.tracks())).toEqual(['b', 'a']);
    expect(put).toHaveBeenCalledTimes(2);
  });
});
