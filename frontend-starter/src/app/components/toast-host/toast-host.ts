import { Component, computed, inject } from '@angular/core';
import { AppNotification, NotificationService } from '../../shared/services/notification.service';
import { IconComponent } from '../../shared/components/icon/icon';
import { NgTemplateOutlet } from '@angular/common';

/** Affiche les notifications : région polie pour succès/info, région d'alerte pour les erreurs. */
@Component({
  selector: 'app-toast-host',
  imports: [IconComponent, NgTemplateOutlet],
  templateUrl: './toast-host.html',
  styleUrl: './toast-host.css',
})
export class ToastHostComponent {
  readonly notifications = inject(NotificationService);

  /** Survol et focus suivis séparément : le toast reste en pause tant que l'un des deux est actif (WCAG 2.2.1). */
  private readonly holds = new Map<number, { hover: boolean; focus: boolean }>();

  hold(id: number, kind: 'hover' | 'focus', on: boolean): void {
    const state = this.holds.get(id) ?? { hover: false, focus: false };
    const wasHeld = state.hover || state.focus;
    state[kind] = on;
    const held = state.hover || state.focus;
    if (held) this.holds.set(id, state);
    else this.holds.delete(id);
    if (held && !wasHeld) this.notifications.pause(id);
    if (!held && wasHeld) this.notifications.resume(id);
  }

  /** Le focus passe d'un bouton à l'autre du même toast : ce n'est pas une sortie. */
  onFocusOut(id: number, event: FocusEvent): void {
    const toast = event.currentTarget as HTMLElement | null;
    const next = event.relatedTarget as Node | null;
    if (toast && next && toast.contains(next)) return;
    this.hold(id, 'focus', false);
  }

  readonly polite = computed(() => this.notifications.notifications().filter((n) => n.kind !== 'error'));
  readonly errors = computed(() => this.notifications.notifications().filter((n) => n.kind === 'error'));

  /** Exécute l'action puis ferme la notification. */
  runAction(n: AppNotification): void {
    n.action?.run();
    this.notifications.dismiss(n.id);
  }
}
