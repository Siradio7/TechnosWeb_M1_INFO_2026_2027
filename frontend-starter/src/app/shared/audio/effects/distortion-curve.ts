/**
 * Courbe de distorsion douce : y = ((1 + k/10)·x) / (1 + (k/10)·|x|), avec k = amount borné dans [0, 100].
 * Résultat impair, borné dans [−1, 1] ; amount 0 donne l'identité.
 */
export function makeDistortionCurve(amount: number, samples = 2048): Float32Array<ArrayBuffer> {
  const k = Number.isNaN(amount) ? 0 : Math.min(100, Math.max(0, amount));
  const n = Math.max(2, Math.floor(samples));
  const curve = new Float32Array(n);
  const a = k / 10;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / (n - 1) - 1;
    curve[i] = ((1 + a) * x) / (1 + a * Math.abs(x));
  }
  return curve;
}
