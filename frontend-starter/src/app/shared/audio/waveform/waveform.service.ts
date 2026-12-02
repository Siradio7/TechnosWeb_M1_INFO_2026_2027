import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { AudioEngineService } from '../audio-engine.service';
import { PlayerService } from '../../services/player.service';
import { computeLevels, normalizePeaks } from './compute-peaks';

/** Nombre de pics calculés par morceau. */
const PEAK_COUNT = 1000;
/** Nombre maximal de morceaux gardés en cache. */
const CACHE_SIZE = 10;
/** Taille maximale décodée (60 Mo). */
const MAX_BYTES = 60 * 1024 * 1024;
const GENERIC_ERROR = "Forme d'onde indisponible pour ce morceau.";

/** Calcule et met en cache la forme d'onde (pics) du morceau en cours. */
@Injectable({ providedIn: 'root' })
export class WaveformService {
  private readonly player = inject(PlayerService);
  private readonly engine = inject(AudioEngineService);

  private readonly _peaks = signal<Float32Array | null>(null);
  /** Pics normalisés du morceau en cours, ou null. */
  readonly peaks = this._peaks.asReadonly();
  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();
  private readonly _error = signal<string | null>(null);
  readonly error = this._error.asReadonly();

  /** Cache par id de piste (ordre d'insertion = ancienneté). */
  private readonly cache = new Map<string, Float32Array>();
  private requestId = 0;
  /** Analyses en cours par id de piste. */
  private readonly inflight = new Map<string, Promise<Float32Array>>();

  constructor() {
    effect(() => {
      const track = this.player.currentTrack();
      // Appels optionnels : certains doubles de test du lecteur n'exposent pas ces signaux.
      const blob = this.player.currentBlob?.() ?? null;
      const playerError = this.player.error?.() ?? null;
      untracked(() => void this.update(track?.id ?? null, blob, playerError));
    });
  }

  private async update(trackId: string | null, blob: Blob | null, playerError: string | null = null): Promise<void> {
    const id = ++this.requestId;
    this._error.set(null);
    if (!trackId) {
      this._peaks.set(null);
      this._loading.set(false);
      return;
    }
    const cached = this.cache.get(trackId);
    if (cached) {
      this._peaks.set(cached);
      this._loading.set(false);
      return;
    }
    this._peaks.set(null);
    if (!blob) {
      // Le lecteur n'a pas pu charger la piste : pas d'analyse « en cours » sans fin.
      if (playerError) {
        this._loading.set(false);
        this._error.set(GENERIC_ERROR);
        return;
      }
      // Le fichier n'est pas encore chargé par le lecteur.
      this._loading.set(true);
      return;
    }
    if (blob.size > MAX_BYTES) {
      this._loading.set(false);
      this._error.set("Fichier trop volumineux (plus de 60 Mo) : forme d'onde non calculée.");
      return;
    }
    this._loading.set(true);
    try {
      // Un seul décodage à la fois par piste : un rechargement pendant l'analyse réutilise celle en cours.
      let pending = this.inflight.get(trackId);
      if (!pending) {
        pending = this.analyse(blob).finally(() => this.inflight.delete(trackId));
        this.inflight.set(trackId, pending);
      }
      const peaks = await pending;
      this.remember(trackId, peaks);
      if (id !== this.requestId) return;
      this._peaks.set(peaks);
      this._loading.set(false);
    } catch (err) {
      if (id !== this.requestId) return;
      console.error('[WaveformService] Décodage impossible', err);
      this._loading.set(false);
      this._error.set(GENERIC_ERROR);
    }
  }

  /** Décode puis calcule les niveaux ; l'AudioBuffer n'est pas conservé au-delà de ce calcul. */
  private async analyse(blob: Blob): Promise<Float32Array> {
    const buffer = await this.decode(await blob.arrayBuffer());
    const channels: Float32Array[] = [];
    for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
    return normalizePeaks(computeLevels(channels, PEAK_COUNT));
  }

  private remember(trackId: string, peaks: Float32Array): void {
    this.cache.delete(trackId);
    this.cache.set(trackId, peaks);
    while (this.cache.size > CACHE_SIZE) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
  }

  /** Décode avec le contexte du moteur, sinon un OfflineAudioContext temporaire (ancienne signature gérée). */
  private decode(data: ArrayBuffer): Promise<AudioBuffer> {
    const ctx: BaseAudioContext | null =
      this.engine.context ??
      (typeof OfflineAudioContext === 'function' ? new OfflineAudioContext(1, 1, 44100) : null);
    if (!ctx) return Promise.reject(new Error('Web Audio indisponible'));
    return new Promise<AudioBuffer>((resolve, reject) => {
      const result = ctx.decodeAudioData(data, resolve, reject) as Promise<AudioBuffer> | undefined;
      result?.then(resolve, reject);
    });
  }
}
