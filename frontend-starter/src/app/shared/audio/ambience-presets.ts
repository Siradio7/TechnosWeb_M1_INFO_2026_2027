import { RackEffectKind } from './effects/rack-effect';

/** Ambiance : vitesse, hauteur, égaliseur et pédalier appliqués d'un coup. */
export interface AmbiencePreset {
  name: string;
  label: string;
  description: string;
  playbackRate: number;
  preservePitch: boolean;
  eqGains: readonly number[];
  rack: readonly { kind: RackEffectKind; mix?: number; params?: Readonly<Record<string, number>> }[];
}

/** Ambiances prédéfinies (toutes les valeurs restent dans les bornes des paramètres). */
export const AMBIENCE_PRESETS: readonly AmbiencePreset[] = [
  {
    name: 'none',
    label: 'Aucune',
    description: 'Son d’origine, sans effet.',
    playbackRate: 1,
    preservePitch: true,
    eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    rack: [],
  },
  {
    name: 'slowed-reverb',
    label: 'Slowed + Reverb',
    description: 'Ralenti, plus grave, noyé dans une grande réverbération.',
    playbackRate: 0.85,
    preservePitch: false,
    eqGains: [4, 3, 2, 0, 0, 0, 0, -1, -2, -2],
    rack: [{ kind: 'reverb', mix: 0.45, params: { duration: 6, decay: 3, preDelay: 0.03, tone: 6000 } }],
  },
  {
    name: 'nightcore',
    label: 'Nightcore',
    description: 'Accéléré et plus aigu, brillant et punchy.',
    playbackRate: 1.25,
    preservePitch: false,
    eqGains: [3, 2, 0, 0, 0, 0, 1, 2, 3, 3],
    rack: [{ kind: 'compressor', params: { threshold: -18, ratio: 2.5, knee: 20, attack: 0.01, release: 0.2, makeup: 2 } }],
  },
  {
    name: 'lofi',
    label: 'Lo-fi',
    description: 'Cassette chaude et étouffée, légèrement instable.',
    playbackRate: 0.95,
    preservePitch: false,
    eqGains: [0, 1, 2, 2, 1, 0, -2, -5, -9, -12],
    rack: [
      { kind: 'distortion', mix: 0.35, params: { drive: 12, tone: 3500, level: -4 } },
      { kind: 'chorus', mix: 0.4, params: { rate: 0.3, depth: 0.0015, delay: 0.02 } },
      { kind: 'bitcrusher', mix: 0.5, params: { bits: 10, downsample: 2 } },
    ],
  },
  {
    name: 'concert',
    label: 'Concert',
    description: 'Comme dans une salle de concert.',
    playbackRate: 1,
    preservePitch: true,
    eqGains: [1, 1, 0, 0, 0, 0, 0, 1, 1, 0],
    rack: [
      { kind: 'compressor', params: { threshold: -20, ratio: 3, knee: 20, attack: 0.01, release: 0.25, makeup: 2 } },
      { kind: 'reverb', mix: 0.35, params: { duration: 1.8, decay: 2.5, preDelay: 0.025, tone: 7000 } },
    ],
  },
  {
    name: 'radio',
    label: 'Radio',
    description: 'Vieux poste ou téléphone : médiums serrés et compressés.',
    playbackRate: 1,
    preservePitch: true,
    eqGains: [-12, -12, -8, -2, 4, 6, 5, 0, -10, -12],
    rack: [
      { kind: 'compressor', params: { threshold: -30, ratio: 10, knee: 6, attack: 0.003, release: 0.15, makeup: 8 } },
      { kind: 'distortion', mix: 0.3, params: { drive: 15, tone: 4000, level: -4 } },
    ],
  },
];
