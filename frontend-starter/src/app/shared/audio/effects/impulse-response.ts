/** Options de génération d'une réponse impulsionnelle synthétique. */
export interface ImpulseResponseOptions {
  /** Durée de la queue de réverbération (s). */
  duration: number;
  /** Exposant de décroissance de l'enveloppe. */
  decay: number;
  /** Silence initial avant la queue (s). */
  preDelay: number;
  /** Fréquence d'échantillonnage (Hz). */
  sampleRate: number;
  /** Nombre de canaux (défaut 2). */
  channels?: number;
}

/** Borne une valeur ; NaN ou non numérique → valeur par défaut. */
function bound(v: number, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || Number.isNaN(v)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, v));
}

/**
 * Génère les échantillons d'une réponse impulsionnelle : silence pendant preDelay,
 * puis bruit blanc modulé par l'enveloppe (1 − t/duration)^decay. Un tableau par canal.
 */
export function generateImpulseSamples(opts: ImpulseResponseOptions, rng: () => number = Math.random): Float32Array[] {
  const duration = bound(opts.duration, 0.1, 10, 2);
  const decay = bound(opts.decay, 0.5, 12, 3);
  const preDelay = bound(opts.preDelay, 0, 0.5, 0.02);
  const sampleRate = opts.sampleRate > 0 ? opts.sampleRate : 44100;
  const requested = opts.channels ?? 2;
  const channels = Number.isFinite(requested) ? Math.max(1, Math.floor(requested)) : 2;
  const length = Math.max(1, Math.round((preDelay + duration) * sampleRate));
  const preSamples = Math.round(preDelay * sampleRate);
  const result: Float32Array[] = [];
  for (let c = 0; c < channels; c++) {
    result.push(new Float32Array(length));
  }
  for (let i = preSamples; i < length; i++) {
    const t = (i - preSamples) / sampleRate;
    const env = Math.pow(Math.max(0, 1 - t / duration), decay);
    for (let c = 0; c < channels; c++) {
      result[c][i] = (rng() * 2 - 1) * env;
    }
  }
  return result;
}

/** Crée un AudioBuffer de réponse impulsionnelle au taux d'échantillonnage du contexte. */
export function createImpulseResponse(
  ctx: BaseAudioContext,
  opts: Omit<ImpulseResponseOptions, 'sampleRate'>,
  rng?: () => number,
): AudioBuffer {
  const samples = generateImpulseSamples({ ...opts, sampleRate: ctx.sampleRate }, rng);
  const buffer = ctx.createBuffer(samples.length, samples[0].length, ctx.sampleRate);
  samples.forEach((data, c) => buffer.getChannelData(c).set(data));
  return buffer;
}
