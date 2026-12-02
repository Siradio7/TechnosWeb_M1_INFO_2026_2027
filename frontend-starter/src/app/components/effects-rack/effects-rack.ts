import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal } from '@angular/core';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { EffectsRackService, MAX_SLOTS } from '../../shared/audio/effects-rack.service';
import { EFFECT_REGISTRY, RACK_EFFECT_KINDS } from '../../shared/audio/effects/effect-registry';
import { RackEffectKind } from '../../shared/audio/effects/rack-effect';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { EffectSlotComponent } from '../effect-slot/effect-slot';
import { PedalComponent } from '../pedal/pedal';
import { IconComponent } from '../../shared/components/icon/icon';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';

/** Pédalier : ajout, réglage et réordonnancement des effets. */
@Component({
  selector: 'app-effects-rack',
  imports: [CdkDropList, CdkDrag, EffectSlotComponent, PedalComponent, IconComponent],
  templateUrl: './effects-rack.html',
  styleUrl: './effects-rack.css',
})
export class EffectsRackComponent {
  readonly rack = inject(EffectsRackService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly engine = inject(AudioEngineService);
  private readonly player = inject(PlayerService);

  /** Effets contournés globalement (câble éteint). */
  readonly bypassed = this.engine.bypassed;
  /** Le câble de signal s'anime quand ça joue et que les effets sont actifs. */
  readonly flowing = computed(() => this.player.isPlaying() && !this.engine.bypassed());
  /** État du câble en texte. */
  readonly cableText = computed(() =>
    this.engine.bypassed() ? 'Effets contournés : le signal va directement à la sortie.' : this.player.isPlaying() ? 'Le signal traverse les pédales.' : 'En pause.',
  );

  /** Message lu par les lecteurs d'écran après un déplacement au clavier. */
  readonly announcement = signal('');

  readonly maxSlots = MAX_SLOTS;
  /** Effets proposés à l'ajout. */
  readonly options = RACK_EFFECT_KINDS.map((kind) => ({ kind, label: EFFECT_REGISTRY[kind].label }));
  /** Effet sélectionné dans la liste. */
  readonly selected = signal<RackEffectKind>(RACK_EFFECT_KINDS[0]);
  /** Vrai quand la limite d'effets est atteinte. */
  readonly full = computed(() => this.rack.slots().length >= MAX_SLOTS);
  /** Identifiant de la pédale dont le panneau détaillé est affiché. */
  readonly selectedUid = signal<string | null>(null);
  /** Pédale sélectionnée (la première par défaut) et sa position. */
  readonly current = computed(() => {
    const slots = this.rack.slots();
    const uid = this.selectedUid();
    const index = Math.max(0, slots.findIndex((s) => s.uid === uid));
    const slot = slots[index];
    return slot ? { slot, index } : null;
  });

  /** Uids et position de la sélection lors du dernier rendu (pour choisir la voisine après un retrait). */
  private previousUids: readonly string[] = [];

  constructor() {
    // Sélection implicite enregistrée : la pédale affichée reste la même après un déplacement.
    effect(() => {
      const slots = this.rack.slots();
      if (this.selectedUid() === null && slots.length > 0) this.selectedUid.set(slots[0].uid);
    });
    // Ajout → sélectionne la nouvelle pédale ; retrait de la sélection → sélectionne la voisine.
    effect(() => {
      const uids = this.rack.slots().map((s) => s.uid);
      const previous = this.previousUids;
      this.previousUids = uids;
      const selected = this.selectedUid();
      const added = uids.filter((u) => !previous.includes(u));
      if (previous.length > 0 && added.length === 1) {
        this.selectedUid.set(added[0]);
        return;
      }
      if (selected && !uids.includes(selected)) {
        const oldIndex = previous.indexOf(selected);
        const neighbour = uids[Math.min(Math.max(0, oldIndex), uids.length - 1)] ?? null;
        this.selectedUid.set(neighbour);
      }
    });
  }

  onSelect(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (Object.hasOwn(EFFECT_REGISTRY, value)) {
      this.selected.set(value as RackEffectKind);
    }
  }

  addSelected(): void {
    const before = this.rack.slots().length;
    this.rack.add(this.selected());
    const slots = this.rack.slots();
    if (slots.length > before) {
      this.selectedUid.set(slots[slots.length - 1].uid);
    }
  }

  /** Affiche le panneau détaillé d'une pédale. */
  selectSlot(uid: string): void {
    this.selectedUid.set(uid);
  }

  /** Tuile « Ajouter une pédale » : place le focus sur le choix d'effet. */
  /** Retire une pédale ; s'il n'en reste aucune, le focus revient sur le choix d'effet. */
  removeSlot(uid: string): void {
    this.rack.remove(uid);
    this.focusAddWhenEmpty();
  }

  /** Vide le pédalier ; le bouton se désactive, donc le focus va sur le choix d'effet. */
  clearAll(): void {
    this.rack.clear();
    this.focusAddWhenEmpty();
  }

  private focusAddWhenEmpty(): void {
    if (this.rack.slots().length > 0) return;
    afterNextRender(() => this.focusAdd(), { injector: this.injector });
  }

  focusAdd(): void {
    this.host.nativeElement.querySelector<HTMLSelectElement>('#rack-add')?.focus();
  }

  /**
   * Déplace un effet d'une position (boutons Monter/Descendre du panneau détaillé), annonce le nouvel ordre
   * et garde le focus dans le panneau, qui reste sur l'effet déplacé : si le bouton utilisé devient désactivé
   * (première ou dernière position), le focus passe sur le bouton opposé.
   */
  moveSlot(index: number, delta: -1 | 1): void {
    const slots = this.rack.slots();
    const target = index + delta;
    if (target < 0 || target >= slots.length) return;
    const moved = slots[index];
    this.selectedUid.set(moved.uid);
    this.rack.move(index, target);
    this.announcement.set(`${this.label(moved)} déplacé en position ${target + 1} sur ${slots.length}.`);
    const direction = delta < 0 ? 'up' : 'down';
    const opposite = delta < 0 ? 'down' : 'up';
    afterNextRender(
      () => {
        const item = this.host.nativeElement.querySelector<HTMLElement>('.detail');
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
