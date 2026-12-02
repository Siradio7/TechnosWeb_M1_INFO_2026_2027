/** Réduit des pics normalisés (0..1) à `count` barres (maximum de chaque tranche), bornées à [min, 1]. */
export function downsamplePeaks(peaks: ArrayLike<number> | null, count: number, min = 0.06): number[] {
  if (!peaks || peaks.length === 0 || count <= 0) return [];
  const out: number[] = [];
  const step = peaks.length / count;
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * step);
    const end = Math.max(start + 1, Math.floor((i + 1) * step));
    let m = 0;
    for (let j = start; j < end && j < peaks.length; j++) {
      const v = Math.abs(peaks[j]);
      if (v > m) m = v; // NaN ignoré
    }
    out.push(Math.min(1, Math.max(min, m)));
  }
  return out;
}
