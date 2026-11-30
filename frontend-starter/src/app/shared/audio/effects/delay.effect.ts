import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';

/** Paramètres de l'écho. */
export const DELAY_PARAMS: readonly EffectParamDef[] = [
  { key: 'time', label: 'Temps', min: 0.01, max: 2, step: 0.01, unit: 's', defaultValue: 0.35 },
  { key: 'feedback', label: 'Réinjection', min: 0, max: 0.95, step: 0.01, unit: '', defaultValue: 0.4 },
  { key: 'tone', label: 'Tonalité', min: 500, max: 12000, step: 100, unit: 'Hz', defaultValue: 4000 },
];

/** Mix par défaut de l'écho. */
export const DELAY_DEFAULT_MIX = 0.35;

/** Écho : DelayNode avec boucle de rétroaction filtrée (delay → passe-bas → gain → delay). */
export class DelayEffect extends MixableEffect {
  readonly name = 'Écho';
  private readonly delay: DelayNode;
  private readonly toneFilter: BiquadFilterNode;
  private readonly feedbackGain: GainNode;

  constructor(ctx: BaseAudioContext) {
    super('delay', DELAY_PARAMS, ctx, DELAY_DEFAULT_MIX);
    this.delay = ctx.createDelay(2);
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.feedbackGain = ctx.createGain();
    this.nodes.push(this.delay, this.toneFilter, this.feedbackGain);
    this.delay.connect(this.toneFilter);
    this.toneFilter.connect(this.feedbackGain);
    this.feedbackGain.connect(this.delay);
    this.connectProcessing(this.delay, this.delay);
    for (const def of DELAY_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'time':
        this.delay.delayTime.value = value;
        break;
      case 'feedback':
        this.feedbackGain.gain.value = Math.min(0.95, value);
        break;
      case 'tone':
        this.toneFilter.frequency.value = value;
        break;
    }
  }
}
