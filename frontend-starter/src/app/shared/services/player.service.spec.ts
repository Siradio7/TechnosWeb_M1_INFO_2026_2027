import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { PlayerService } from './player.service';
import { AudioEngineService } from '../audio/audio-engine.service';
import { Track } from '../models/track.model';
import { installFakeAudioContext } from '../testing/fake-audio-context';

const t = (id: string): Track => ({
  id,
  title: `Titre ${id}`,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
});

const flush = () => new Promise<void>((r) => setTimeout(r));

describe('PlayerService', () => {
  let restoreAudio: () => void;
  let service: PlayerService;
  let engine: AudioEngineService;
  let httpMock: HttpTestingController;
  let playSpy: ReturnType<typeof vi.fn>;
  let pauseSpy: ReturnType<typeof vi.fn>;
  let createUrl: ReturnType<typeof vi.fn>;
  let revokeUrl: ReturnType<typeof vi.fn>;
  let urlCounter: number;
  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };

  const deck = () => engine.decks[0];

  /** Attend le démarrage du moteur puis répond à la requête audio de la piste. */
  async function respond(id: string): Promise<void> {
    await flush();
    httpMock.expectOne(`/api/tracks/${id}/audio`).flush(new Blob(['audio']));
    await flush();
  }

  /** Remplace la file par les pistes données et charge la piste startIndex. */
  async function startQueue(ids: string[], startIndex = 0): Promise<void> {
    service.playQueue(ids.map(t), startIndex);
    await respond(ids[startIndex]);
  }

  function setDuration(value: number, event = 'loadedmetadata'): void {
    Object.defineProperty(deck(), 'duration', { value, configurable: true });
    deck().dispatchEvent(new Event(event));
  }

  function setCurrentTime(value: number): void {
    Object.defineProperty(deck(), 'currentTime', { value, configurable: true, writable: true });
    deck().dispatchEvent(new Event('timeupdate'));
  }

  beforeEach(() => {
    restoreAudio = installFakeAudioContext();
    playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined) as unknown as ReturnType<typeof vi.fn>;
    pauseSpy = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => undefined) as unknown as ReturnType<typeof vi.fn>;
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => undefined);
    urlCounter = 0;
    createUrl = vi.fn(() => `blob:url-${++urlCounter}`);
    revokeUrl = vi.fn();
    URL.createObjectURL = createUrl as unknown as typeof URL.createObjectURL;
    URL.revokeObjectURL = revokeUrl as unknown as typeof URL.revokeObjectURL;
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(PlayerService);
    engine = TestBed.inject(AudioEngineService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
    restoreAudio();
  });

  describe('état initial', () => {
    it('expose une file vide et aucun index courant', () => {
      expect(service.queue()).toEqual([]);
      expect(service.currentIndex()).toBe(-1);
      expect(service.currentTrack()).toBeNull();
      expect(service.isPlaying()).toBe(false);
      expect(service.loading()).toBe(false);
      expect(service.error()).toBeNull();
      expect(service.currentTime()).toBe(0);
      expect(service.duration()).toBe(0);
      expect(service.shuffle()).toBe(false);
      expect(service.repeat()).toBe('off');
      expect(service.hasNext()).toBe(false);
      expect(service.hasPrevious()).toBe(false);
    });
  });

  describe('chargement', () => {
    it('démarre le moteur avant la requête puis joue le blob reçu', async () => {
      const ensure = vi.spyOn(engine, 'ensureStarted');
      service.playTrack(t('a'));
      expect(service.loading()).toBe(true);
      expect(ensure).toHaveBeenCalled();
      httpMock.expectNone('/api/tracks/a/audio');
      await flush();
      const req = httpMock.expectOne('/api/tracks/a/audio');
      expect(req.request.responseType).toBe('blob');
      const blob = new Blob(['audio']);
      req.flush(blob);
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(createUrl.mock.calls[0][0]).toBeInstanceOf(Blob);
      expect(deck().src).toBe('blob:url-1');
      expect(playSpy).toHaveBeenCalledTimes(1);
      expect(service.loading()).toBe(false);
      expect(service.currentTrack()?.id).toBe('a');
    });

    it("révoque l'ancienne ObjectURL lors du changement de piste", async () => {
      await startQueue(['a', 'b']);
      expect(revokeUrl).not.toHaveBeenCalled();
      service.next();
      await respond('b');
      expect(revokeUrl).toHaveBeenCalledWith('blob:url-1');
      expect(deck().src).toBe('blob:url-2');
    });

    it('ignore une réponse obsolète (autre piste demandée entre-temps) sans créer d’ObjectURL', async () => {
      service.playTrack(t('a'));
      await flush();
      const reqA = httpMock.expectOne('/api/tracks/a/audio');
      service.playTrack(t('b'));
      await flush();
      const reqB = httpMock.expectOne('/api/tracks/b/audio');
      // La requête obsolète est annulée : elle ne peut plus créer d'ObjectURL.
      expect(reqA.cancelled).toBe(true);
      expect(createUrl).not.toHaveBeenCalled();
      expect(playSpy).not.toHaveBeenCalled();
      expect(service.loading()).toBe(true);
      reqB.flush(new Blob(['b']));
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(deck().src).toBe('blob:url-1');
      expect(service.currentTrack()?.id).toBe('b');
      expect(service.loading()).toBe(false);
    });

    it('deux playTrack synchrones : seule la dernière piste est demandée', async () => {
      service.playTrack(t('a'));
      service.playTrack(t('b'));
      await flush();
      httpMock.expectNone('/api/tracks/a/audio');
      httpMock.expectOne('/api/tracks/b/audio').flush(new Blob(['b']));
      expect(createUrl).toHaveBeenCalledTimes(1);
      expect(service.currentTrack()?.id).toBe('b');
    });

    it('une erreur obsolète est ignorée', async () => {
      service.playTrack(t('a'));
      await flush();
      const reqA = httpMock.expectOne('/api/tracks/a/audio');
      service.playTrack(t('b'));
      await flush();
      expect(reqA.cancelled).toBe(true);
      expect(service.error()).toBeNull();
      expect(service.loading()).toBe(true);
      httpMock.expectOne('/api/tracks/b/audio').flush(new Blob(['b']));
    });

    it('erreur HTTP → loading false et message d’erreur', async () => {
      service.playTrack(t('a'));
      await flush();
      httpMock.expectOne('/api/tracks/a/audio').flush(new Blob(['x']), { status: 404, statusText: 'Not Found' });
      expect(service.loading()).toBe(false);
      expect(service.error()).not.toBeNull();
      expect(createUrl).not.toHaveBeenCalled();
      expect(playSpy).not.toHaveBeenCalled();
      expect(service.currentTrack()?.id).toBe('a');
    });

    it("l'erreur est effacée au chargement suivant", async () => {
      service.playQueue([t('a'), t('b')], 0);
      await flush();
      httpMock.expectOne('/api/tracks/a/audio').flush(new Blob(['x']), { status: 500, statusText: 'Error' });
      expect(service.error()).not.toBeNull();
      service.next();
      expect(service.error()).toBeNull();
      await respond('b');
      expect(service.error()).toBeNull();
    });

    it('un refus de play() renseigne error', async () => {
      playSpy.mockRejectedValueOnce(new Error('NotAllowedError'));
      await startQueue(['a']);
      expect(service.error()).not.toBeNull();
    });

    it('une réponse arrivant après removeFromQueue de la piste en cours est ignorée', async () => {
      service.playTrack(t('a'));
      await flush();
      const req = httpMock.expectOne('/api/tracks/a/audio');
      service.removeFromQueue('a');
      expect(req.cancelled).toBe(true);
      expect(createUrl).not.toHaveBeenCalled();
      expect(playSpy).not.toHaveBeenCalled();
      expect(service.loading()).toBe(false);
    });
  });

  describe('playTrack / playQueue / enqueue', () => {
    it('playTrack sur file vide → position 0', async () => {
      service.playTrack(t('a'));
      expect(service.queue().map((x) => x.id)).toEqual(['a']);
      expect(service.currentIndex()).toBe(0);
      await respond('a');
    });

    it('playTrack insère juste après la piste courante', async () => {
      await startQueue(['a', 'b', 'c'], 1);
      service.playTrack(t('d'));
      expect(service.queue().map((x) => x.id)).toEqual(['a', 'b', 'd', 'c']);
      expect(service.currentIndex()).toBe(2);
      await respond('d');
      expect(service.currentTrack()?.id).toBe('d');
    });

    it('playTrack sur file non vide sans piste courante → insère en tête', () => {
      service.enqueue(t('a'));
      service.enqueue(t('b'));
      service.playTrack(t('c'));
      expect(service.queue().map((x) => x.id)).toEqual(['c', 'a', 'b']);
      expect(service.currentIndex()).toBe(0);
    });

    it('playTrack sur une piste déjà en file → va à son index sans doublon', async () => {
      await startQueue(['a', 'b', 'c']);
      service.playTrack({ ...t('c'), title: 'autre objet, même id' });
      expect(service.queue().map((x) => x.id)).toEqual(['a', 'b', 'c']);
      expect(service.currentIndex()).toBe(2);
      await respond('c');
    });

    it('playQueue remplace la file et démarre à l’index demandé', async () => {
      service.enqueue(t('z'));
      service.playQueue([t('a'), t('b'), t('c')], 2);
      expect(service.queue().map((x) => x.id)).toEqual(['a', 'b', 'c']);
      expect(service.currentIndex()).toBe(2);
      await respond('c');
    });

    it('playQueue avec index hors bornes → aucune lecture', async () => {
      service.playQueue([t('a')], 5);
      expect(service.currentIndex()).toBe(-1);
      await flush();
      httpMock.expectNone('/api/tracks/a/audio');
    });

    it('enqueue ajoute en fin, sans doublon, sans démarrer la lecture', async () => {
      await startQueue(['a']);
      service.enqueue(t('b'));
      service.enqueue(t('b'));
      service.enqueue(t('a'));
      expect(service.queue().map((x) => x.id)).toEqual(['a', 'b']);
      expect(service.currentIndex()).toBe(0);
      await flush();
      httpMock.expectNone('/api/tracks/b/audio');
    });

    it('enqueue sur file vide ne sélectionne rien', async () => {
      service.enqueue(t('a'));
      expect(service.currentIndex()).toBe(-1);
      expect(service.currentTrack()).toBeNull();
      await flush();
      httpMock.expectNone('/api/tracks/a/audio');
    });
  });

  describe('removeFromQueue', () => {
    it('retirer la piste en cours arrête la lecture et libère l’ObjectURL', async () => {
      await startQueue(['a', 'b']);
      deck().dispatchEvent(new Event('play'));
      pauseSpy.mockClear();
      service.removeFromQueue('a');
      expect(pauseSpy).toHaveBeenCalled();
      expect(deck().hasAttribute('src')).toBe(false);
      expect(revokeUrl).toHaveBeenCalledWith('blob:url-1');
      expect(service.currentIndex()).toBe(-1);
      expect(service.currentTrack()).toBeNull();
      expect(service.isPlaying()).toBe(false);
      expect(service.queue().map((x) => x.id)).toEqual(['b']);
    });

    it('retirer une piste avant la courante décrémente l’index', async () => {
      await startQueue(['a', 'b', 'c'], 2);
      service.removeFromQueue('a');
      expect(service.currentIndex()).toBe(1);
      expect(service.currentTrack()?.id).toBe('c');
      expect(revokeUrl).not.toHaveBeenCalled();
    });

    it('retirer une piste après la courante conserve l’index', async () => {
      await startQueue(['a', 'b', 'c'], 1);
      service.removeFromQueue('c');
      expect(service.currentIndex()).toBe(1);
      expect(service.currentTrack()?.id).toBe('b');
    });

    it('retirer une piste absente ne change rien', async () => {
      await startQueue(['a']);
      service.removeFromQueue('zzz');
      expect(service.queue().length).toBe(1);
      expect(service.currentIndex()).toBe(0);
    });

    it('retirer une piste sans piste courante', () => {
      service.enqueue(t('a'));
      service.enqueue(t('b'));
      service.removeFromQueue('a');
      expect(service.currentIndex()).toBe(-1);
      expect(service.queue().map((x) => x.id)).toEqual(['b']);
    });
  });

  describe('next() manuel', () => {
    it('passe à la piste suivante', async () => {
      await startQueue(['a', 'b']);
      service.next();
      expect(service.currentIndex()).toBe(1);
      await respond('b');
    });

    it('fin de file + repeat off → ne fait rien', async () => {
      await startQueue(['a', 'b'], 1);
      expect(service.hasNext()).toBe(false);
      service.next();
      expect(service.currentIndex()).toBe(1);
      await flush();
      httpMock.expectNone(() => true);
    });

    it('fin de file + repeat all → revient au début', async () => {
      await startQueue(['a', 'b'], 1);
      service.cycleRepeat();
      expect(service.hasNext()).toBe(true);
      service.next();
      expect(service.currentIndex()).toBe(0);
      await respond('a');
    });

    it("repeat one n'empêche pas le next manuel", async () => {
      await startQueue(['a', 'b']);
      service.cycleRepeat();
      service.cycleRepeat();
      expect(service.repeat()).toBe('one');
      service.next();
      expect(service.currentIndex()).toBe(1);
      await respond('b');
    });

    it('shuffle : ne retombe jamais sur l’index courant et reste dans la file', async () => {
      const ids = ['a', 'b', 'c', 'd'];
      const randoms = [0, 0.2, 0.34, 0.5, 0.67, 0.99, 0.999999];
      service.toggleShuffle();
      for (let start = 0; start < ids.length; start++) {
        for (const r of randoms) {
          service.playQueue(ids.map(t), start);
          await flush();
          httpMock.match(() => true);
          vi.spyOn(Math, 'random').mockReturnValue(r);
          service.next();
          const idx = service.currentIndex();
          expect(idx).not.toBe(start);
          expect(idx).toBeGreaterThanOrEqual(0);
          expect(idx).toBeLessThan(ids.length);
          await flush();
          httpMock.match(() => true);
        }
      }
    });

    it('shuffle : tous les autres index sont atteignables', async () => {
      const ids = ['a', 'b', 'c', 'd'];
      service.toggleShuffle();
      const reached = new Set<number>();
      for (const r of [0, 0.34, 0.67, 0.99]) {
        service.playQueue(ids.map(t), 1);
        await flush();
        httpMock.match(() => true);
        vi.spyOn(Math, 'random').mockReturnValue(r);
        service.next();
        reached.add(service.currentIndex());
        await flush();
        httpMock.match(() => true);
      }
      expect([...reached].sort()).toEqual([0, 2, 3]);
    });

    it('shuffle sans piste courante : la dernière piste est atteignable', async () => {
      service.enqueue(t('a'));
      service.enqueue(t('b'));
      service.enqueue(t('c'));
      service.toggleShuffle();
      vi.spyOn(Math, 'random').mockReturnValue(0.99);
      service.next();
      expect(service.currentIndex()).toBe(2);
      await flush();
      httpMock.match(() => true);
    });

    it('shuffle avec une seule piste → logique séquentielle', async () => {
      await startQueue(['a']);
      service.toggleShuffle();
      expect(service.hasNext()).toBe(false);
      service.next();
      expect(service.currentIndex()).toBe(0);
      await flush();
      httpMock.expectNone(() => true);
    });
  });

  describe("événement 'ended'", () => {
    it('repeat one → rejoue la même piste depuis 0 sans nouvelle requête', async () => {
      await startQueue(['a', 'b']);
      service.cycleRepeat();
      service.cycleRepeat();
      setCurrentTime(100);
      playSpy.mockClear();
      deck().dispatchEvent(new Event('ended'));
      expect(service.currentIndex()).toBe(0);
      expect(deck().currentTime).toBe(0);
      expect(service.currentTime()).toBe(0);
      expect(playSpy).toHaveBeenCalledTimes(1);
      await flush();
      httpMock.expectNone(() => true);
    });

    it('repeat off → piste suivante', async () => {
      await startQueue(['a', 'b']);
      deck().dispatchEvent(new Event('ended'));
      expect(service.currentIndex()).toBe(1);
      await respond('b');
    });

    it('fin de file + repeat off → isPlaying false, piste toujours sélectionnée', async () => {
      await startQueue(['a', 'b'], 1);
      deck().dispatchEvent(new Event('play'));
      expect(service.isPlaying()).toBe(true);
      deck().dispatchEvent(new Event('ended'));
      expect(service.isPlaying()).toBe(false);
      expect(service.currentIndex()).toBe(1);
      expect(service.currentTrack()?.id).toBe('b');
      await flush();
      httpMock.expectNone(() => true);
    });

    it('fin de file + repeat all → première piste', async () => {
      await startQueue(['a', 'b'], 1);
      service.cycleRepeat();
      deck().dispatchEvent(new Event('ended'));
      expect(service.currentIndex()).toBe(0);
      await respond('a');
    });

    it('shuffle → index aléatoire différent du courant', async () => {
      await startQueue(['a', 'b', 'c'], 1);
      service.toggleShuffle();
      vi.spyOn(Math, 'random').mockReturnValue(0.6);
      deck().dispatchEvent(new Event('ended'));
      expect(service.currentIndex()).toBe(2);
      await respond('c');
    });

    it("un 'ended' de l'ancienne piste pendant le chargement de la suivante ne saute pas de piste", async () => {
      await startQueue(['a', 'b', 'c']);
      service.next(); // chargement de b en cours, a continue de jouer sur la platine
      expect(service.currentIndex()).toBe(1);
      deck().dispatchEvent(new Event('ended')); // fin de a
      expect(service.currentIndex()).toBe(1);
      await flush();
      httpMock.match(() => true);
    });
  });

  describe('previous()', () => {
    it('currentTime > 3 → revient au début de la piste', async () => {
      await startQueue(['a', 'b'], 1);
      setDuration(120);
      setCurrentTime(10);
      service.previous();
      expect(service.currentIndex()).toBe(1);
      expect(deck().currentTime).toBe(0);
      expect(service.currentTime()).toBe(0);
      await flush();
      httpMock.expectNone(() => true);
    });

    it('currentTime <= 3 → piste précédente', async () => {
      await startQueue(['a', 'b'], 1);
      setCurrentTime(2);
      service.previous();
      expect(service.currentIndex()).toBe(0);
      await respond('a');
    });

    it('index 0 + repeat all → dernière piste', async () => {
      await startQueue(['a', 'b', 'c']);
      service.cycleRepeat();
      expect(service.hasPrevious()).toBe(true);
      service.previous();
      expect(service.currentIndex()).toBe(2);
      await respond('c');
    });

    it('index 0 + repeat off → seek(0)', async () => {
      await startQueue(['a', 'b']);
      expect(service.hasPrevious()).toBe(false);
      setDuration(120);
      setCurrentTime(2);
      service.previous();
      expect(service.currentIndex()).toBe(0);
      expect(deck().currentTime).toBe(0);
      await flush();
      httpMock.expectNone(() => true);
    });
  });

  describe('seek / modes / reset', () => {
    it('seek est borné dans [0, duration]', async () => {
      await startQueue(['a']);
      setDuration(120);
      service.seek(30);
      expect(service.currentTime()).toBe(30);
      expect(deck().currentTime).toBe(30);
      service.seek(-5);
      expect(service.currentTime()).toBe(0);
      service.seek(500);
      expect(service.currentTime()).toBe(120);
      service.seek(Number.NaN);
      expect(service.currentTime()).toBe(0);
    });

    it('cycleRepeat : off → all → one → off', () => {
      expect(service.repeat()).toBe('off');
      service.cycleRepeat();
      expect(service.repeat()).toBe('all');
      service.cycleRepeat();
      expect(service.repeat()).toBe('one');
      service.cycleRepeat();
      expect(service.repeat()).toBe('off');
    });

    it('toggleShuffle bascule le mode aléatoire', () => {
      service.toggleShuffle();
      expect(service.shuffle()).toBe(true);
      service.toggleShuffle();
      expect(service.shuffle()).toBe(false);
    });

    it('reset arrête la lecture et vide la file', async () => {
      await startQueue(['a', 'b']);
      service.toggleShuffle();
      service.cycleRepeat();
      service.reset();
      expect(service.queue()).toEqual([]);
      expect(service.currentIndex()).toBe(-1);
      expect(service.currentTrack()).toBeNull();
      expect(service.isPlaying()).toBe(false);
      expect(revokeUrl).toHaveBeenCalledWith('blob:url-1');
      expect(deck().hasAttribute('src')).toBe(false);
      expect(service.shuffle()).toBe(false);
      expect(service.repeat()).toBe('off');
    });

    it('togglePlay sans piste courante lance la première piste de la file', async () => {
      service.enqueue(t('a'));
      service.togglePlay();
      expect(service.currentIndex()).toBe(0);
      await respond('a');
    });

    it('togglePlay met en pause puis relance', async () => {
      await startQueue(['a']);
      Object.defineProperty(deck(), 'paused', { value: false, configurable: true });
      pauseSpy.mockClear();
      service.togglePlay();
      expect(pauseSpy).toHaveBeenCalledTimes(1);
      Object.defineProperty(deck(), 'paused', { value: true, configurable: true });
      playSpy.mockClear();
      service.togglePlay();
      await flush();
      expect(playSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('écouteurs de la platine', () => {
    it('play / pause → isPlaying', () => {
      deck().dispatchEvent(new Event('play'));
      expect(service.isPlaying()).toBe(true);
      deck().dispatchEvent(new Event('pause'));
      expect(service.isPlaying()).toBe(false);
    });

    it('timeupdate → currentTime', () => {
      setCurrentTime(42.5);
      expect(service.currentTime()).toBe(42.5);
    });

    it('loadedmetadata / durationchange → duration (0 si NaN ou Infinity)', () => {
      setDuration(180);
      expect(service.duration()).toBe(180);
      setDuration(Number.NaN, 'durationchange');
      expect(service.duration()).toBe(0);
      setDuration(90, 'durationchange');
      expect(service.duration()).toBe(90);
      setDuration(Number.POSITIVE_INFINITY);
      expect(service.duration()).toBe(0);
    });

    it("pas d'écouteurs en double après plusieurs chargements", async () => {
      await startQueue(['a', 'b', 'c']);
      service.next();
      await respond('b');
      service.next();
      await respond('c');
      service.cycleRepeat();
      service.cycleRepeat(); // one
      playSpy.mockClear();
      deck().dispatchEvent(new Event('ended'));
      expect(playSpy).toHaveBeenCalledTimes(1);
    });

    it('les écouteurs passent sur le nouvel élément après engine.close()', async () => {
      await startQueue(['a', 'b']);
      const oldDeck = deck();
      await engine.close();
      const newDeck = deck();
      expect(newDeck).not.toBe(oldDeck);

      service.playTrack(t('b'));
      await respond('b');
      expect(newDeck.src).toBe('blob:url-2');

      newDeck.dispatchEvent(new Event('play'));
      expect(service.isPlaying()).toBe(true);
      oldDeck.dispatchEvent(new Event('pause'));
      expect(service.isPlaying()).toBe(true);
      newDeck.dispatchEvent(new Event('pause'));
      expect(service.isPlaying()).toBe(false);

      oldDeck.dispatchEvent(new Event('ended'));
      expect(service.currentIndex()).toBe(1);
      await flush();
      httpMock.expectNone(() => true);
    });
  });
});
