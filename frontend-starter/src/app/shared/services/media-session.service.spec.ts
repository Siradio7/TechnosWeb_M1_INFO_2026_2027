import { describe, it, expect, beforeEach, afterEach, vi, Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MediaSessionService } from './media-session.service';
import { PlayerService } from './player.service';
import { Track } from '../models/track.model';

const track: Track = {
  id: 'a',
  title: 'Blues en La',
  originalName: 'a.mp3',
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
};
const track2: Track = { ...track, id: 'b', title: 'Funk en Mi' };

const ALL_ACTIONS = ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekbackward', 'seekforward'];

function createPlayerDouble() {
  const isPlaying = signal(false);
  return {
    queue: signal<readonly Track[]>([]),
    currentTrack: signal<Track | null>(null),
    isPlaying,
    currentTime: signal(0),
    duration: signal(0),
    playbackRate: signal(1),
    togglePlay: vi.fn(() => isPlaying.update((p) => !p)),
    seek: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
  };
}

interface FakeSession {
  metadata: unknown;
  playbackState: string;
  setActionHandler: Mock;
  setPositionState: Mock;
}

class FakeMediaMetadata {
  constructor(init: Record<string, unknown>) {
    Object.assign(this, init);
  }
}

const g = globalThis as unknown as { MediaMetadata?: unknown };

function installSession(): FakeSession {
  const fake: FakeSession = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn(),
    setPositionState: vi.fn(),
  };
  Object.defineProperty(navigator, 'mediaSession', { value: fake, configurable: true });
  g.MediaMetadata = FakeMediaMetadata;
  return fake;
}

function uninstallSession(): void {
  delete (navigator as unknown as Record<string, unknown>)['mediaSession'];
  delete g.MediaMetadata;
}

/** Dernier handler enregistré pour l'action donnée. */
function handler(session: FakeSession, action: string): ((d: Record<string, unknown>) => void) | null {
  const calls = session.setActionHandler.mock.calls.filter((c) => c[0] === action);
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][1];
}

