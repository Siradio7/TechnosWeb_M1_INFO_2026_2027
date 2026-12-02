/** Plancher des vu-mètres (dB FS). */
export const METER_FLOOR_DB = -60;

/** Niveau crête et efficace d'un bloc d'échantillons. */
export interface MeterReading {
  peak: number;
  rms: number;
}

/** Calcule la crête et la valeur efficace (RMS) d'échantillons dans [-1, 1]. */
export function meterReading(samples: ArrayLike<number>): MeterReading {
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i];
    const a = Math.abs(v);
    if (a > peak) peak = a;
    sum += v * v;
  }
  return { peak, rms: samples.length ? Math.sqrt(sum / samples.length) : 0 };
}

/** Amplitude linéaire → dB FS, borné au plancher. */
export function toDb(amplitude: number): number {
  if (!(amplitude > 0)) return METER_FLOOR_DB;
  return Math.max(METER_FLOOR_DB, Math.min(0, 20 * Math.log10(amplitude)));
}

/** dB FS → fraction [0, 1] de la hauteur du vu-mètre. */
export function dbToFraction(db: number): number {
  return (Math.min(0, Math.max(METER_FLOOR_DB, db)) - METER_FLOOR_DB) / -METER_FLOOR_DB;
}

/** Retombée progressive : on monte instantanément, on redescend d'au plus `fall` par image. */
export function smoothLevel(previous: number, next: number, fall = 0.06): number {
  return next >= previous ? next : Math.max(next, previous - fall);
}
