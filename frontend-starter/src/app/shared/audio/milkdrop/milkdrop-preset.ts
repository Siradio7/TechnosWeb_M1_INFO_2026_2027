/** Paramètres d'un preset de visualisation psychédélique. */
export interface MilkdropPreset {
  name: string;
  label: string;
  /** Persistance de l'image (< 1). */
  decay: number;
  zoom: number;
  rotation: number;
  warpAmount: number;
  warpSpeed: number;
  hueSpeed: number;
  saturation: number;
  /** 0 ligne horizontale, 1 cercle, 2 spirale. */
  waveMode: 0 | 1 | 2;
  waveScale: number;
  /** 0 = désactivé, sinon 3–12. */
  kaleidoSegments: number;
  bassZoom: number;
  beatFlash: number;
}

type NumericKey = Exclude<keyof MilkdropPreset, 'name' | 'label' | 'waveMode'>;

/** Bornes min/max de chaque champ numérique. */
export const PRESET_BOUNDS: Readonly<Record<NumericKey, readonly [number, number]>> = {
  decay: [0.8, 0.995],
  zoom: [0.9, 1.1],
  rotation: [-0.05, 0.05],
  warpAmount: [0, 0.05],
  warpSpeed: [0, 3],
  hueSpeed: [0, 0.5],
  saturation: [0, 1.5],
  waveScale: [0.1, 2],
  kaleidoSegments: [0, 12],
  bassZoom: [0, 0.1],
  beatFlash: [0, 0.25],
};

const KEYS = Object.keys(PRESET_BOUNDS) as NumericKey[];
const clamp = (v: number, [lo, hi]: readonly [number, number]): number =>
  Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo;

/** Borne chaque champ ; kaleidoSegments vaut 0 ou un entier 3–12. */
export function clampPreset(p: MilkdropPreset): MilkdropPreset {
  const out: MilkdropPreset = { ...p };
  for (const k of KEYS) out[k] = clamp(p[k], PRESET_BOUNDS[k]);
  const seg = Math.round(out.kaleidoSegments);
  out.kaleidoSegments = seg < 3 ? 0 : seg;
  out.waveMode = p.waveMode === 1 || p.waveMode === 2 ? p.waveMode : 0;
  return out;
}

/** Interpolation linéaire entre deux presets (champs discrets basculés à t ≥ 0.5). */
export function lerpPreset(a: MilkdropPreset, b: MilkdropPreset, t: number): MilkdropPreset {
  const u = Number.isFinite(t) ? Math.min(1, Math.max(0, t)) : 0;
  const late = u >= 0.5;
  const out: MilkdropPreset = { ...(late ? b : a) };
  for (const k of KEYS) {
    if (k !== 'kaleidoSegments') out[k] = a[k] + (b[k] - a[k]) * u;
  }
  return out;
}
