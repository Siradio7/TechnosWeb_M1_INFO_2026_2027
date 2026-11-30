import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';

/** Paramètres du compresseur. */
export const COMPRESSOR_PARAMS: readonly EffectParamDef[] = [
  { key: 'threshold', label: 'Seuil', min: -60, max: 0, step: 1, unit: 'dB', defaultValue: -24 },
  { key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, unit: ':1', defaultValue: 4 },
  { key: 'knee', label: 'Genou', min: 0, max: 40, step: 1, unit: 'dB', defaultValue: 30 },
  { key: 'attack', label: 'Attaque', min: 0, max: 1, step: 0.001, unit: 's', defaultValue: 0.003 },
  { key: 'release', label: 'Relâchement', min: 0.01, max: 1, step: 0.01, unit: 's', defaultValue: 0.25 },
  { key: 'makeup', label: 'Gain de compensation', min: 0, max: 24, step: 0.5, unit: 'dB', defaultValue: 0 },
];

/** Mix par défaut du compresseur. */
export const COMPRESSOR_DEFAULT_MIX = 1;

/** Compresseur : DynamicsCompressorNode suivi d'un gain de compensation. */
export class CompressorEffect extends MixableEffect {
  readonly name = 'Compresseur';
  private readonly compressor: DynamicsCompressorNode;
  private readonly makeupGain: GainNode;

  constructor(ctx: BaseAudioContext) {
    super('compressor', COMPRESSOR_PARAMS, ctx, COMPRESSOR_DEFAULT_MIX);
    this.compressor = ctx.createDynamicsCompressor();
    this.makeupGain = ctx.createGain();
    this.nodes.push(this.compressor, this.makeupGain);
    this.compressor.connect(this.makeupGain);
    this.connectProcessing(this.compressor, this.makeupGain);
    for (const def of COMPRESSOR_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'threshold':
        this.compressor.threshold.value = value;
        break;
      case 'ratio':
        this.compressor.ratio.value = value;
        break;
      case 'knee':
        this.compressor.knee.value = value;
        break;
      case 'attack':
        this.compressor.attack.value = value;
        break;
      case 'release':
        this.compressor.release.value = value;
        break;
      case 'makeup':
        this.makeupGain.gain.value = Math.pow(10, value / 20);
        break;
    }
  }
}
