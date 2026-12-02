/**
 * Calcule `buckets` pics dans [0, 1] : pour chaque tranche régulière, le maximum de |échantillon|
 * sur tous les canaux (la dernière tranche prend le reste). NaN ignorés.
 */
export function computePeaks(channels: readonly Float32Array[], buckets: number): Float32Array {
  const n = Math.floor(buckets);
  const length = channels.reduce((m, c) => Math.max(m, c.length), 0);
  if (!Number.isFinite(n) || n <= 0 || length === 0) return new Float32Array(0);
  const peaks = new Float32Array(n);
  const size = Math.max(1, Math.floor(length / n));
  for (let b = 0; b < n; b++) {
    const start = b * size;
    if (start >= length) break;
    const end = b === n - 1 ? length : Math.min(length, start + size);
    let max = 0;
    for (const ch of channels) {
      const stop = Math.min(end, ch.length);
      for (let i = start; i < stop; i++) {
        const v = Math.abs(ch[i]);
        if (v > max) max = v; // NaN : la comparaison est fausse, donc ignoré.
      }
    }
    peaks[b] = Math.min(1, max);
  }
  return peaks;
}

/**
 * Calcule `buckets` niveaux RMS (moyenne quadratique, tous canaux confondus) par tranche régulière.
 * Contrairement au maximum, le RMS reflète le volume perçu : sur un morceau très compressé, dont presque
 * toutes les tranches atteignent la pleine échelle, la forme d'onde garde du relief. NaN ignorés.
 */
export function computeLevels(channels: readonly Float32Array[], buckets: number): Float32Array {
  const n = Math.floor(buckets);
  const length = channels.reduce((m, c) => Math.max(m, c.length), 0);
  if (!Number.isFinite(n) || n <= 0 || length === 0) return new Float32Array(0);
  const levels = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    // Bornes arrondies : les tranches couvrent tout le signal, même quand length n'est pas multiple de n.
    const start = Math.floor((b * length) / n);
    const end = Math.max(start + 1, Math.floor(((b + 1) * length) / n));
    let sum = 0;
    let count = 0;
    for (const ch of channels) {
      const stop = Math.min(end, ch.length);
      for (let i = start; i < stop; i++) {
        const v = ch[i];
        if (Number.isFinite(v)) {
          sum += v * v;
          count++;
        }
      }
    }
    levels[b] = count > 0 ? Math.min(1, Math.sqrt(sum / count)) : 0;
  }
  return levels;
}

/** Normalise les pics par leur maximum (si > 0) pour exploiter toute la hauteur, sans dépasser 1. */
export function normalizePeaks(peaks: Float32Array): Float32Array {
  let max = 0;
  for (const v of peaks) if (v > max) max = v;
  const out = new Float32Array(peaks.length);
  if (max <= 0) return out;
  for (let i = 0; i < peaks.length; i++) {
    const v = peaks[i] / max;
    out[i] = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  }
  return out;
}

/** Convertit une abscisse en temps, borné dans [0, duration] (0 si largeur ou durée invalide). */
export function timeAtX(x: number, width: number, duration: number): number {
  if (!(width > 0) || !(duration > 0) || !Number.isFinite(duration) || !Number.isFinite(x)) return 0;
  return Math.min(duration, Math.max(0, (x / width) * duration));
}

/** Convertit un temps en abscisse, bornée dans [0, width] (0 si largeur ou durée invalide). */
export function xAtTime(t: number, width: number, duration: number): number {
  if (!(width > 0) || !(duration > 0) || !Number.isFinite(t)) return 0;
  return Math.min(width, Math.max(0, (t / duration) * width));
}
