/** Définition d'un paramètre réglable d'un effet du pédalier. */
export interface EffectParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  defaultValue: number;
}

/** Borne une valeur dans [min, max] ; une valeur non finie (NaN) donne la valeur par défaut. */
export function clampParam(def: EffectParamDef, value: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return def.defaultValue;
  }
  return Math.min(def.max, Math.max(def.min, value));
}
