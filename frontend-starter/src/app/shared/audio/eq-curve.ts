/** Gain maximal représenté (dB). */
const MAX_DB = 12;

/**
 * Calcule le tracé SVG d'une courbe d'égaliseur.
 * Points répartis régulièrement sur la largeur ; y = milieu − gain × (hauteur/2)/12 (gains bornés à ±12 dB).
 * Un tableau vide donne la ligne médiane.
 */
export function eqCurvePath(gains: readonly number[], width: number, height: number): string {
  const mid = height / 2;
  if (gains.length === 0) return `M 0 ${mid} L ${width} ${mid}`;
  if (gains.length === 1) {
    const y = yOf(gains[0], mid);
    return `M 0 ${y} L ${width} ${y}`;
  }
  const step = width / (gains.length - 1);
  return gains
    .map((g, i) => `${i === 0 ? 'M' : 'L'} ${round(i * step)} ${yOf(g, mid)}`)
    .join(' ');
}

function yOf(gain: number, mid: number): number {
  const g = Math.max(-MAX_DB, Math.min(MAX_DB, Number.isFinite(gain) ? gain : 0));
  return round(mid - (g * mid) / MAX_DB);
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
