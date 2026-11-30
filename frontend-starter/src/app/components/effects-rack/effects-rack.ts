import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { EffectsRackService, MAX_SLOTS } from '../../shared/audio/effects-rack.service';
import { EFFECT_REGISTRY, RACK_EFFECT_KINDS } from '../../shared/audio/effects/effect-registry';
import { RackEffectKind } from '../../shared/audio/effects/rack-effect';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { EffectSlotComponent } from '../effect-slot/effect-slot';

/** Pédalier : ajout, réglage et réordonnancement des effets. */
@Component({
  selector: 'app-effects-rack',
  imports: [CdkDropList, CdkDrag, CdkDragHandle, EffectSlotComponent],
  templateUrl: './effects-rack.html',
  styleUrl: './effects-rack.css',
})
export class EffectsRackComponent {
  readonly rack = inject(EffectsRackService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** Message lu par les lecteurs d'écran après un déplacement au clavier. */
  readonly announcement = signal('');

  readonly maxSlots = MAX_SLOTS;
  /** Effets proposés à l'ajout. */
  readonly options = RACK_EFFECT_KINDS.map((kind) => ({ kind, label: EFFECT_REGISTRY[kind].label }));
  /** Effet sélectionné dans la liste. */
  readonly selected = signal<RackEffectKind>(RACK_EFFECT_KINDS[0]);
  /** Vrai quand la limite d'effets est atteinte. */
  readonly full = computed(() => this.rack.slots().length >= MAX_SLOTS);

  onSelect(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (Object.hasOwn(EFFECT_REGISTRY, value)) {
      this.selected.set(value as RackEffectKind);
    }
  }

  addSelected(): void {
    this.rack.add(this.selected());
  }

  /**
   * Déplace un effet d'une position (boutons Monter/Descendre), annonce le nouvel ordre
   * et garde le focus sur l'effet déplacé : si le bouton utilisé devient désactivé
   * (première ou dernière position), le focus passe sur le bouton opposé.
   */
  moveSlot(index: number, delta: -1 | 1): void {
    const slots = this.rack.slots();
    const target = index + delta;
    if (target < 0 || target >= slots.length) return;
    const moved = slots[index];
    this.rack.move(index, target);
    this.announcement.set(`${this.label(moved)} déplacé en position ${target + 1} sur ${slots.length}.`);
    const direction = delta < 0 ? 'up' : 'down';
    const opposite = delta < 0 ? 'down' : 'up';
    afterNextRender(
      () => {
        const item = this.host.nativeElement.querySelectorAll<HTMLElement>('.list > li')[target];
        const same = item?.querySelector<HTMLButtonElement>(`button[data-move="${direction}"]`);
        const other = item?.querySelector<HTMLButtonElement>(`button[data-move="${opposite}"]`);
        (same && !same.disabled ? same : other)?.focus();
      },
      { injector: this.injector },
    );
  }

  drop(event: CdkDragDrop<readonly RackSlot[]>): void {
    this.rack.move(event.previousIndex, event.currentIndex);
  }

  label(slot: RackSlot): string {
    return EFFECT_REGISTRY[slot.kind].label;
  }
}
