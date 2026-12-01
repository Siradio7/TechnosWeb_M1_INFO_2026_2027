import { BITCRUSHER_DEFAULT_MIX, BITCRUSHER_PARAMS, BitcrusherEffect } from './bitcrusher.effect';
import { BALANCE_DEFAULT_MIX, BALANCE_PARAMS, BalanceEffect } from './balance.effect';
import { CHORUS_DEFAULT_MIX, CHORUS_PARAMS, ChorusEffect } from './chorus.effect';
import { COMPRESSOR_DEFAULT_MIX, COMPRESSOR_PARAMS, CompressorEffect } from './compressor.effect';
import { DELAY_DEFAULT_MIX, DELAY_PARAMS, DelayEffect } from './delay.effect';
import { DISTORTION_DEFAULT_MIX, DISTORTION_PARAMS, DistortionEffect } from './distortion.effect';
import { EffectParamDef } from './effect-param';
import { FLANGER_DEFAULT_MIX, FLANGER_PARAMS, FlangerEffect } from './flanger.effect';
import { KARAOKE_DEFAULT_MIX, KARAOKE_PARAMS, KaraokeEffect } from './karaoke.effect';
import { ORBIT_DEFAULT_MIX, ORBIT_PARAMS, OrbitEffect } from './orbit.effect';
import { PHASER_DEFAULT_MIX, PHASER_PARAMS, PhaserEffect } from './phaser.effect';
import { REVERB_DEFAULT_MIX, REVERB_PARAMS, ReverbEffect } from './reverb.effect';
import { RackEffect, RackEffectKind } from './rack-effect';
import { TREMOLO_DEFAULT_MIX, TREMOLO_PARAMS, TremoloEffect } from './tremolo.effect';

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
  /** Clés des réglages principaux, affichés en potentiomètres sur la pédale (3 au plus). */
  primaryParams?: readonly string[];
}

