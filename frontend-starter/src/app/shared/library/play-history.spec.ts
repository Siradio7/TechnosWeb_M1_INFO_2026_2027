import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { pushHistory, HISTORY_MAX } from './play-history';
import { PlayHistoryService, historyId } from './play-history.service';
import { Track } from '../models/track.model';
import { User } from '../models/user.model';
import { AuthService } from '../services/auth.service';
import { PlayerService } from '../services/player.service';
import { RECORD_STORE } from '../storage/record-store';
import { InMemoryRecordStore } from '../testing/in-memory-record-store';

const t = (id: string): Track => ({ id, title: `T ${id}`, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '2026-01-01T00:00:00Z' });

describe('pushHistory', () => {
  it('ajoute en tête, sans doublon, borné à 8', () => {
    let list = pushHistory([], t('a'));
    list = pushHistory(list, t('b'));
    list = pushHistory(list, t('a'));
    expect(list.map((x) => x.id)).toEqual(['a', 'b']);
    for (let i = 0; i < 12; i++) list = pushHistory(list, t(`n${i}`));
    expect(list.length).toBe(HISTORY_MAX);
    expect(list[0].id).toBe('n11');
  });
});

describe('PlayHistoryService', () => {
  let store: InMemoryRecordStore;
  const currentUser = signal<User | null>(null);
  const currentTrack = signal<Track | null>(null);

  beforeEach(() => {
    store = new InMemoryRecordStore();
    currentUser.set({ id: 'u1' } as User);
    currentTrack.set(null);
    TestBed.configureTestingModule({
      providers: [
        { provide: RECORD_STORE, useValue: store },
        { provide: AuthService, useValue: { currentUser } },
        { provide: PlayerService, useValue: { currentTrack } },
      ],
    });
  });
  afterEach(() => TestBed.resetTestingModule());

  it('enregistre les morceaux lus dans IndexedDB par utilisateur', async () => {
    const service = TestBed.inject(PlayHistoryService);
    TestBed.tick();
    currentTrack.set(t('a'));
    TestBed.tick();
    currentTrack.set(t('b'));
    TestBed.tick();
    await service.settled();
    expect(service.tracks().map((x) => x.id)).toEqual(['b', 'a']);
    const rec = await store.get<{ ownerId: string; tracks: Track[] }>('history', historyId('u1'));
    expect(rec?.ownerId).toBe('u1');
    expect(rec?.tracks.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it("recharge l'historique stocké et l'isole par utilisateur", async () => {
    await store.put('history', { id: historyId('u1'), ownerId: 'u1', tracks: [t('x')] });
    const service = TestBed.inject(PlayHistoryService);
    TestBed.tick();
    await service.settled();
    expect(service.tracks().map((x) => x.id)).toEqual(['x']);
    currentUser.set({ id: 'u2' } as User);
    TestBed.tick();
    await service.settled();
    expect(service.tracks()).toEqual([]);
  });

  it("n'enregistre rien sans utilisateur connecté", async () => {
    currentUser.set(null);
    const service = TestBed.inject(PlayHistoryService);
    TestBed.tick();
    await service.record(t('a'));
    expect(service.tracks()).toEqual([]);
  });
});
