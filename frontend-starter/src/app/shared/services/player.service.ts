import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { AudioEngineService } from '../audio/audio-engine.service';
import { Track } from '../models/track.model';
import { Subscription } from 'rxjs';
import { TrackService } from './track.service';

/** Mode de répétition de la file d'attente. */
export type RepeatMode = 'off' | 'all' | 'one';

/**
 * Lecteur global : file d'attente, navigation, aléatoire/répétition.
 * N'utilise que la platine 0 du moteur audio.
 */
@Injectable({ providedIn: 'root' })
export class PlayerService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);
  private readonly trackService = inject(TrackService);

  private readonly _queue = signal<readonly Track[]>([]);
  readonly queue = this._queue.asReadonly();
  private readonly _currentIndex = signal(-1);
  readonly currentIndex = this._currentIndex.asReadonly();
  private readonly _isPlaying = signal(false);
  readonly isPlaying = this._isPlaying.asReadonly();
  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();
  private readonly _error = signal<string | null>(null);
  readonly error = this._error.asReadonly();
  private readonly _currentTime = signal(0);
  readonly currentTime = this._currentTime.asReadonly();
  private readonly _duration = signal(0);
  readonly duration = this._duration.asReadonly();
  private readonly _shuffle = signal(false);
  readonly shuffle = this._shuffle.asReadonly();
  private readonly _repeat = signal<RepeatMode>('off');
  readonly repeat = this._repeat.asReadonly();

  /** Piste sélectionnée, ou null. */
  readonly currentTrack = computed<Track | null>(() => this._queue()[this._currentIndex()] ?? null);
  /** Indique si une piste suivante existe. */
  readonly hasNext = computed(() => {
    const len = this._queue().length;
    const i = this._currentIndex();
    if (len === 0) return false;
    return this._repeat() === 'all' || (this._shuffle() && len > 1) || i < len - 1;
  });
  /** Indique si une piste précédente existe. */
  readonly hasPrevious = computed(() => {
    const len = this._queue().length;
    return len > 0 && (this._currentIndex() > 0 || this._repeat() === 'all');
  });

  private objectUrl: string | null = null;
  private requestId = 0;
  /** Requête audio en cours, annulée si une autre piste est demandée. */
  private audioRequest: Subscription | null = null;
  private boundDeck: HTMLAudioElement | null = null;

  private readonly onPlay = () => this._isPlaying.set(true);
  private readonly onPause = () => this._isPlaying.set(false);
  // Pendant un chargement, les événements viennent encore de l'ancienne piste : on les ignore.
  private readonly onTimeUpdate = () => {
    if (!this._loading()) this._currentTime.set(this.deck.currentTime);
  };
  private readonly onDuration = () => {
    const d = this.deck.duration;
    this._duration.set(Number.isFinite(d) ? d : 0);
  };
  private readonly onEnded = () => {
    if (!this._loading()) this.handleEnded();
  };

  constructor() {
    this.bindDeck();
  }

  private get deck(): HTMLAudioElement {
    return this.engine.decks[0];
  }

  /** Joue une piste, en l'insérant après la piste courante si elle n'est pas déjà en file. */
  playTrack(track: Track): void {
    const queue = this._queue();
    const existing = queue.findIndex((t) => t.id === track.id);
    if (existing >= 0) {
      void this.load(existing);
      return;
    }
    const insertAt = queue.length === 0 ? 0 : this._currentIndex() + 1;
    const next = [...queue];
    next.splice(insertAt, 0, track);
    this._queue.set(next);
    void this.load(insertAt);
  }

  /** Remplace la file et lance la lecture à startIndex. */
  playQueue(tracks: Track[], startIndex = 0): void {
    this._queue.set([...tracks]);
    if (startIndex >= 0 && startIndex < tracks.length) {
      void this.load(startIndex);
    } else {
      this.stop();
    }
  }

  /** Ajoute une piste en fin de file si absente (ne lance pas la lecture). */
  enqueue(track: Track): void {
    if (this._queue().some((t) => t.id === track.id)) return;
    this._queue.update((q) => [...q, track]);
  }

  /** Retire une piste de la file ; arrête la lecture si c'était la piste en cours. */
  removeFromQueue(trackId: string): void {
    const index = this._queue().findIndex((t) => t.id === trackId);
    if (index < 0) return;
    const current = this._currentIndex();
    this._queue.update((q) => q.filter((t) => t.id !== trackId));
    if (index === current) {
      this.stop();
    } else if (index < current) {
      this._currentIndex.set(current - 1);
    }
  }

  /** Bascule lecture/pause (lance la première piste si rien n'est sélectionné). */
  togglePlay(): void {
    if (this._currentIndex() < 0) {
      if (this._queue().length > 0) void this.load(0);
      return;
    }
    const deck = this.deck;
    if (deck.paused) {
      void this.engine.ensureStarted().then(() => this.safePlay(deck));
    } else {
      deck.pause();
    }
  }

  /** Passe à la piste suivante (action manuelle). */
  next(): void {
    const target = this.nextIndex();
    if (target !== null) void this.load(target);
  }

  /** Revient au début ou à la piste précédente. */
  previous(): void {
    if (this._currentTime() > 3) {
      this.seek(0);
      return;
    }
    const i = this._currentIndex();
    if (i > 0) {
      void this.load(i - 1);
    } else if (i === 0 && this._repeat() === 'all' && this._queue().length > 0) {
      void this.load(this._queue().length - 1);
    } else {
      this.seek(0);
    }
  }

  /** Déplace la position de lecture, bornée dans [0, duration]. */
  seek(seconds: number): void {
    const max = this._duration();
    const value = Math.min(Math.max(Number.isFinite(seconds) ? seconds : 0, 0), max);
    this.deck.currentTime = value;
    this._currentTime.set(value);
  }

  toggleShuffle(): void {
    this._shuffle.update((s) => !s);
  }

  /** Fait tourner le mode de répétition : off → all → one → off. */
  cycleRepeat(): void {
    this._repeat.update((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
  }

  /** Arrête la lecture et vide la file (déconnexion). */
  reset(): void {
    this.stop();
    this._queue.set([]);
    this._shuffle.set(false);
    this._repeat.set('off');
  }

  ngOnDestroy(): void {
    this.cancelRequest();
    this.unbindDeck();
    this.revokeUrl();
  }

  /** Calcule l'index suivant selon aléatoire/répétition, ou null en fin de file. */
  private nextIndex(): number | null {
    const len = this._queue().length;
    const i = this._currentIndex();
    if (len === 0) return null;
    if (this._shuffle() && len > 1) {
      // Sans piste courante, toutes les pistes sont candidates ; sinon on exclut l'index courant.
      if (i < 0) return Math.floor(Math.random() * len);
      let r = Math.floor(Math.random() * (len - 1));
      if (r >= i) r += 1;
      return r;
    }
    if (i + 1 < len) return i + 1;
    return this._repeat() === 'all' ? 0 : null;
  }

  private handleEnded(): void {
    if (this._repeat() === 'one') {
      const deck = this.deck;
      deck.currentTime = 0;
      this._currentTime.set(0);
      this.safePlay(deck);
      return;
    }
    const target = this.nextIndex();
    if (target !== null) {
      void this.load(target);
    } else {
      this._isPlaying.set(false);
    }
  }

  /** Arrête la lecture et libère la ressource courante. */
  private stop(): void {
    this.requestId++;
    this.cancelRequest();
    const deck = this.deck;
    deck.pause();
    deck.removeAttribute('src');
    deck.load();
    this.revokeUrl();
    this._currentIndex.set(-1);
    this._isPlaying.set(false);
    this._loading.set(false);
    this._error.set(null);
    this._currentTime.set(0);
    this._duration.set(0);
  }

  private cancelRequest(): void {
    this.audioRequest?.unsubscribe();
    this.audioRequest = null;
  }

  /** Charge et joue la piste à l'index donné, en ignorant les réponses obsolètes. */
  private async load(index: number): Promise<void> {
    const track = this._queue()[index];
    if (!track) return;
    const id = ++this.requestId;
    this.cancelRequest();
    // L'ancienne piste ne doit pas continuer à jouer pendant le chargement de la nouvelle.
    this.boundDeck?.pause();
    this._currentIndex.set(index);
    this._loading.set(true);
    this._error.set(null);
    this._currentTime.set(0);
    this._duration.set(0);
    try {
      await this.engine.ensureStarted();
    } catch (err) {
      console.error('[PlayerService] Démarrage du moteur impossible', err);
    }
    if (id !== this.requestId) return;
    this.bindDeck();

    this.audioRequest = this.trackService.audio(track.id).subscribe({
      next: (blob) => {
        if (id !== this.requestId) return;
        this.revokeUrl();
        this.objectUrl = URL.createObjectURL(blob);
        const deck = this.deck;
        deck.src = this.objectUrl;
        this._loading.set(false);
        this.safePlay(deck);
      },
      error: (err) => {
        if (id !== this.requestId) return;
        console.error('[PlayerService] Chargement impossible', err);
        this._loading.set(false);
        this._error.set('Impossible de charger la piste.');
      },
    });
  }

  /** Appelle play() en capturant le rejet éventuel de la promesse. */
  private safePlay(deck: HTMLAudioElement): void {
    const result = deck.play() as Promise<void> | undefined;
    result?.catch((err: unknown) => {
      console.error('[PlayerService] Lecture refusée', err);
      this._error.set('Lecture impossible.');
    });
  }

  /** Pose les écouteurs sur la platine 0 courante (le moteur peut la remplacer). */
  private bindDeck(): void {
    const deck = this.engine.decks[0];
    if (deck === this.boundDeck) return;
    this.unbindDeck();
    deck.addEventListener('play', this.onPlay);
    deck.addEventListener('pause', this.onPause);
    deck.addEventListener('timeupdate', this.onTimeUpdate);
    deck.addEventListener('loadedmetadata', this.onDuration);
    deck.addEventListener('durationchange', this.onDuration);
    deck.addEventListener('ended', this.onEnded);
    this.boundDeck = deck;
  }

  private unbindDeck(): void {
    const deck = this.boundDeck;
    if (!deck) return;
    deck.removeEventListener('play', this.onPlay);
    deck.removeEventListener('pause', this.onPause);
    deck.removeEventListener('timeupdate', this.onTimeUpdate);
    deck.removeEventListener('loadedmetadata', this.onDuration);
    deck.removeEventListener('durationchange', this.onDuration);
    deck.removeEventListener('ended', this.onEnded);
    this.boundDeck = null;
  }

  private revokeUrl(): void {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }
}
