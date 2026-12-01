import { Component, computed, input, output } from '@angular/core';
import { KNOB_STROKE, knobGeometry } from './knob-geometry';

/** Pixels de glissement vertical correspondant à toute la plage. */
const DRAG_RANGE_PX = 200;
/** Facteur de précision quand Maj est enfoncée. */
const FINE_FACTOR = 5;

/**
 * Potentiomètre rotatif accessible (role="slider") : clavier, glisser vertical et double-clic
 * pour revenir à la valeur par défaut.
 */
@Component({
  selector: 'app-knob',
  templateUrl: './knob.html',
  styleUrl: './knob.css',
  // Largeur fixe (bouton + marge) : les libellés longs sont tronqués au lieu de chevaucher le voisin.
  host: { '[style.width.px]': 'size() + 12' },
})
export class KnobComponent {
  /** Valeur courante. */
  readonly value = input.required<number>();
  readonly min = input(0);
  readonly max = input(1);
  readonly step = input(0.01);
  /** Valeur rétablie par double-clic (min par défaut). */
  readonly defaultValue = input<number | null>(null);
  /** Nom accessible et libellé affiché. */
  readonly label = input.required<string>();
  /** Valeur formatée (ex. « −24 dB »). */
  readonly valueText = input.required<string>();
  /** Diamètre en pixels. */
  readonly size = input(52);
  readonly disabled = input(false);
  /** Nouvelle valeur demandée par l'utilisateur. */
  readonly valueChange = output<number>();

  protected readonly stroke = KNOB_STROKE;
  protected readonly geometry = computed(() => knobGeometry(this.value(), this.min(), this.max(), this.size()));
  protected readonly center = computed(() => this.size() / 2);

  private dragStartY = 0;
  private dragStartValue = 0;
  private dragging = false;
  /** État de la touche Maj au dernier mouvement : un changement repart de la position courante. */
  private dragShift: boolean | null = null;
  /** Dernière valeur brute (non arrondie) calculée pendant le glisser. */
  private dragRaw = 0;

  protected onKeydown(event: KeyboardEvent): void {
    if (this.disabled()) return;
    const step = this.step();
    let next: number;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = this.value() - step;
        break;
      case 'ArrowRight':
      case 'ArrowUp':
        next = this.value() + step;
        break;
      case 'PageDown':
        next = this.value() - step * 10;
        break;
      case 'PageUp':
        next = this.value() + step * 10;
        break;
      case 'Home':
        next = this.min();
        break;
      case 'End':
        next = this.max();
        break;
      default:
        return;
    }
    event.preventDefault();
    this.emit(next);
  }

  protected onPointerDown(event: PointerEvent): void {
    if (this.disabled() || event.button !== 0) return;
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    el.focus();
    this.dragging = true;
    this.dragStartY = event.clientY;
    this.dragStartValue = this.value();
    this.dragRaw = this.value();
    this.dragShift = null;
    event.preventDefault();
  }

  protected onPointerMove(event: PointerEvent): void {
    if (!this.dragging) return;
    // Maj appuyée ou relâchée en cours de route : on repart d'ici pour éviter un saut de valeur.
    if (this.dragShift === null) {
      this.dragShift = event.shiftKey;
    } else if (event.shiftKey !== this.dragShift) {
      this.dragShift = event.shiftKey;
      this.dragStartY = event.clientY;
      this.dragStartValue = this.dragRaw;
    }
    const range = this.max() - this.min();
    const factor = event.shiftKey ? FINE_FACTOR : 1;
    const delta = ((this.dragStartY - event.clientY) / (DRAG_RANGE_PX * factor)) * range;
    this.dragRaw = Math.min(this.max(), Math.max(this.min(), this.dragStartValue + delta));
    this.emit(this.dragRaw);
  }

  /** Termine le glisser (capture perdue, bouton relâché ailleurs…). */
  protected endDrag(): void {
    this.dragging = false;
  }

  protected onPointerUp(event: PointerEvent): void {
    if (!this.dragging) return;
    this.dragging = false;
    const el = event.currentTarget as HTMLElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  }

  protected onDoubleClick(): void {
    if (this.disabled()) return;
    this.emit(this.defaultValue() ?? this.min());
  }

  /** Borne, arrondit au pas et émet si la valeur change. */
  private emit(raw: number): void {
    const min = this.min();
    const max = this.max();
    const step = this.step();
    let v = Math.min(max, Math.max(min, raw));
    if (step > 0) {
      v = min + Math.round((v - min) / step) * step;
      const decimals = Math.max(0, Math.ceil(-Math.log10(step)) + 1);
      v = Math.min(max, Math.max(min, Number(v.toFixed(decimals))));
    }
    if (v !== this.value()) this.valueChange.emit(v);
  }
}
