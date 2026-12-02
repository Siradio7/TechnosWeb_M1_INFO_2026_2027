import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { PlayerService } from '../../services/player.service';
import { EffectsRackService } from '../effects-rack.service';
import { EqualizerService } from '../equalizer.service';
import { changeKey, describeChange, sameSnapshot, StudioSnapshot } from './studio-snapshot';
import { UndoHistory } from './undo-history';

/**
 * Annuler/Rétablir des réglages du Studio. Chaque changement d'état (potard, pédale, égaliseur, ambiance,
 * preset) est observé puis enregistré ; les mouvements continus de même nature sont regroupés.
 */
@Injectable({ providedIn: 'root' })
export class StudioHistoryService {
  private readonly player = inject(PlayerService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);
  private readonly auth = inject(AuthService);

  private readonly history = new UndoHistory<StudioSnapshot>();
  /** Horloge injectable pour les tests. */
  now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  private readonly snapshot = computed<StudioSnapshot>(() => ({
    playbackRate: this.player.playbackRate(),
    preservePitch: this.player.preservePitch(),
    eqGains: this.equalizer.gains(),
    eqEnabled: this.equalizer.enabled(),
    slots: this.rack.slots(),
  }));
  private lastKnown: StudioSnapshot = untracked(this.snapshot);

  private readonly _version = signal(0);
  /** Vrai s'il y a un pas à annuler. */
  readonly canUndo = computed(() => (this._version(), this.history.canUndo));
  /** Vrai s'il y a un pas à rétablir. */
  readonly canRedo = computed(() => (this._version(), this.history.canRedo));
  private readonly _announcement = signal('');
  /** Dernière annonce (« Annulé : … »), lue par une région aria-live. */
  readonly announcement = this._announcement.asReadonly();

  constructor() {
    // Changement de compte (déconnexion comprise) : l'historique du compte précédent est oublié.
    let owner: string | undefined;
    effect(() => {
      // Doubles de test sans compteur : seule l'identité du compte est suivie.
      const id = `${this.auth.currentUser()?.id ?? ''}#${this.auth.sessionsEnded?.() ?? 0}`;
      if (owner !== undefined && id !== owner) untracked(() => this.clear());
      owner = id;
    });
    effect(() => {
      const current = this.snapshot();
      untracked(() => this.observe(current));
    });
  }

  /** Enregistre l'état courant s'il diffère du dernier connu (appelé par l'effet ; public pour les tests). */
  observe(current: StudioSnapshot = this.snapshot()): void {
    if (sameSnapshot(current, this.lastKnown)) return;
    this.history.record(this.lastKnown, current, describeChange(this.lastKnown, current), this.now(), changeKey(this.lastKnown, current));
    this.lastKnown = current;
    this.bump();
  }

  undo(): boolean {
    this.observe();
    const entry = this.history.undo();
    if (!entry) return false;
    this.restore(entry.before);
    this._announcement.set(`Annulé : ${entry.label}`);
    return true;
  }

  redo(): boolean {
    this.observe();
    const entry = this.history.redo();
    if (!entry) return false;
    this.restore(entry.after);
    this._announcement.set(`Rétabli : ${entry.label}`);
    return true;
  }

  private restore(s: StudioSnapshot): void {
    this.player.setPlaybackRate(s.playbackRate);
    this.player.setPreservePitch(s.preservePitch);
    this.equalizer.setGains(s.eqGains);
    this.equalizer.setEnabled(s.eqEnabled);
    this.rack.restore(s.slots);
    // L'état réellement obtenu devient la référence : l'effet ne l'enregistrera pas comme un nouveau pas.
    this.lastKnown = this.snapshot();
    this.bump();
  }

  /** Vide l'historique ; l'état courant devient la référence. */
  clear(): void {
    this.history.clear();
    this.lastKnown = this.snapshot();
    this._announcement.set('');
    this.bump();
  }

  private bump(): void {
    this._version.update((v) => v + 1);
  }
}
