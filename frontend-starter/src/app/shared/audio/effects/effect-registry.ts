import { COMPRESSOR_DEFAULT_MIX, COMPRESSOR_PARAMS, CompressorEffect } from './compressor.effect';
import { DELAY_DEFAULT_MIX, DELAY_PARAMS, DelayEffect } from './delay.effect';
import { DISTORTION_DEFAULT_MIX, DISTORTION_PARAMS, DistortionEffect } from './distortion.effect';
import { EffectParamDef } from './effect-param';
import { RackEffect, RackEffectKind } from './rack-effect';

/** Entrée du registre : nom, fabrique, paramètres et mix par défaut. */
export interface EffectRegistryEntry {
  label: string;
  create: (ctx: BaseAudioContext) => RackEffect;
  paramDefs: readonly EffectParamDef[];
  defaultMix: number;
}

/** Registre des effets disponibles dans le pédalier. */
export const EFFECT_REGISTRY: Record<RackEffectKind, EffectRegistryEntry> = {
  compressor: {
    label: 'Compresseur',
    create: (ctx) => new CompressorEffect(ctx),
    paramDefs: COMPRESSOR_PARAMS,
    defaultMix: COMPRESSOR_DEFAULT_MIX,
  },
  delay: {
    label: 'Écho',
    create: (ctx) => new DelayEffect(ctx),
    paramDefs: DELAY_PARAMS,
    defaultMix: DELAY_DEFAULT_MIX,
  },
  distortion: {
    label: 'Distorsion',
    create: (ctx) => new DistortionEffect(ctx),
    paramDefs: DISTORTION_PARAMS,
    defaultMix: DISTORTION_DEFAULT_MIX,
  },
};

/** Liste ordonnée des types d'effets. */
export const RACK_EFFECT_KINDS: readonly RackEffectKind[] = ['compressor', 'delay', 'distortion'];
