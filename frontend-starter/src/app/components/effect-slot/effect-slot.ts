import { Component, computed, input, output } from '@angular/core';
import { EffectParamDef } from '../../shared/audio/effects/effect-param';
import { EFFECT_REGISTRY } from '../../shared/audio/effects/effect-registry';
import { RackSlot } from '../../shared/audio/effects/rack-slot';

/** Changement d'un paramètre d'effet. */
export interface EffectParamChange {
  key: string;
  value: number;
}

/** Carte d'un effet du pédalier : activation, mix, paramètres et ordre. */
@Component({
  selector: 'app-effect-slot',
  templateUrl: './effect-slot.html',
  styleUrl: './effect-slot.css',
})
export class EffectSlotComponent {
  readonly slot = input.required<RackSlot>();
  readonly index = input.required<number>();
  readonly count = input.required<number>();

  readonly enabledChange = output<boolean>();
  readonly mixChange = output<number>();
  readonly paramChange = output<EffectParamChange>();
  readonly remove = output<void>();
  readonly moveUp = output<void>();
  readonly moveDown = output<void>();
  readonly presetChange = output<string>();

  /** Nom affiché de l'effet. */
  readonly label = computed(() => EFFECT_REGISTRY[this.slot().kind].label);
  /** Définitions des paramètres de l'effet. */
  readonly paramDefs = computed(() => EFFECT_REGISTRY[this.slot().kind].paramDefs);
  /** Préréglages disponibles (vide si aucun). */
  readonly presets = computed(() => EFFECT_REGISTRY[this.slot().kind].presets ?? []);
  /** Mix en pourcentage. */
  readonly mixPercent = computed(() => Math.round(this.slot().mix * 100));

  /** Valeur courante d'un paramètre. */
  paramValue(def: EffectParamDef): number {
    return this.slot().params[def.key] ?? def.defaultValue;
  }

  /** Valeur formatée avec son unité. */
  formatParam(def: EffectParamDef): string {
    const v = this.paramValue(def);
    const decimals = def.step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(def.step)));
    const text = v.toFixed(decimals);
    return def.unit ? `${text} ${def.unit}` : text;
  }

  onEnabled(event: Event): void {
    this.enabledChange.emit((event.target as HTMLInputElement).checked);
  }

  onMix(event: Event): void {
    this.mixChange.emit(Number((event.target as HTMLInputElement).value) / 100);
  }

  onPreset(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const name = select.value;
    select.value = '';
    if (name) {
      this.presetChange.emit(name);
    }
  }

  onParam(def: EffectParamDef, event: Event): void {
    this.paramChange.emit({ key: def.key, value: Number((event.target as HTMLInputElement).value) });
  }
}
