/** Bandes de l'égaliseur 10 bandes (fréquence centrale, type de filtre, libellé court). */
export const EQ_BANDS: readonly { frequency: number; type: BiquadFilterType; label: string }[] = [
  { frequency: 31, type: 'lowshelf', label: '31' },
  { frequency: 62, type: 'peaking', label: '62' },
  { frequency: 125, type: 'peaking', label: '125' },
  { frequency: 250, type: 'peaking', label: '250' },
  { frequency: 500, type: 'peaking', label: '500' },
  { frequency: 1000, type: 'peaking', label: '1k' },
  { frequency: 2000, type: 'peaking', label: '2k' },
  { frequency: 4000, type: 'peaking', label: '4k' },
  { frequency: 8000, type: 'peaking', label: '8k' },
  { frequency: 16000, type: 'highshelf', label: '16k' },
];

/** Gain minimal d'une bande (dB). */
export const EQ_MIN_DB = -12;
/** Gain maximal d'une bande (dB). */
export const EQ_MAX_DB = 12;
/** Facteur de qualité des filtres en cloche. */
export const EQ_PEAKING_Q = 1.41;

/** Noms des presets disponibles. */
export type EqPresetName = 'flat' | 'bass' | 'vocal' | 'rock' | 'electro';

/** Presets de l'égaliseur (gains en dB, un par bande). */
export const EQ_PRESETS: Record<EqPresetName, { label: string; gains: readonly number[] }> = {
  flat: { label: 'Plat', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  bass: { label: 'Basses +', gains: [6, 5, 4, 2, 0, 0, 0, 0, 0, 0] },
  vocal: { label: 'Voix', gains: [-2, -2, -1, 0, 2, 4, 4, 3, 1, 0] },
  rock: { label: 'Rock', gains: [5, 4, 2, -1, -2, -1, 2, 3, 4, 4] },
  electro: { label: 'Électro', gains: [5, 4, 1, 0, -2, 1, 0, 2, 4, 5] },
};

/** Borne un gain dans [EQ_MIN_DB, EQ_MAX_DB] (NaN → 0). */
export function clampDb(db: number): number {
  if (Number.isNaN(db)) {
    return 0;
  }
  return Math.min(EQ_MAX_DB, Math.max(EQ_MIN_DB, db));
}
