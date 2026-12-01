import { signal } from '@angular/core';
import { buildBitcrusherWorkletSource } from './bitcrusher-dsp';

/** Nom du processeur AudioWorklet du bitcrusher. */
export const BITCRUSHER_PROCESSOR_NAME = 'sillon-bitcrusher';

/** Vrai si le module du bitcrusher n'a pas pu être chargé (affiché dans l'interface). */
export const bitcrusherUnavailable = signal(false);

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();

/**
 * Charge le module du bitcrusher une seule fois par contexte, via une URL de Blob.
 * Résout `false` (sans lever) si AudioWorklet est absent ou si le chargement échoue.
 */
export function ensureBitcrusherModule(ctx: BaseAudioContext): Promise<boolean> {
  const existing = loaded.get(ctx);
  if (existing) {
    return existing;
  }
  const promise = load(ctx).then((ok) => {
    // Reflète le dernier contexte chargé : un échec passé ne marque pas le bitcrusher indisponible pour toujours.
    bitcrusherUnavailable.set(!ok);
    return ok;
  });
  loaded.set(ctx, promise);
  return promise;
}

async function load(ctx: BaseAudioContext): Promise<boolean> {
  const worklet = (ctx as { audioWorklet?: AudioWorklet }).audioWorklet;
  if (!worklet || typeof worklet.addModule !== 'function' || typeof URL.createObjectURL !== 'function') {
    console.warn('Bitcrusher : AudioWorklet indisponible, le son passe sans effet.');
    return false;
  }
  let url: string | undefined;
  try {
    url = URL.createObjectURL(new Blob([buildBitcrusherWorkletSource()], { type: 'text/javascript' }));
    await worklet.addModule(url);
    return true;
  } catch (err) {
    console.warn('Bitcrusher : échec du chargement du module AudioWorklet.', err);
    return false;
  } finally {
    if (url) {
      URL.revokeObjectURL(url);
    }
  }
}
