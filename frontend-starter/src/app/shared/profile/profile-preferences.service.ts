import { Injectable, signal } from '@angular/core';

/** Clé localStorage de la préférence « Réduire les animations ». */
export const REDUCE_MOTION_KEY = 'sillon.reduceMotion';
/** Classe posée sur <html> quand la préférence est active (voir styles.css). */
export const REDUCE_MOTION_CLASS = 'reduce-motion';

/** Préférences locales du profil, appliquées immédiatement et dès le démarrage. */
@Injectable({ providedIn: 'root' })
export class ProfilePreferencesService {
  private readonly _reduceMotion = signal(this.read());
  /** Vrai si l'utilisateur a demandé de réduire les animations dans l'application. */
  readonly reduceMotion = this._reduceMotion.asReadonly();

  constructor() {
    this.apply();
  }

  /** Active ou désactive la réduction des animations (persistée). */
  setReduceMotion(on: boolean): void {
    this._reduceMotion.set(on);
    try {
      if (on) localStorage.setItem(REDUCE_MOTION_KEY, 'true');
      else localStorage.removeItem(REDUCE_MOTION_KEY);
    } catch {
      // Stockage indisponible : la préférence reste en mémoire.
    }
    this.apply();
  }

  /** Vrai si les animations doivent être évitées (préférence locale ou système). */
  prefersReducedMotion(): boolean {
    if (this._reduceMotion()) return true;
    return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  private apply(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle(REDUCE_MOTION_CLASS, this._reduceMotion());
  }

  private read(): boolean {
    try {
      return localStorage.getItem(REDUCE_MOTION_KEY) === 'true';
    } catch {
      return false;
    }
  }
}
