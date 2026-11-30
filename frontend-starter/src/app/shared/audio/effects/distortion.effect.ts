import { makeDistortionCurve } from './distortion-curve';
import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';

/** Paramètres de la distorsion. */
export const DISTORTION_PARAMS: readonly EffectParamDef[] = [
  { key: 'drive', label: 'Saturation', min: 0, max: 100, step: 1, unit: '', defaultValue: 30 },
  { key: 'tone', label: 'Tonalité', min: 500, max: 12000, step: 100, unit: 'Hz', defaultValue: 6000 },
  { key: 'level', label: 'Niveau', min: -24, max: 6, step: 0.5, unit: 'dB', defaultValue: -6 },
];

/** Mix par défaut de la distorsion. */
export const DISTORTION_DEFAULT_MIX = 1;

/** Distorsion : WaveShaperNode → passe-bas → gain de niveau. */
export class DistortionEffect extends MixableEffect {
  readonly name = 'Distorsion';
  private readonly shaper: WaveShaperNode;
  private readonly toneFilter: BiquadFilterNode;
  private readonly levelGain: GainNode;

  constructor(ctx: BaseAudioContext) {
    super('distortion', DISTORTION_PARAMS, ctx, DISTORTION_DEFAULT_MIX);
    this.shaper = ctx.createWaveShaper();
    this.shaper.oversample = '4x';
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.levelGain = ctx.createGain();
    this.nodes.push(this.shaper, this.toneFilter, this.levelGain);
    this.shaper.connect(this.toneFilter);
    this.toneFilter.connect(this.levelGain);
    this.connectProcessing(this.shaper, this.levelGain);
    for (const def of DISTORTION_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'drive':
        this.shaper.curve = makeDistortionCurve(value);
        break;
      case 'tone':
        this.toneFilter.frequency.value = value;
        break;
      case 'level':
        this.levelGain.gain.value = Math.pow(10, value / 20);
        break;
    }
  }
}
