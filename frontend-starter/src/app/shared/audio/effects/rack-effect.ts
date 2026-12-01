import { AudioEffect } from './effect';
import { EffectParamDef } from './effect-param';

/** Types d'effets disponibles dans le pédalier. */
export type RackEffectKind =
  | 'compressor'
  | 'delay'
  | 'reverb'
  | 'chorus'
  | 'flanger'
  | 'phaser'
  | 'tremolo'
  | 'distortion'
  | 'balance'
  | 'orbit'
  | 'bitcrusher'
  | 'karaoke';

/** Effet du pédalier : paramètres réglables, mélange dry/wet et bypass. */
export interface RackEffect extends AudioEffect {
  readonly kind: RackEffectKind;
  readonly paramDefs: readonly EffectParamDef[];
  setParam(key: string, value: number): void;
  getParam(key: string): number;
  setMix(mix: number): void;
  readonly mix: number;
  setBypassed(b: boolean): void;
  readonly bypassed: boolean;
}
