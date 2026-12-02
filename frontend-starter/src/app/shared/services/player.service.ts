import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { AudioEngineService } from '../audio/audio-engine.service';
import { Track } from '../models/track.model';
import { Subscription } from 'rxjs';
import { TrackService } from './track.service';

/** Vitesse de lecture minimale. */
export const MIN_PLAYBACK_RATE = 0.5;
/** Vitesse de lecture maximale. */
export const MAX_PLAYBACK_RATE = 1.5;
/** Pas de réglage de la vitesse. */
export const PLAYBACK_RATE_STEP = 0.05;

const PLAYBACK_STORAGE_KEY = 'gpc_playback';

/** Élément audio avec les variantes préfixées de preservesPitch. */
type PitchAwareAudio = HTMLAudioElement & { webkitPreservesPitch?: boolean; mozPreservesPitch?: boolean };

/** Borne la vitesse dans [MIN, MAX] et l'arrondit au pas (NaN → 1). */
function normalizeRate(rate: number): number {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return 1;
  const clamped = Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, rate));
  const steps = Math.round(clamped / PLAYBACK_RATE_STEP);
  // Arrondi à 2 décimales pour éviter les erreurs de flottants (0.8500000001).
  return Math.round(steps * PLAYBACK_RATE_STEP * 100) / 100;
}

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
  private readonly _playbackRate = signal(1);
  /** Vitesse de lecture (1 = normale). */
  readonly playbackRate = this._playbackRate.asReadonly();
  private readonly _preservePitch = signal(true);
  /** Conserve la hauteur du son quand la vitesse change. */
  readonly preservePitch = this._preservePitch.asReadonly();
  private readonly _currentBlob = signal<Blob | null>(null);
  /** Fichier audio de la piste chargée (même Blob que l'ObjectURL), ou null. */
  readonly currentBlob = this._currentBlob.asReadonly();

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
    this.loadPlayback();
    this.bindDeck();
    // Le moteur peut remplacer les éléments audio (nouveau contexte) : on se raccroche et on réapplique la vitesse.
    effect(() => {
      this.engine.generation();
      this.engine.state();
      untracked(() => {
        this.bindDeck();
        this.applyPlayback();
      });
    });
  }

  /** Règle la vitesse de lecture (bornée, arrondie au pas). */
  setPlaybackRate(rate: number): void {
    this._playbackRate.set(normalizeRate(rate));
    this.applyPlayback();
    this.savePlayback();
  }

  /** Active ou non la conservation de la hauteur. */
  setPreservePitch(b: boolean): void {
    this._preservePitch.set(b);
    this.applyPlayback();
    this.savePlayback();
  }

  /** Revient à la vitesse normale avec hauteur conservée. */
  resetPlayback(): void {
    this._playbackRate.set(1);
    this._preservePitch.set(true);
    this.applyPlayback();
    this.savePlayback();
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

  /** Arrête la lecture et vide la file (déconnexion). La vitesse, réglage utilisateur, est conservée. */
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
    this._currentBlob.set(null);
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
    this._currentBlob.set(null);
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
        this._currentBlob.set(blob);
        const deck = this.deck;
        deck.src = this.objectUrl;
        this.applyPlayback();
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
    this.applyPlayback();
  }

  /** Applique vitesse et conservation de la hauteur à la platine 0. */
  private applyPlayback(): void {
    const deck = this.deck as PitchAwareAudio;
    const rate = this._playbackRate();
    const keep = this._preservePitch();
    // defaultPlaybackRate : sinon un load() remet la vitesse à 1.
    deck.defaultPlaybackRate = rate;
    deck.playbackRate = rate;
    deck.preservesPitch = keep;
    if ('webkitPreservesPitch' in deck) deck.webkitPreservesPitch = keep;
    if ('mozPreservesPitch' in deck) deck.mozPreservesPitch = keep;
  }

  private loadPlayback(): void {
    try {
      const raw = localStorage.getItem(PLAYBACK_STORAGE_KEY);
      if (!raw) return;
      const data: unknown = JSON.parse(raw);
      if (typeof data !== 'object' || data === null) return;
      const { rate, preservePitch } = data as { rate?: unknown; preservePitch?: unknown };
      if (typeof rate === 'number' && Number.isFinite(rate)) this._playbackRate.set(normalizeRate(rate));
      if (typeof preservePitch === 'boolean') this._preservePitch.set(preservePitch);
    } catch {
      // JSON invalide ou stockage indisponible : valeurs par défaut.
    }
  }

  private savePlayback(): void {
    try {
      localStorage.setItem(
        PLAYBACK_STORAGE_KEY,
        JSON.stringify({ rate: this._playbackRate(), preservePitch: this._preservePitch() }),
      );
    } catch {
      // Stockage indisponible : on ignore.
    }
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
