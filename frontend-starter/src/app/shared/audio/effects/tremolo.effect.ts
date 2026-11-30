import { EffectParamDef } from './effect-param';
import { Lfo } from './lfo';
import { MixableEffect } from './mixable-effect';

/** Paramètres du trémolo. */
export const TREMOLO_PARAMS: readonly EffectParamDef[] = [
  { key: 'rate', label: 'Vitesse', min: 0.5, max: 15, step: 0.1, unit: 'Hz', defaultValue: 5 },
  { key: 'depth', label: 'Profondeur', min: 0, max: 1, step: 0.01, unit: '', defaultValue: 0.6 },
];

/** Mix par défaut du trémolo. */
export const TREMOLO_DEFAULT_MIX = 1;

/** Trémolo : gain de base 1 − depth/2 modulé par un LFO d'amplitude depth/2 (oscille entre 1 − depth et 1). */
export class TremoloEffect extends MixableEffect {
  readonly name = 'Trémolo';
  private readonly amp: GainNode;
  private readonly lfo: Lfo;

  constructor(ctx: BaseAudioContext) {
    super('tremolo', TREMOLO_PARAMS, ctx, TREMOLO_DEFAULT_MIX);
    this.amp = ctx.createGain();
    this.lfo = new Lfo(ctx, this.params['rate'], 0);
    this.lfo.connect(this.amp.gain);
    this.nodes.push(this.amp);
    this.connectProcessing(this.amp, this.amp);
    for (const def of TREMOLO_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'rate':
        this.lfo.setRate(value);
        break;
      case 'depth':
        this.amp.gain.value = 1 - value / 2;
        this.lfo.setDepth(value / 2);
        break;
    }
  }

  override dispose(): void {
    this.lfo.dispose();
    super.dispose();
  }
}