describe('MediaSessionService', () => {
  let player: ReturnType<typeof createPlayerDouble>;

  const setup = () => {
    TestBed.configureTestingModule({ providers: [{ provide: PlayerService, useValue: player }] });
    const s = TestBed.inject(MediaSessionService);
    TestBed.tick();
    return s;
  };

  beforeEach(() => {
    player = createPlayerDouble();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    uninstallSession();
    vi.restoreAllMocks();
  });

  describe('sans API Media Session', () => {
    it("s'instancie sans erreur et sans rien faire", () => {
      expect('mediaSession' in navigator).toBe(false);
      const service = setup();
      player.currentTrack.set(track);
      player.isPlaying.set(true);
      player.duration.set(100);
      expect(() => TestBed.tick()).not.toThrow();
      expect(() => service.ngOnDestroy()).not.toThrow();
    });
  });

  describe('avec API Media Session', () => {
    let session: FakeSession;

    beforeEach(() => {
      session = installSession();
    });

    it('enregistre un handler pour chaque action', () => {
      setup();
      const registered = session.setActionHandler.mock.calls.map((c) => c[0]);
      expect(registered.sort()).toEqual([...ALL_ACTIONS].sort());
      for (const call of session.setActionHandler.mock.calls) expect(typeof call[1]).toBe('function');
    });

    it('play ne bascule que si la lecture est en pause (idempotent)', () => {
      setup();
      const play = handler(session, 'play')!;
      play({ action: 'play' });
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
      expect(player.isPlaying()).toBe(true);
      play({ action: 'play' });
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
    });

    it('pause ne bascule que si la lecture est en cours (idempotent)', () => {
      setup();
      const pause = handler(session, 'pause')!;
      pause({ action: 'pause' });
      expect(player.togglePlay).not.toHaveBeenCalled();
      player.isPlaying.set(true);
      pause({ action: 'pause' });
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
      pause({ action: 'pause' });
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
    });

    it('nexttrack et previoustrack délèguent au lecteur', () => {
      setup();
      handler(session, 'nexttrack')!({ action: 'nexttrack' });
      handler(session, 'previoustrack')!({ action: 'previoustrack' });
      expect(player.next).toHaveBeenCalledTimes(1);
      expect(player.previous).toHaveBeenCalledTimes(1);
    });

    it('seekto utilise seekTime et ignore un seekTime absent', () => {
      setup();
      const seekto = handler(session, 'seekto')!;
      seekto({ action: 'seekto', seekTime: 42 });
      expect(player.seek).toHaveBeenCalledWith(42);
      seekto({ action: 'seekto' });
      expect(player.seek).toHaveBeenCalledTimes(1);
    });

    it('seekto accepte seekTime = 0', () => {
      setup();
      handler(session, 'seekto')!({ action: 'seekto', seekTime: 0 });
      expect(player.seek).toHaveBeenCalledWith(0);
    });

    it('seekbackward/seekforward utilisent seekOffset ou 10 s par défaut', () => {
      setup();
      player.currentTime.set(50);
      handler(session, 'seekbackward')!({ action: 'seekbackward' });
      handler(session, 'seekforward')!({ action: 'seekforward' });
      handler(session, 'seekbackward')!({ action: 'seekbackward', seekOffset: 3 });
      handler(session, 'seekforward')!({ action: 'seekforward', seekOffset: 7 });
      expect(player.seek.mock.calls.map((c) => c[0])).toEqual([40, 60, 47, 57]);
    });

    it('une action non supportée qui lève n\'empêche pas les autres', () => {
      session.setActionHandler.mockImplementation((action: string) => {
        if (action === 'seekto' || action === 'play') throw new TypeError('unsupported');
      });
      expect(() => setup()).not.toThrow();
      const registered = session.setActionHandler.mock.calls.map((c) => c[0]);
      expect(registered.sort()).toEqual([...ALL_ACTIONS].sort());
      // les effets ont tout de même été créés
      player.currentTrack.set(track);
      TestBed.tick();
      expect(session.metadata).toBeInstanceOf(FakeMediaMetadata);
    });

    it('les métadonnées suivent la piste courante', () => {
      setup();
      expect(session.metadata).toBeNull();
      player.currentTrack.set(track);
      TestBed.tick();
      expect(session.metadata).toBeInstanceOf(FakeMediaMetadata);
      expect(session.metadata).toMatchObject({
        title: 'Blues en La',
        artist: 'Guitar Practice Cloud',
        album: 'Bibliothèque',
      });
      player.currentTrack.set(track2);
      TestBed.tick();
      expect(session.metadata).toMatchObject({ title: 'Funk en Mi' });
      player.currentTrack.set(null);
      TestBed.tick();
      expect(session.metadata).toBeNull();
    });

    it("n'échoue pas si MediaMetadata n'existe pas", () => {
      delete g.MediaMetadata;
      setup();
      player.currentTrack.set(track);
      expect(() => TestBed.tick()).not.toThrow();
    });

    it('playbackState suit isPlaying et la piste courante', () => {
      setup();
      expect(session.playbackState).toBe('none');
      player.currentTrack.set(track);
      TestBed.tick();
      expect(session.playbackState).toBe('paused');
      player.isPlaying.set(true);
      TestBed.tick();
      expect(session.playbackState).toBe('playing');
      player.isPlaying.set(false);
      TestBed.tick();
      expect(session.playbackState).toBe('paused');
      player.currentTrack.set(null);
      TestBed.tick();
      expect(session.playbackState).toBe('none');
    });

    it('setPositionState reçoit durée, position et vitesse 1', () => {
      setup();
      player.duration.set(120);
      player.currentTime.set(30);
      TestBed.tick();
      expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 120, position: 30, playbackRate: 1 });
      // F10 : une vitesse différente de 1 est transmise telle quelle.
      player.playbackRate.set(0.85);
      TestBed.tick();
      expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 120, position: 30, playbackRate: 0.85 });
    });

    it('F10 : un changement de vitesse seul met à jour setPositionState (vitesse réelle, position conservée)', () => {
      setup();
      player.duration.set(200);
      player.currentTime.set(50);
      TestBed.tick();
      session.setPositionState.mockClear();
      player.playbackRate.set(1.25);
      TestBed.tick();
      expect(session.setPositionState).toHaveBeenCalledTimes(1);
      expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 50, playbackRate: 1.25 });
      player.playbackRate.set(1);
      TestBed.tick();
      expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 200, position: 50, playbackRate: 1 });
    });

    it('F10 : vitesse inchangée → pas de nouvel appel (pas de boucle)', () => {
      setup();
      player.duration.set(200);
      player.currentTime.set(50);
      TestBed.tick();
      session.setPositionState.mockClear();
      player.playbackRate.set(1);
      TestBed.tick();
      TestBed.tick();
      expect(session.setPositionState).not.toHaveBeenCalled();
    });

    it('F10 : vitesse ≠ 1 mais durée nulle → pas d\'appel', () => {
      setup();
      player.playbackRate.set(0.5);
      TestBed.tick();
      expect(session.setPositionState).not.toHaveBeenCalled();
    });

    it('la position est bornée à la durée', () => {
      setup();
      player.duration.set(100);
      player.currentTime.set(150);
      TestBed.tick();
      expect(session.setPositionState).toHaveBeenLastCalledWith({ duration: 100, position: 100, playbackRate: 1 });
    });

    it.each([0, -1, Infinity, NaN])('setPositionState non appelé pour duration = %s', (d) => {
      setup();
      player.duration.set(d);
      player.currentTime.set(5);
      TestBed.tick();
      expect(session.setPositionState).not.toHaveBeenCalled();
    });

    it('une erreur de setPositionState est absorbée', () => {
      session.setPositionState.mockImplementation(() => {
        throw new TypeError('bad position');
      });
      setup();
      player.duration.set(100);
      player.currentTime.set(10);
      expect(() => TestBed.tick()).not.toThrow();
      expect(session.setPositionState).toHaveBeenCalled();
    });

    it("pas d'erreur si setPositionState n'existe pas", () => {
      (session as unknown as Record<string, unknown>)['setPositionState'] = undefined;
      setup();
      player.duration.set(100);
      expect(() => TestBed.tick()).not.toThrow();
    });

    it('ngOnDestroy remet les handlers à null, metadata à null, playbackState à none et coupe les effets', () => {
      const service = setup();
      player.currentTrack.set(track);
      player.isPlaying.set(true);
      player.duration.set(100);
      TestBed.tick();
      session.setActionHandler.mockClear();
      session.setPositionState.mockClear();

      service.ngOnDestroy();
      expect(session.setActionHandler.mock.calls.map((c) => c[0]).sort()).toEqual([...ALL_ACTIONS].sort());
      for (const call of session.setActionHandler.mock.calls) expect(call[1]).toBeNull();
      expect(session.metadata).toBeNull();
      expect(session.playbackState).toBe('none');

      player.currentTrack.set(track2);
      player.currentTime.set(20);
      TestBed.tick();
      expect(session.metadata).toBeNull();
      expect(session.playbackState).toBe('none');
      expect(session.setPositionState).not.toHaveBeenCalled();
    });

    it('ngOnDestroy tolère un setActionHandler qui lève', () => {
      const service = setup();
      session.setActionHandler.mockImplementation(() => {
        throw new TypeError('unsupported');
      });
      expect(() => service.ngOnDestroy()).not.toThrow();
      expect(session.playbackState).toBe('none');
    });

    it("la destruction de l'injecteur (resetTestingModule) appelle ngOnDestroy", () => {
      setup();
      session.setActionHandler.mockClear();
      TestBed.resetTestingModule();
      expect(session.setActionHandler).toHaveBeenCalledWith('play', null);
    });
  });
});