/** Registre des effets disponibles dans le pédalier. */
export const EFFECT_REGISTRY: Record<RackEffectKind, EffectRegistryEntry> = {
  compressor: {
    label: 'Compresseur',
    create: (ctx) => new CompressorEffect(ctx),
    paramDefs: COMPRESSOR_PARAMS,
    defaultMix: COMPRESSOR_DEFAULT_MIX,
    primaryParams: ['threshold', 'ratio', 'makeup'],
  },
  delay: {
    label: 'Écho',
    create: (ctx) => new DelayEffect(ctx),
    paramDefs: DELAY_PARAMS,
    defaultMix: DELAY_DEFAULT_MIX,
    primaryParams: ['time', 'feedback', 'tone'],
  },
  reverb: {
    label: 'Réverbération',
    create: (ctx, params) => new ReverbEffect(ctx, params),
    paramDefs: REVERB_PARAMS,
    defaultMix: REVERB_DEFAULT_MIX,
    primaryParams: ['duration', 'tone', 'decay'],
    presets: [
      { name: 'small-room', label: 'Petite pièce', params: { duration: 0.6, decay: 4, preDelay: 0.005, tone: 9000 } },
      { name: 'hall', label: 'Salle', params: { duration: 1.8, decay: 3, preDelay: 0.02, tone: 7000 } },
      { name: 'cathedral', label: 'Cathédrale', params: { duration: 6, decay: 2, preDelay: 0.04, tone: 5000 } },
      { name: 'plate', label: 'Plate', params: { duration: 2.5, decay: 5, preDelay: 0, tone: 12000 } },
    ],
  },
  chorus: {
    label: 'Chorus',
    create: (ctx) => new ChorusEffect(ctx),
    paramDefs: CHORUS_PARAMS,
    defaultMix: CHORUS_DEFAULT_MIX,
    primaryParams: ['rate', 'depth', 'delay'],
    presets: [
      { name: 'light', label: 'Léger', params: { rate: 0.8, depth: 0.002, delay: 0.02 } },
      { name: 'thick', label: 'Épais', params: { rate: 1.5, depth: 0.006, delay: 0.035 } },
    ],
  },
  flanger: {
    label: 'Flanger',
    create: (ctx) => new FlangerEffect(ctx),
    paramDefs: FLANGER_PARAMS,
    defaultMix: FLANGER_DEFAULT_MIX,
    primaryParams: ['rate', 'depth', 'feedback'],
    presets: [
      { name: 'jet', label: 'Jet', params: { rate: 0.15, depth: 0.003, delay: 0.007, feedback: 0.7 } },
      { name: 'metallic', label: 'Métallique', params: { rate: 0.8, depth: 0.0012, delay: 0.0045, feedback: 0.85 } },
    ],
  },
  phaser: {
    label: 'Phaser',
    create: (ctx) => new PhaserEffect(ctx),
    paramDefs: PHASER_PARAMS,
    defaultMix: PHASER_DEFAULT_MIX,
    primaryParams: ['rate', 'depth', 'feedback'],
    presets: [
      { name: 'slow', label: 'Lent', params: { rate: 0.2, depth: 1000, frequency: 1200, feedback: 0.4 } },
      { name: 'fast', label: 'Rapide', params: { rate: 2.5, depth: 600, frequency: 900, feedback: 0.2 } },
    ],
  },
  tremolo: {
    label: 'Trémolo',
    create: (ctx) => new TremoloEffect(ctx),
    paramDefs: TREMOLO_PARAMS,
    defaultMix: TREMOLO_DEFAULT_MIX,
    primaryParams: ['rate', 'depth'],
    presets: [
      { name: 'soft', label: 'Doux', params: { rate: 3, depth: 0.3 } },
      { name: 'helicopter', label: 'Hélicoptère', params: { rate: 12, depth: 1 } },
    ],
  },
  distortion: {
    label: 'Distorsion',
    create: (ctx) => new DistortionEffect(ctx),
    paramDefs: DISTORTION_PARAMS,
    defaultMix: DISTORTION_DEFAULT_MIX,
    primaryParams: ['drive', 'tone', 'level'],
  },
  balance: {
    label: 'Balance',
    create: (ctx) => new BalanceEffect(ctx),
    paramDefs: BALANCE_PARAMS,
    defaultMix: BALANCE_DEFAULT_MIX,
    primaryParams: ['pan'],
  },
  orbit: {
    label: 'Son 8D',
    create: (ctx) => new OrbitEffect(ctx),
    paramDefs: ORBIT_PARAMS,
    defaultMix: ORBIT_DEFAULT_MIX,
    primaryParams: ['rate', 'radius'],
    presets: [
      { name: 'slow', label: 'Lent', params: { rate: 0.05, radius: 2 } },
      { name: 'dizzy', label: 'Tournis', params: { rate: 0.5, radius: 1.5 } },
    ],
  },
  bitcrusher: {
    label: 'Bitcrusher',
    create: (ctx, params) => new BitcrusherEffect(ctx, params),
    paramDefs: BITCRUSHER_PARAMS,
    defaultMix: BITCRUSHER_DEFAULT_MIX,
    primaryParams: ['bits', 'downsample'],
    presets: [
      { name: 'console-8bit', label: 'Console 8 bits', params: { bits: 6, downsample: 8 } },
      { name: 'light-lofi', label: 'Lo-fi léger', params: { bits: 12, downsample: 2 } },
      { name: 'broken-radio', label: 'Radio cassée', params: { bits: 4, downsample: 16 } },
    ],
  },
  karaoke: {
    label: 'Karaoké',
    create: (ctx) => new KaraokeEffect(ctx),
    paramDefs: KARAOKE_PARAMS,
    defaultMix: KARAOKE_DEFAULT_MIX,
    primaryParams: ['strength', 'bassCutoff', 'bassLevel'],
    presets: [
      { name: 'vocals-removed', label: 'Voix retirée', params: { strength: 1, bassCutoff: 150, bassLevel: 1 } },
      { name: 'soft', label: 'Doux', params: { strength: 0.7, bassCutoff: 200, bassLevel: 0.8 } },
    ],
  },
};

/** Liste ordonnée des types d'effets. */
export const RACK_EFFECT_KINDS: readonly RackEffectKind[] = [
  'compressor',
  'delay',
  'reverb',
  'chorus',
  'flanger',
  'phaser',
  'tremolo',
  'distortion',
  'bitcrusher',
  'balance',
  'orbit',
  'karaoke',
];
