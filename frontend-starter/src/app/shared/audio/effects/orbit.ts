/**
 * Position d'une source en orbite circulaire autour de l'auditeur (plan horizontal).
 * À t = 0, la source est devant (x 0, z −radius) puis tourne vers la droite. NaN → 0.
 */
export function orbitPosition(timeSeconds: number, rateHz: number, radius: number): { x: number; z: number } {
  const angle = 2 * Math.PI * rateHz * timeSeconds;
  const x = radius * Math.sin(angle);
  const z = -radius * Math.cos(angle);
  return { x: Number.isNaN(x) ? 0 : x, z: Number.isNaN(z) ? 0 : z };
}
