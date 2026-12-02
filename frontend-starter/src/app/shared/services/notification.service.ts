import { Injectable, signal } from '@angular/core';

/** Nature d'une notification. */
export type NotificationKind = 'success' | 'error' | 'info';

/** Action facultative proposée dans une notification. */
export interface NotificationAction {
  label: string;
  run: () => void;
}

/** Paramètres d'affichage d'une notification. */
export interface NotificationOptions {
  message: string;
  kind: NotificationKind;
  action?: NotificationAction;
  durationMs?: number;
}

/** Notification visible. */
export interface AppNotification {
  id: number;
  message: string;
  kind: NotificationKind;
  action?: NotificationAction;
}

/** Nombre maximal de notifications visibles simultanément. */
const MAX_VISIBLE = 3;
const DEFAULT_DURATION = 4000;
const ERROR_DURATION = 7000;

interface TimerState {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}

/** Notifications (toasts) unifiées de l'application, avec minuteries annulables et mises en pause. */
@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly _notifications = signal<AppNotification[]>([]);
  /** Notifications visibles (de la plus ancienne à la plus récente). */
  readonly notifications = this._notifications.asReadonly();

  private nextId = 1;
  private readonly timers = new Map<number, TimerState>();

  /** Affiche une notification et renvoie son identifiant. */
  show(options: NotificationOptions): number {
    const id = this.nextId++;
    const item: AppNotification = { id, message: options.message, kind: options.kind, action: options.action };
    const list = [...this._notifications(), item];
    // Au-delà du maximum, les plus anciennes sont retirées.
    while (list.length > MAX_VISIBLE) {
      const removed = list.shift()!;
      this.clearTimer(removed.id);
    }
    this._notifications.set(list);
    const duration = options.durationMs ?? (options.kind === 'error' ? ERROR_DURATION : DEFAULT_DURATION);
    this.timers.set(id, { handle: null, remaining: duration, startedAt: 0 });
    this.resume(id);
    return id;
  }

  /** Retire une notification (et annule sa minuterie). */
  dismiss(id: number): void {
    this.clearTimer(id);
    this._notifications.update((list) => list.filter((n) => n.id !== id));
  }

  /** Met en pause la minuterie (survol, focus). */
  pause(id: number): void {
    const t = this.timers.get(id);
    if (!t || t.handle === null) return;
    clearTimeout(t.handle);
    t.handle = null;
    t.remaining = Math.max(0, t.remaining - (Date.now() - t.startedAt));
  }

  /** Relance la minuterie avec le temps restant. */
  resume(id: number): void {
    const t = this.timers.get(id);
    if (!t || t.handle !== null) return;
    t.startedAt = Date.now();
    t.handle = setTimeout(() => this.dismiss(id), t.remaining);
  }

  private clearTimer(id: number): void {
    const t = this.timers.get(id);
    if (t?.handle != null) clearTimeout(t.handle);
    this.timers.delete(id);
  }
}
