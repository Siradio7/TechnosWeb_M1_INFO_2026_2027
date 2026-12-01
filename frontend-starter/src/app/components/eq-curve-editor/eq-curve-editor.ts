import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { eqCurvePath } from '../../shared/audio/eq-curve';
import {
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EqPresetName,
} from '../../shared/audio/effects/equalizer-bands';

/** Largeur du repère SVG. */
const VIEW_W = 1000;
/** Hauteur du repère SVG. */
const VIEW_H = 220;
/** Pas clavier fin (dB). */
const STEP_DB = 0.5;
/** Pas clavier large (dB). */
const PAGE_DB = 3;

/**
 * Éditeur graphique de l'égaliseur 10 bandes : presets, activation et courbe
 * dont chaque bande se règle par une poignée (role="slider") au clavier, à la souris ou au doigt.
 */
@Component({
  selector: 'app-eq-curve-editor',
  templateUrl: './eq-curve-editor.html',
  styleUrl: './eq-curve-editor.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EqCurveEditorComponent {
  readonly eq = inject(EqualizerService);
  readonly bands = EQ_BANDS;
  readonly min = EQ_MIN_DB;
  readonly max = EQ_MAX_DB;
  readonly viewBox = `0 0 ${VIEW_W} ${VIEW_H}`;
  /** Les points de la courbe sont ramenés au centre des 10 colonnes. */
  readonly curveTransform = `translate(${VIEW_W / 20} 0) scale(0.9 1)`;
  readonly presets = (Object.keys(EQ_PRESETS) as EqPresetName[]).map((name) => ({
    name,
    label: EQ_PRESETS[name].label,
  }));
  /** Ordonnées des repères 0 dB et ±6 dB. */
  readonly guides = [6, 0, -6].map((db) => ({ db, y: this.yOf(db) }));

  /** Tracé de la courbe (ramené aux centres des colonnes par `curveTransform`). */
  readonly curve = computed(() => eqCurvePath(this.eq.gains(), VIEW_W, VIEW_H));
  /** Aire sous la courbe, fermée en bas du repère. */
  readonly area = computed(() => `${this.curve()} L ${VIEW_W} ${VIEW_H} L 0 ${VIEW_H} Z`);

  dragIndex = -1;
  /** Écart vertical entre le pointeur et le centre de la poignée au moment de la saisie. */
  private grabOffsetY = 0;

  /** Position verticale d'une poignée, en pourcentage de la hauteur. */
  topPercent(db: number): number {
    return (this.yOf(db) / VIEW_H) * 100;
  }

  /** Position horizontale d'une poignée (centre de sa colonne), en pourcentage. */
  leftPercent(index: number): number {
    return ((index + 0.5) / this.bands.length) * 100;
  }

  /** Nom accessible d'une poignée (« Bande 1k Hz »). */
  bandLabel(label: string): string {
    return `Bande ${label} Hz`;
  }

  /** Valeur en dB avec signe (« +3 dB », « 0 dB », « −6 dB »). */
  formatDb(db: number): string {
    if (db > 0) return `+${db} dB`;
    if (db < 0) return `−${Math.abs(db)} dB`;
    return '0 dB';
  }

  onPreset(name: EqPresetName): void {
    this.eq.applyPreset(name);
  }

  onEnabled(event: Event): void {
    this.eq.setEnabled((event.target as HTMLInputElement).checked);
  }

  onKeydown(index: number, event: KeyboardEvent): void {
    const current = this.eq.gains()[index];
    let next: number;
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowRight':
        next = current + STEP_DB;
        break;
      case 'ArrowDown':
      case 'ArrowLeft':
        next = current - STEP_DB;
        break;
      case 'PageUp':
        next = current + PAGE_DB;
        break;
      case 'PageDown':
        next = current - PAGE_DB;
        break;
      case 'Home':
        next = this.min;
        break;
      case 'End':
        next = this.max;
        break;
      default:
        return;
    }
    event.preventDefault();
    this.setGain(index, next);
  }

  onPointerDown(index: number, event: PointerEvent): void {
    if (event.button !== 0) return;
    const el = event.currentTarget as HTMLElement;
    el.setPointerCapture(event.pointerId);
    el.focus();
    this.dragIndex = index;
    // Saisie hors du centre : on mémorise l'écart pour que la valeur ne saute pas au premier mouvement.
    const stage = el.parentElement?.getBoundingClientRect();
    if (stage && stage.height > 0) {
      const db = this.eq.gains()[index] ?? 0;
      const centerY = stage.top + (0.5 - db / (2 * this.max)) * stage.height;
      this.grabOffsetY = event.clientY - centerY;
    } else {
      this.grabOffsetY = 0;
    }
    event.preventDefault();
  }

  onPointerMove(index: number, event: PointerEvent): void {
    if (this.dragIndex !== index) return;
    const stage = (event.currentTarget as HTMLElement).parentElement;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.height <= 0) return;
    const ratio = (event.clientY - this.grabOffsetY - rect.top) / rect.height;
    // ratio 0 → +12 dB, 0.5 → 0 dB, 1 → −12 dB.
    this.setGain(index, (0.5 - ratio) * 2 * this.max);
  }

  onPointerUp(event: PointerEvent): void {
    this.dragIndex = -1;
    const el = event.currentTarget as HTMLElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  }

  onDoubleClick(index: number): void {
    this.setGain(index, 0);
  }

  /** Arrondit au demi-dB, borne et applique si la valeur change. */
  private setGain(index: number, db: number): void {
    const v = Math.min(this.max, Math.max(this.min, Math.round(db / STEP_DB) * STEP_DB));
    if (v !== this.eq.gains()[index]) this.eq.setGain(index, v);
  }

  private yOf(db: number): number {
    return VIEW_H / 2 - (db * VIEW_H) / 2 / this.max;
  }
}
