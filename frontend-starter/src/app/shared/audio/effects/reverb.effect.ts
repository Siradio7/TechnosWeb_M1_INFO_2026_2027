import { EffectParamDef, clampParam } from './effect-param';
import { createImpulseResponse } from './impulse-response';
import { MixableEffect } from './mixable-effect';

/** Paramètres de la réverbération. */
export const REVERB_PARAMS: readonly EffectParamDef[] = [
  { key: 'duration', label: 'Durée', min: 0.2, max: 8, step: 0.1, unit: 's', defaultValue: 2 },
  { key: 'decay', label: 'Décroissance', min: 1, max: 10, step: 0.1, unit: '', defaultValue: 3 },
  { key: 'preDelay', label: 'Pré-délai', min: 0, max: 0.2, step: 0.005, unit: 's', defaultValue: 0.02 },
  { key: 'tone', label: 'Tonalité', min: 1000, max: 16000, step: 100, unit: 'Hz', defaultValue: 8000 },
];

/** Mix par défaut de la réverbération. */
export const REVERB_DEFAULT_MIX = 0.3;

/** Délai (ms) avant régénération de la réponse impulsionnelle après un réglage. */
const REGEN_DELAY_MS = 150;

/** Réverbération par convolution : ConvolverNode (IR synthétique) → passe-bas de tonalité. */
export class ReverbEffect extends MixableEffect {
  readonly name = 'Réverbération';
  private readonly convolver: ConvolverNode;
  private readonly toneFilter: BiquadFilterNode;
  private regenTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * @param initial valeurs initiales des paramètres : la réponse impulsionnelle est générée
   * une seule fois, directement avec ces valeurs, au lieu des valeurs par défaut.
   */
  constructor(ctx: BaseAudioContext, initial: Readonly<Record<string, number>> = {}) {
    super('reverb', REVERB_PARAMS, ctx, REVERB_DEFAULT_MIX);
    for (const def of REVERB_PARAMS) {
      if (Object.hasOwn(initial, def.key)) {
        this.params[def.key] = clampParam(def, initial[def.key]);
      }
    }
    this.convolver = ctx.createConvolver();
    this.convolver.normalize = true;
    this.toneFilter = ctx.createBiquadFilter();
    this.toneFilter.type = 'lowpass';
    this.nodes.push(this.convolver, this.toneFilter);
    this.convolver.connect(this.toneFilter);
    this.connectProcessing(this.convolver, this.toneFilter);
    this.toneFilter.frequency.value = this.params['tone'];
    this.regenerateNow();
  }

  /** Annule la régénération différée et recalcule immédiatement la réponse impulsionnelle. */
  regenerateNow(): void {
    this.cancelTimer();
    this.convolver.buffer = createImpulseResponse(this.ctx, {
      duration: this.params['duration'],
      decay: this.params['decay'],
      preDelay: this.params['preDelay'],
    });
  }

  override dispose(): void {
    this.cancelTimer();
    super.dispose();
  }

  protected applyParam(key: string, value: number): void {
    if (key === 'tone') {
      this.toneFilter.frequency.value = value;
      return;
    }
    if (key === 'duration' || key === 'decay' || key === 'preDelay') {
      this.cancelTimer();
      this.regenTimer = setTimeout(() => {
        this.regenTimer = null;
        // Contexte fermé entre-temps : la réponse ne servirait plus à rien.
        if ((this.ctx as Partial<AudioContext>).state === 'closed') return;
        this.regenerateNow();
      }, REGEN_DELAY_MS);
    }
  }

  private cancelTimer(): void {
    if (this.regenTimer !== null) {
      clearTimeout(this.regenTimer);
      this.regenTimer = null;
    }
  }
}
