import { COMPRESSOR_DEFAULT_MIX, COMPRESSOR_PARAMS, CompressorEffect } from './compressor.effect';
import { DELAY_DEFAULT_MIX, DELAY_PARAMS, DelayEffect } from './delay.effect';
import { DISTORTION_DEFAULT_MIX, DISTORTION_PARAMS, DistortionEffect } from './distortion.effect';
import { EffectParamDef } from './effect-param';
import { REVERB_DEFAULT_MIX, REVERB_PARAMS, ReverbEffect } from './reverb.effect';
import { RackEffect, RackEffectKind } from './rack-effect';

/** Préréglage d'un effet : valeurs de paramètres nommées. */
export interface EffectPreset {
  name: string;
  label: string;
  params: Readonly<Record<string, number>>;
}

/** Entrée du registre : nom, fabrique, paramètres, mix par défaut et préréglages éventuels. */
export interface EffectRegistryEntry {
  label: string;
  /** Crée l'effet ; `params` (facultatif) fournit les valeurs initiales pour éviter un calcul inutile. */
  create: (ctx: BaseAudioContext, params?: Readonly<Record<string, number>>) => RackEffect;
  paramDefs: readonly EffectParamDef[];
  defaultMix: number;
  presets?: readonly EffectPreset[];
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
  reverb: {
    label: 'Réverbération',
    create: (ctx, params) => new ReverbEffect(ctx, params),
    paramDefs: REVERB_PARAMS,
    defaultMix: REVERB_DEFAULT_MIX,
    presets: [
      { name: 'small-room', label: 'Petite pièce', params: { duration: 0.6, decay: 4, preDelay: 0.005, tone: 9000 } },
      { name: 'hall', label: 'Salle', params: { duration: 1.8, decay: 3, preDelay: 0.02, tone: 7000 } },
      { name: 'cathedral', label: 'Cathédrale', params: { duration: 6, decay: 2, preDelay: 0.04, tone: 5000 } },
      { name: 'plate', label: 'Plate', params: { duration: 2.5, decay: 5, preDelay: 0, tone: 12000 } },
    ],
  },
  distortion: {
    label: 'Distorsion',
    create: (ctx) => new DistortionEffect(ctx),
    paramDefs: DISTORTION_PARAMS,
    defaultMix: DISTORTION_DEFAULT_MIX,
  },
};

/** Liste ordonnée des types d'effets. */
export const RACK_EFFECT_KINDS: readonly RackEffectKind[] = ['compressor', 'delay', 'reverb', 'distortion'];
