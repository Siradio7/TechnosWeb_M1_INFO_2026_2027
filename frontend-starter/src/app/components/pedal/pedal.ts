import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { CdkDragHandle } from '@angular/cdk/drag-drop';
import { EffectParamDef } from '../../shared/audio/effects/effect-param';
import { EFFECT_REGISTRY } from '../../shared/audio/effects/effect-registry';
import { formatParam } from '../../shared/audio/effects/format-param';
import { bitcrusherUnavailable } from '../../shared/audio/effects/worklet-loader';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { IconComponent } from '../../shared/components/icon/icon';
import { KnobComponent } from '../../shared/components/knob/knob';
import { EffectParamChange } from '../effect-slot/effect-slot';

/** Potentiomètre affiché sur la pédale. */
interface PedalKnob {
  key: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  valueText: string;
  /** Vrai pour le mix dry/wet (sinon paramètre de l'effet). */
  isMix: boolean;
}

/** Nombre de potentiomètres sur une pédale. */
const KNOB_COUNT = 3;

/** Pédale compacte du pédalier : voyant, 3 potentiomètres et interrupteur Actif / Contourné. */
@Component({
  selector: 'app-pedal',
  imports: [CdkDragHandle, IconComponent, KnobComponent],
  templateUrl: './pedal.html',
  styleUrl: './pedal.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PedalComponent {
  readonly slot = input.required<RackSlot>();
  readonly index = input.required<number>();
  readonly selected = input(false);
  readonly select = output<void>();
  readonly enabledChange = output<boolean>();
  readonly mixChange = output<number>();
  readonly paramChange = output<EffectParamChange>();

  /** Vrai si le module du bitcrusher n'a pas pu être chargé. */
  protected readonly bitcrusherUnavailable = bitcrusherUnavailable.asReadonly();
  /** Nom affiché de l'effet. */
  readonly label = computed(() => EFFECT_REGISTRY[this.slot().kind].label);
  /** Identifiant du titre (pour aria-labelledby). */
  readonly titleId = computed(() => `pedal-${this.slot().uid}-name`);

  /** Réglages principaux, complétés par le mix pour arriver à 3. */
  readonly knobs = computed<PedalKnob[]>(() => {
    const slot = this.slot();
    const entry = EFFECT_REGISTRY[slot.kind];
    const keys = entry.primaryParams ?? entry.paramDefs.map((d) => d.key);
    const defs = keys
      .map((k) => entry.paramDefs.find((d) => d.key === k))
      .filter((d): d is EffectParamDef => d !== undefined)
      .slice(0, KNOB_COUNT);
    const knobs: PedalKnob[] = defs.map((def) => {
      const value = slot.params[def.key] ?? def.defaultValue;
      return {
        key: def.key,
        label: def.label,
        value,
        min: def.min,
        max: def.max,
        step: def.step,
        defaultValue: def.defaultValue,
        valueText: formatParam(def, value),
        isMix: false,
      };
    });
    if (knobs.length < KNOB_COUNT) {
      const mix = Math.round(slot.mix * 100);
      knobs.push({
        key: 'mix',
        label: 'Mix',
        value: mix,
        min: 0,
        max: 100,
        step: 1,
        defaultValue: Math.round(entry.defaultMix * 100),
        valueText: `${mix} %`,
        isMix: true,
      });
    }
    return knobs;
  });

  onKnob(knob: PedalKnob, value: number): void {
    if (knob.isMix) {
      this.mixChange.emit(value / 100);
    } else {
      this.paramChange.emit({ key: knob.key, value });
    }
  }
}
