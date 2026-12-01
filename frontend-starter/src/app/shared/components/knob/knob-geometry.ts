/** Géométrie SVG d'un potentiomètre. */
export interface KnobGeometry {
  /** Arc complet de la piste (270°). */
  trackPath: string;
  /** Arc de la valeur courante (vide si la valeur est au minimum). */
  valuePath: string;
  /** Extrémité de l'aiguille (abscisse). */
  pointerX: number;
  /** Extrémité de l'aiguille (ordonnée). */
  pointerY: number;
}

/** Angle de départ de l'arc (degrés, sens horaire depuis l'axe x). */
const START_DEG = 135;
/** Amplitude de l'arc (degrés). */
const SWEEP_DEG = 270;
/** Épaisseur du trait des arcs. */
export const KNOB_STROKE = 4;

/**
 * Calcule les tracés d'un potentiomètre de `size` pixels pour une valeur dans [min, max].
 * La valeur est bornée ; si min = max, la position vaut 0.
 */
export function knobGeometry(value: number, min: number, max: number, size: number): KnobGeometry {
  const span = max - min;
  const v = Number.isFinite(value) ? value : min;
  const t = span > 0 ? Math.min(1, Math.max(0, (v - min) / span)) : 0;
  const c = size / 2;
  const r = c - KNOB_STROKE / 2 - 1;
  const point = (deg: number, radius: number): [number, number] => {
    const a = (deg * Math.PI) / 180;
    return [round(c + radius * Math.cos(a)), round(c + radius * Math.sin(a))];
  };
  const [sx, sy] = point(START_DEG, r);
  const [ex, ey] = point(START_DEG + SWEEP_DEG, r);
  const trackPath = `M ${sx} ${sy} A ${r} ${r} 0 1 1 ${ex} ${ey}`;
  const valueDeg = START_DEG + SWEEP_DEG * t;
  let valuePath = '';
  if (t > 0) {
    const [vx, vy] = point(valueDeg, r);
    const large = SWEEP_DEG * t > 180 ? 1 : 0;
    valuePath = `M ${sx} ${sy} A ${r} ${r} 0 ${large} 1 ${vx} ${vy}`;
  }
  const [pointerX, pointerY] = point(valueDeg, r * 0.55);
  return { trackPath, valuePath, pointerX, pointerY };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
