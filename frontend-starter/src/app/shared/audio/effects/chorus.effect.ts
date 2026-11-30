import { EffectParamDef } from './effect-param';
import { Lfo } from './lfo';
import { MixableEffect } from './mixable-effect';

/** Paramètres du chorus. */
export const CHORUS_PARAMS: readonly EffectParamDef[] = [
  { key: 'rate', label: 'Vitesse', min: 0.1, max: 5, step: 0.1, unit: 'Hz', defaultValue: 1.2 },
  { key: 'depth', label: 'Profondeur', min: 0, max: 0.01, step: 0.0005, unit: 's', defaultValue: 0.003 },
  { key: 'delay', label: 'Retard', min: 0.01, max: 0.05, step: 0.001, unit: 's', defaultValue: 0.025 },
];

/** Mix par défaut du chorus. */
export const CHORUS_DEFAULT_MIX = 0.5;

/** Chorus : DelayNode court dont le retard est modulé par un LFO. */
export class ChorusEffect extends MixableEffect {
  readonly name = 'Chorus';
  private readonly delay: DelayNode;
  private readonly lfo: Lfo;

  constructor(ctx: BaseAudioContext) {
    super('chorus', CHORUS_PARAMS, ctx, CHORUS_DEFAULT_MIX);
    this.delay = ctx.createDelay(0.1);
    this.lfo = new Lfo(ctx, this.params['rate'], 0);
    this.lfo.connect(this.delay.delayTime);
    this.nodes.push(this.delay);
    this.connectProcessing(this.delay, this.delay);
    for (const def of CHORUS_PARAMS) {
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
    }
  }

  /** Profondeur effective bornée pour que le retard reste positif. */
  private updateDepth(): void {
    this.lfo.setDepth(Math.max(0, Math.min(this.params['depth'], this.params['delay'] - 0.001)));
  }

  override dispose(): void {
    this.lfo.dispose();
    super.dispose();
  }
}
