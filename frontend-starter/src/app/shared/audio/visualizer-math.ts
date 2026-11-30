/** Mode d'affichage du visualiseur. */
export type VisualizerMode = 'spectrum' | 'oscilloscope';

/**
 * Regroupe les bins FFT en `barCount` barres réparties sur une échelle logarithmique.
 * @returns `barCount` valeurs dans [0, 1].
 */
export function computeBars(
  frequencyData: ArrayLike<number>,
  barCount: number,
  sampleRate = 44100,
  minHz = 20,
  maxHz = 20000,
): number[] {
  if (barCount <= 0) return [];
  const n = frequencyData.length;
  const bars = new Array<number>(barCount).fill(0);
  if (n === 0) return bars;
  // Une échelle logarithmique exige 0 < minHz < maxHz ; sinon toutes les barres vaudraient NaN.
  if (!(minHz > 0) || !(maxHz > minHz)) return bars;
  const binHz = sampleRate / (2 * n);
  const ratio = maxHz / minHz;
  for (let i = 0; i < barCount; i++) {
    const f0 = minHz * Math.pow(ratio, i / barCount);
    const f1 = minHz * Math.pow(ratio, (i + 1) / barCount);
    const start = Math.max(0, Math.ceil(f0 / binHz));
    let sum = 0;
    let count = 0;
    for (let b = start; b < n && b * binHz < f1; b++) {
      sum += frequencyData[b];
      count++;
    }
    if (count > 0) {
      bars[i] = sum / count / 255;
    } else {
      const center = Math.sqrt(f0 * f1);
      const nearest = Math.min(n - 1, Math.max(0, Math.round(center / binHz)));
      bars[i] = frequencyData[nearest] / 255;
    }
    bars[i] = Math.min(1, Math.max(0, bars[i]));
  }
  return bars;
}

/** RMS normalisé dans [0, 1] de données temporelles en octets centrées sur 128. */
export function computeRms(timeDomainData: ArrayLike<number>): number {
  const n = timeDomainData.length;
  if (n === 0) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const v = (timeDomainData[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / n));
}

/** Convertit un RMS linéaire en dB, borné à −60 dB. */
export function rmsToDb(rms: number): number {
  if (rms <= 0) return -60;
  return Math.max(-60, 20 * Math.log10(rms));
}

/** Convertit [−60, 0] dB en [0, 1] linéairement (borné). */
export function dbToMeter(db: number): number {
  return Math.min(1, Math.max(0, (db + 60) / 60));
}
