import { Injectable, effect, inject, signal, untracked } from '@angular/core';
import { PlayerService } from '../services/player.service';
import { rememberDuration } from './track-durations';

export const DURATIONS_KEY = 'sillon.trackDurations';

function readCache(): Record<string, number> {
  try {
    const raw = localStorage.getItem(DURATIONS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (e): e is [string, number] => typeof e[1] === 'number' && Number.isFinite(e[1]) && e[1] > 0,
      ),
    );
  } catch {
    return {};
  }
}

/**
 * Durées des morceaux connues localement (mises en cache dans localStorage) :
 * apprises à la lecture (métadonnées du lecteur), sans jamais télécharger de fichier pour cela.
 */
@Injectable({ providedIn: 'root' })
export class TrackDurationService {
  private readonly player = inject(PlayerService);
  private readonly _durations = signal<Readonly<Record<string, number>>>(readCache());
  readonly durations = this._durations.asReadonly();

  constructor() {
    effect(() => {
      const id = this.player.currentTrack()?.id;
      const d = this.player.duration?.() ?? 0;
      if (id && d > 0) untracked(() => this.set(id, d));
    });
  }

  /** Durée connue d'un morceau (secondes) ou undefined. */
  get(id: string): number | undefined {
    return this._durations()[id];
  }

  /** Mémorise la durée d'un morceau. */
  set(id: string, seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0 || this._durations()[id] === Math.round(seconds * 10) / 10) return;
    const next = rememberDuration(this._durations(), id, seconds);
    this._durations.set(next);
    try {
      localStorage.setItem(DURATIONS_KEY, JSON.stringify(next));
    } catch {
      // Stockage plein ou indisponible : le cache reste en mémoire.
    }
  }

  /** Oublie toutes les durées mises en cache. */
  clear(): void {
    this._durations.set({});
    try {
      localStorage.removeItem(DURATIONS_KEY);
    } catch {
      // Stockage indisponible : on ignore.
    }
  }
}
