import { EffectParamDef } from './effect-param';
import { Lfo } from './lfo';
import { MixableEffect } from './mixable-effect';

/** Paramètres du flanger. */
export const FLANGER_PARAMS: readonly EffectParamDef[] = [
  { key: 'rate', label: 'Vitesse', min: 0.05, max: 5, step: 0.05, unit: 'Hz', defaultValue: 0.25 },
  { key: 'depth', label: 'Profondeur', min: 0, max: 0.004, step: 0.0001, unit: 's', defaultValue: 0.0015 },
  { key: 'delay', label: 'Retard', min: 0.003, max: 0.012, step: 0.0005, unit: 's', defaultValue: 0.005 },
  { key: 'feedback', label: 'Réinjection', min: 0, max: 0.9, step: 0.01, unit: '', defaultValue: 0.5 },
];

/** Mix par défaut du flanger. */
export const FLANGER_DEFAULT_MIX = 0.5;

/** Taille d'un bloc de rendu Web Audio (échantillons). */
const RENDER_QUANTUM = 128;

/**
 * Flanger : DelayNode très court modulé par un LFO, avec boucle de rétroaction (delay → gain → delay).
 *
 * Limite de la Web Audio API : un DelayNode placé dans un cycle ne peut pas descendre sous un bloc
 * de rendu (128 échantillons, ≈ 2,9 ms à 44,1 kHz). Le retard minimal et la profondeur effective
 * sont donc choisis pour que le retard instantané (retard ± profondeur) reste au-dessus de cette limite.
 */
export class FlangerEffect extends MixableEffect {
  readonly name = 'Flanger';
  private readonly delay: DelayNode;
  private readonly feedbackGain: GainNode;
  private readonly lfo: Lfo;
  /** Retard minimal atteignable dans la boucle, avec une petite marge. */
  private readonly minLoopDelay: number;

  constructor(ctx: BaseAudioContext) {
    super('flanger', FLANGER_PARAMS, ctx, FLANGER_DEFAULT_MIX);
    const sampleRate = ctx.sampleRate > 0 ? ctx.sampleRate : 44100;
    this.minLoopDelay = RENDER_QUANTUM / sampleRate + 0.0002;
    this.delay = ctx.createDelay(0.05);
    this.feedbackGain = ctx.createGain();
    this.lfo = new Lfo(ctx, this.params['rate'], 0);
    this.lfo.connect(this.delay.delayTime);
    this.nodes.push(this.delay, this.feedbackGain);
    this.delay.connect(this.feedbackGain);
    this.feedbackGain.connect(this.delay);
    this.connectProcessing(this.delay, this.delay);
    for (const def of FLANGER_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'rate':
        this.lfo.setRate(value);
        break;
      case 'delay':
        this.delay.delayTime.value = value;
        this.updateDepth();
        break;
      case 'depth':
        this.updateDepth();
        break;
      case 'feedback':
        this.feedbackGain.gain.value = Math.min(0.9, value);
        break;
    }
  }

  /** Profondeur effective bornée pour que le retard instantané reste au-dessus du minimum d'un cycle. */
  private updateDepth(): void {
    this.lfo.setDepth(Math.max(0, Math.min(this.params['depth'], this.params['delay'] - this.minLoopDelay)));
  }

  override dispose(): void {
    this.lfo.dispose();
    super.dispose();
  }
}
