import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';

/** Paramètres de la balance stéréo. */
export const BALANCE_PARAMS: readonly EffectParamDef[] = [
  { key: 'pan', label: 'Balance', min: -1, max: 1, step: 0.01, unit: '', defaultValue: 0 },
];

/** Mix par défaut de la balance. */
export const BALANCE_DEFAULT_MIX = 1;

/** Balance stéréo : StereoPannerNode (−1 gauche, +1 droite). */
export class BalanceEffect extends MixableEffect {
  readonly name = 'Balance';
  private readonly panner: StereoPannerNode;

  constructor(ctx: BaseAudioContext) {
    super('balance', BALANCE_PARAMS, ctx, BALANCE_DEFAULT_MIX);
    this.panner = ctx.createStereoPanner();
    this.nodes.push(this.panner);
    this.connectProcessing(this.panner, this.panner);
    this.applyParam('pan', this.params['pan']);
  }

  protected applyParam(key: string, value: number): void {
    if (key === 'pan') {
      this.panner.pan.value = value;
    }
  }
}
