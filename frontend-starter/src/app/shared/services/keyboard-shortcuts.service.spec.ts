import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { KeyboardShortcutsService } from './keyboard-shortcuts.service';
import { PlayerService } from './player.service';
import { AudioEngineService } from '../audio/audio-engine.service';
import { Track } from '../models/track.model';

const track: Track = {
  id: 'a',
  title: 'Blues en La',
  originalName: 'a.mp3',
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
};

function createPlayerDouble() {
  return {
    queue: signal<readonly Track[]>([]),
    currentTrack: signal<Track | null>(null),
    isPlaying: signal(false),
    currentTime: signal(0),
    duration: signal(0),
    togglePlay: vi.fn(),
    seek: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
  };
}

function createEngineDouble() {
  const volume = signal(0.8);
  return {
    volume,
    setVolume: vi.fn((v: number) => volume.set(Math.min(1, Math.max(0, v)))),
  };
}

type KeyInit = KeyboardEventInit & { key: string };

const SPACE: KeyInit = { key: ' ', code: 'Space' };

function key(init: KeyInit): KeyboardEvent {
  return new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
}

describe('KeyboardShortcutsService', () => {
  let player: ReturnType<typeof createPlayerDouble>;
  let engine: ReturnType<typeof createEngineDouble>;
  let service: KeyboardShortcutsService;
  const added: Element[] = [];

  /** Ajoute un élément au document et le renvoie (retiré dans afterEach). */
  const attach = <T extends Element>(el: T): T => {
    document.body.appendChild(el);
    added.push(el);
    return el;
  };

  /** Envoie l'événement sur la cible (document.body par défaut) et le renvoie. */
  const dispatch = (init: KeyInit, target: EventTarget = document.body): KeyboardEvent => {
    const e = key(init);
    target.dispatchEvent(e);
    return e;
  };

  const withTrack = () => {
    player.queue.set([track]);
    player.currentTrack.set(track);
  };

  beforeEach(() => {
    player = createPlayerDouble();
    engine = createEngineDouble();
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerService, useValue: player },
        { provide: AudioEngineService, useValue: engine },
      ],
    });
    service = TestBed.inject(KeyboardShortcutsService);
  });

  afterEach(() => {
    added.splice(0).forEach((el) => el.remove());
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('Espace', () => {
    it('bascule lecture/pause si la file est non vide et empêche le défaut', () => {
      player.queue.set([track]);
      const e = key(SPACE);
      expect(service.handleKey(e)).toBe(true);
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(true);
    });

    it('est reconnue par code seul ou par key seul', () => {
      player.queue.set([track]);
      expect(service.handleKey(key({ key: 'Spacebar', code: 'Space' }))).toBe(true);
      expect(service.handleKey(key({ key: ' ', code: '' }))).toBe(true);
      expect(player.togglePlay).toHaveBeenCalledTimes(2);
    });

    it('ne fait rien (et ne bloque pas le défaut) si la file est vide', () => {
      const e = key(SPACE);
      expect(service.handleKey(e)).toBe(false);
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });

    it('fonctionne même sans piste courante si la file est non vide', () => {
      player.queue.set([track]);
      player.currentTrack.set(null);
      expect(service.handleKey(key(SPACE))).toBe(true);
    });

    it('est ignorée en répétition (touche maintenue)', () => {
      player.queue.set([track]);
      const e = key({ ...SPACE, repeat: true });
      expect(service.handleKey(e)).toBe(false);
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });

    it('est ignorée sur un bouton ou un lien (activation native)', () => {
      player.queue.set([track]);
      const btn = attach(document.createElement('button'));
      const a = attach(document.createElement('a'));
      a.href = '#';
      const e1 = dispatch(SPACE, btn);
      const e2 = dispatch(SPACE, a);
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(e1.defaultPrevented).toBe(false);
      expect(e2.defaultPrevented).toBe(false);
    });

    it('reste active sur un élément non interactif (div)', () => {
      player.queue.set([track]);
      const div = attach(document.createElement('div'));
      const e = dispatch(SPACE, div);
      expect(player.togglePlay).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(true);
    });

    it("n'empêche pas l'ouverture native d'un <summary> (aide « Raccourcis »)", () => {
      // DÉFAUT attendu : Espace sur un <summary> focalisé doit ouvrir/fermer le <details>.
      player.queue.set([track]);
      const details = attach(document.createElement('details'));
      const summary = document.createElement('summary');
      summary.textContent = 'Raccourcis';
      details.appendChild(summary);
      const e = dispatch(SPACE, summary);
      expect(e.defaultPrevented).toBe(false);
      expect(player.togglePlay).not.toHaveBeenCalled();
    });

    it("n'empêche pas l'activation d'un élément role=\"button\"", () => {
      // DÉFAUT attendu : un widget ARIA bouton s'active à l'Espace.
      player.queue.set([track]);
      const div = attach(document.createElement('div'));
      div.setAttribute('role', 'button');
      div.tabIndex = 0;
      const e = dispatch(SPACE, div);
      expect(e.defaultPrevented).toBe(false);
      expect(player.togglePlay).not.toHaveBeenCalled();
    });

    it('Shift+Espace bascule aussi la lecture', () => {
      player.queue.set([track]);
      expect(service.handleKey(key({ ...SPACE, shiftKey: true }))).toBe(true);
    });
  });

  describe('flèches gauche/droite (position)', () => {
    beforeEach(withTrack);

    it('← recule de 5 s', () => {
      player.currentTime.set(30);
      const e = key({ key: 'ArrowLeft', code: 'ArrowLeft' });
      expect(service.handleKey(e)).toBe(true);
      expect(player.seek).toHaveBeenCalledWith(25);
      expect(e.defaultPrevented).toBe(true);
    });

    it('→ avance de 5 s', () => {
      player.currentTime.set(30);
      expect(service.handleKey(key({ key: 'ArrowRight' }))).toBe(true);
      expect(player.seek).toHaveBeenCalledWith(35);
    });

    it('les flèches restent actives en répétition (touche maintenue)', () => {
      player.currentTime.set(10);
      expect(service.handleKey(key({ key: 'ArrowRight', repeat: true }))).toBe(true);
      expect(player.seek).toHaveBeenCalledWith(15);
    });

    it('ignorées sans piste courante', () => {
      player.currentTrack.set(null);
      const e = key({ key: 'ArrowLeft' });
      expect(service.handleKey(e)).toBe(false);
      expect(player.seek).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });

    it('ignorées sur un <input type="range"> (curseur natif)', () => {
      const range = attach(document.createElement('input'));
      range.type = 'range';
      const e = dispatch({ key: 'ArrowRight' }, range);
      expect(player.seek).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });
  });

  describe('flèches haut/bas (volume)', () => {
    beforeEach(withTrack);

    it('↑ augmente de 0.05, arrondi à 2 décimales', () => {
      engine.volume.set(0.1);
      expect(service.handleKey(key({ key: 'ArrowUp' }))).toBe(true);
      expect(engine.setVolume).toHaveBeenCalledWith(0.15);
    });

    it('↓ diminue de 0.05, arrondi à 2 décimales', () => {
      engine.volume.set(0.3);
      const e = key({ key: 'ArrowDown' });
      expect(service.handleKey(e)).toBe(true);
      expect(engine.setVolume).toHaveBeenCalledWith(0.25);
      expect(e.defaultPrevented).toBe(true);
    });

    it('vingt ↓ depuis 0.8 donnent exactement 0 (pas de dérive flottante)', () => {
      for (let i = 0; i < 20; i++) service.handleKey(key({ key: 'ArrowDown' }));
      expect(engine.volume()).toBe(0);
    });

    it('ignorées sans piste courante', () => {
      player.currentTrack.set(null);
      expect(service.handleKey(key({ key: 'ArrowUp' }))).toBe(false);
      expect(engine.setVolume).not.toHaveBeenCalled();
    });
  });

  describe('N / P', () => {
    beforeEach(withTrack);

    it('n et N (Shift) passent à la piste suivante', () => {
      expect(service.handleKey(key({ key: 'n', code: 'KeyN' }))).toBe(true);
      expect(service.handleKey(key({ key: 'N', code: 'KeyN', shiftKey: true }))).toBe(true);
      expect(player.next).toHaveBeenCalledTimes(2);
    });

    it('p et P reviennent à la piste précédente', () => {
      const e = key({ key: 'p', code: 'KeyP' });
      expect(service.handleKey(e)).toBe(true);
      expect(e.defaultPrevented).toBe(true);
      expect(service.handleKey(key({ key: 'P', code: 'KeyP', shiftKey: true }))).toBe(true);
      expect(player.previous).toHaveBeenCalledTimes(2);
    });

    it('ignorées en répétition', () => {
      expect(service.handleKey(key({ key: 'n', repeat: true }))).toBe(false);
      expect(service.handleKey(key({ key: 'p', repeat: true }))).toBe(false);
      expect(player.next).not.toHaveBeenCalled();
      expect(player.previous).not.toHaveBeenCalled();
    });

    it('ignorées sans piste courante', () => {
      player.currentTrack.set(null);
      expect(service.handleKey(key({ key: 'n' }))).toBe(false);
      expect(service.handleKey(key({ key: 'p' }))).toBe(false);
      expect(player.next).not.toHaveBeenCalled();
      expect(player.previous).not.toHaveBeenCalled();
    });
  });

  describe('touches non traitées et filtres', () => {
    beforeEach(withTrack);

    it.each(['a', 'Enter', 'Escape', 'Tab', 'm', 'Home'])('« %s » est ignorée sans preventDefault', (k) => {
      const e = key({ key: k });
      expect(service.handleKey(e)).toBe(false);
      expect(e.defaultPrevented).toBe(false);
    });

    it.each([
      ['ctrlKey', { ctrlKey: true }],
      ['metaKey', { metaKey: true }],
      ['altKey', { altKey: true }],
    ])('ignore les combinaisons avec %s', (_name, mod) => {
      for (const k of [SPACE, { key: 'ArrowLeft' }, { key: 'ArrowUp' }, { key: 'n' }, { key: 'p' }]) {
        const e = key({ ...k, ...mod });
        expect(service.handleKey(e)).toBe(false);
        expect(e.defaultPrevented).toBe(false);
      }
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(player.seek).not.toHaveBeenCalled();
      expect(engine.setVolume).not.toHaveBeenCalled();
      expect(player.next).not.toHaveBeenCalled();
      expect(player.previous).not.toHaveBeenCalled();
    });

    it('ignore un événement déjà traité (defaultPrevented)', () => {
      const e = key({ key: 'n' });
      e.preventDefault();
      expect(service.handleKey(e)).toBe(false);
      expect(player.next).not.toHaveBeenCalled();
    });

    it('ignore un événement annulé par un écouteur placé plus bas dans le DOM', () => {
      const div = attach(document.createElement('div'));
      div.addEventListener('keydown', (ev) => ev.preventDefault());
      dispatch({ key: 'n' }, div);
      expect(player.next).not.toHaveBeenCalled();
    });

    it.each(['input', 'textarea', 'select'])('ignore toutes les touches dans un <%s>', (tag) => {
      const field = attach(document.createElement(tag));
      for (const k of [SPACE, { key: 'ArrowLeft' }, { key: 'ArrowUp' }, { key: 'n' }, { key: 'p' }]) {
        const e = dispatch(k, field);
        expect(e.defaultPrevented).toBe(false);
      }
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(player.seek).not.toHaveBeenCalled();
      expect(engine.setVolume).not.toHaveBeenCalled();
      expect(player.next).not.toHaveBeenCalled();
      expect(player.previous).not.toHaveBeenCalled();
    });

    it('ignore les touches dans un élément contentEditable', () => {
      const div = attach(document.createElement('div'));
      div.contentEditable = 'true';
      // jsdom n'implémente pas isContentEditable : on le simule.
      Object.defineProperty(div, 'isContentEditable', { value: true });
      const e = dispatch({ key: 'n' }, div);
      expect(player.next).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });
  });

  describe('écouteur sur le document', () => {
    beforeEach(withTrack);

    it('un événement réel sur le document déclenche le raccourci', () => {
      const e = dispatch({ key: 'n' });
      expect(player.next).toHaveBeenCalledTimes(1);
      expect(e.defaultPrevented).toBe(true);
    });

    it("n'enregistre qu'un seul écouteur (singleton root)", () => {
      expect(TestBed.inject(KeyboardShortcutsService)).toBe(service);
      dispatch({ key: 'n' });
      expect(player.next).toHaveBeenCalledTimes(1);
    });

    it("après ngOnDestroy, plus aucune réaction", () => {
      service.ngOnDestroy();
      const e = dispatch({ key: 'n' });
      dispatch(SPACE);
      expect(player.next).not.toHaveBeenCalled();
      expect(player.togglePlay).not.toHaveBeenCalled();
      expect(e.defaultPrevented).toBe(false);
    });

    it("TestBed.resetTestingModule retire l'écouteur (destruction de l'injecteur)", () => {
      const removeSpy = vi.spyOn(document, 'removeEventListener');
      TestBed.resetTestingModule();
      expect(removeSpy).toHaveBeenCalledWith('keydown', expect.any(Function));
      dispatch({ key: 'n' });
      expect(player.next).not.toHaveBeenCalled();
    });
  });
});
