import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { LibraryIndexService } from './library-index.service';
import { AuthService } from '../services/auth.service';
import { User } from '../models/user.model';
import { Track } from '../models/track.model';

const track = (id: string): Track => ({ id, title: `T${id}`, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size: 1, createdAt: '' });
const pageOf = (page: number, n: number, prefix = 'p') => Array.from({ length: n }, (_, i) => track(`${prefix}${page}-${i}`));

describe('LibraryIndexService (F13)', () => {
  let http: HttpTestingController;
  let s: LibraryIndexService;
  let currentUser: ReturnType<typeof signal<User | null>>;

  const expectPage = (page: number): TestRequest => {
    const req = http.expectOne((r) => r.url === '/api/tracks' && r.params.get('page') === String(page));
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('limit')).toBe('20');
    return req;
  };
  const respond = (req: TestRequest, page: number, items: Track[], pages: number, total = pages * 20) =>
    req.flush({ items, page, limit: 20, total, pages });

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    currentUser = signal<User | null>({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { currentUser } }],
    });
    http = TestBed.inject(HttpTestingController);
    s = TestBed.inject(LibraryIndexService);
    TestBed.tick();
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('état initial vide, non chargé', () => {
    expect(s.tracks()).toEqual([]);
    expect(s.ids().size).toBe(0);
    expect(s.loading()).toBe(false);
    expect(s.loaded()).toBe(false);
    expect(s.error()).toBeNull();
  });

  it('parcourt toutes les pages jusqu’à la dernière et expose tracks/ids/loaded', async () => {
    const p = s.refresh();
    expect(s.loading()).toBe(true);
    respond(expectPage(1), 1, pageOf(1, 20), 3);
    expect(s.loaded()).toBe(false);
    respond(expectPage(2), 2, pageOf(2, 20), 3);
    respond(expectPage(3), 3, pageOf(3, 5), 3);
    const res = await p;
    expect(res!.length).toBe(45);
    expect(s.tracks().length).toBe(45);
    expect(s.ids().has('p3-4')).toBe(true);
    expect(s.loading()).toBe(false);
    expect(s.loaded()).toBe(true);
  });

  it('une seule page', async () => {
    const p = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 3), 1);
    expect((await p)!.length).toBe(3);
  });

  it('bibliothèque vide (pages = 0) : une seule requête, chargé', async () => {
    const p = s.refresh();
    respond(expectPage(1), 1, [], 0, 0);
    expect(await p).toEqual([]);
    expect(s.loaded()).toBe(true);
  });

  it('pages incohérent (pages très grand, page vide) : s’arrête sur une page vide', async () => {
    const p = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 20), 999);
    respond(expectPage(2), 2, [], 999);
    expect((await p)!.length).toBe(20);
    http.expectNone('/api/tracks');
  });

  it('s’arrête au bout de 50 pages même si l’API annonce davantage', async () => {
    const p = s.refresh();
    for (let i = 1; i <= 50; i++) respond(expectPage(i), i, pageOf(i, 20), 1000);
    expect((await p)!.length).toBe(1000);
    expect(s.loaded()).toBe(true);
  });

  it('total qui diminue pendant le parcours : s’arrête à la nouvelle dernière page', async () => {
    const p = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 20), 3);
    respond(expectPage(2), 2, pageOf(2, 10), 2);
    expect((await p)!.length).toBe(30);
  });

  it('erreur HTTP : error, loading faux, résout null, non chargé', async () => {
    const p = s.refresh();
    expectPage(1).flush({ message: 'Serveur indisponible' }, { status: 500, statusText: 'x' });
    expect(await p).toBeNull();
    expect(s.error()).toBe('Serveur indisponible');
    expect(s.loading()).toBe(false);
    expect(s.loaded()).toBe(false);
  });

  it('erreur sans message : texte français par défaut ; un refresh suivant efface l’erreur', async () => {
    const p = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 20), 2);
    expectPage(2).error(new ProgressEvent('error'));
    expect(await p).toBeNull();
    expect(s.error()).toBe('Impossible de charger la bibliothèque.');
    const q = s.refresh();
    expect(s.error()).toBeNull();
    respond(expectPage(1), 1, [], 0);
    await q;
  });

  it('un nouveau refresh annule l’ancien (requête annulée, ancienne promesse null)', async () => {
    const p1 = s.refresh();
    const old = expectPage(1);
    const p2 = s.refresh();
    expect(old.cancelled).toBe(true);
    expect(await p1).toBeNull();
    respond(expectPage(1), 1, pageOf(1, 2, 'n'), 1);
    expect((await p2)!.map((t) => t.id)).toEqual(['n1-0', 'n1-1']);
    expect(s.tracks().length).toBe(2);
  });

  it('un refresh annulé en milieu de parcours ne mélange pas les pistes', async () => {
    const p1 = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 20, 'old'), 2);
    const page2 = expectPage(2);
    const p2 = s.refresh();
    expect(page2.cancelled).toBe(true);
    expect(await p1).toBeNull();
    respond(expectPage(1), 1, pageOf(1, 1, 'new'), 1);
    expect((await p2)!.map((t) => t.id)).toEqual(['new1-0']);
  });

  it('changement d’utilisateur : vidé et requête en cours annulée', async () => {
    const p0 = s.refresh();
    respond(expectPage(1), 1, pageOf(1, 3), 1);
    await p0;
    expect(s.loaded()).toBe(true);
    const p = s.refresh();
    const req = expectPage(1);
    currentUser.set({ id: 'u2', name: 'B', email: 'b@x.fr', createdAt: '' });
    TestBed.tick();
    expect(req.cancelled).toBe(true);
    expect(await p).toBeNull();
    expect(s.tracks()).toEqual([]);
    expect(s.loaded()).toBe(false);
    expect(s.loading()).toBe(false);
  });
});
