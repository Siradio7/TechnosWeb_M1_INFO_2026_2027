import { DestroyRef, Injectable, inject, signal } from '@angular/core';

/** Requête média du point de rupture mobile (cohérente avec les feuilles de style). */
export const MOBILE_QUERY = '(max-width: 720px)';

/** Expose sous forme de signal le passage en affichage mobile (largeur ≤ 720 px). */
@Injectable({ providedIn: 'root' })
export class BreakpointService {
  private readonly _isMobile = signal(false);
  /** Vrai quand la fenêtre est étroite (mobile) ; faux si matchMedia est indisponible. */
  readonly isMobile = this._isMobile.asReadonly();

  constructor() {
    const query = typeof matchMedia === 'function' ? matchMedia(MOBILE_QUERY) : null;
    if (!query) return;
    this._isMobile.set(query.matches);
    const onChange = (e: MediaQueryListEvent) => this._isMobile.set(e.matches);
    query.addEventListener?.('change', onChange);
    inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', onChange));
  }
}
