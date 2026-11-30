import { Injectable, signal } from '@angular/core';

/** État d'ouverture du panneau latéral d'effets. */
@Injectable({ providedIn: 'root' })
export class FxPanelService {
  private readonly _open = signal(false);
  /** Vrai si le panneau est ouvert. */
  readonly open = this._open.asReadonly();

  /** Ouvre ou ferme le panneau. */
  toggle(): void {
    this._open.update((o) => !o);
  }

  /** Ouvre le panneau. */
  openPanel(): void {
    this._open.set(true);
  }

  /** Ferme le panneau. */
  close(): void {
    this._open.set(false);
  }
}
