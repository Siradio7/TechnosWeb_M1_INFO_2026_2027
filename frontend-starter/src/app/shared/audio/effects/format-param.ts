import { EffectParamDef } from './effect-param';

/** Signe moins typographique (U+2212). */
const MINUS = '−';

/** Nombre de décimales cohérent avec un pas donné. */
function decimalsFor(step: number): number {
  return step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step) - 1e-9));
}

/** Nombre formaté avec le vrai signe moins. */
function num(value: number, decimals: number): string {
  const text = Math.abs(value).toFixed(decimals);
  return value < 0 && Number(text) !== 0 ? `${MINUS}${text}` : text;
}

/**
 * Formate la valeur d'un paramètre d'effet avec son unité :
 * dB, Hz/kHz, s/ms, ratio « 4.0:1 », pourcentage pour les grandeurs sans unité dans [0, 1] ou [−1, 1].
 */
export function formatParam(def: EffectParamDef, value: number): string {
  const v = Number.isFinite(value) ? value : def.defaultValue;
  switch (def.unit) {
    case 'dB':
    {
      // Le signe suit la valeur affichée (arrondie) : pas de « +0 dB ».
      const text = num(v, decimalsFor(def.step));
      return `${v > 0 && Number(text) !== 0 ? "+" : ""}${text} dB`;
    }
    case 'Hz':
      return v >= 1000 ? `${num(v / 1000, 1)} kHz` : `${num(v, decimalsFor(def.step))} Hz`;
    case 's':
      return v < 1 ? `${num(v * 1000, decimalsFor(def.step * 1000))} ms` : `${num(v, 2)} s`;
    case '×':
      return `×${num(v, decimalsFor(def.step))}`;
    case ':1':
      return `${num(v, 1)}:1`;
    case '':
      if (def.min >= 0 && def.max <= 1) return `${Math.round(v * 100)} %`;
      if (def.min >= -1 && def.max <= 1) return `${num(Math.round(v * 100), 0)} %`;
      return num(v, decimalsFor(def.step));
    default:
      return `${num(v, decimalsFor(def.step))} ${def.unit}`;
  }
}
