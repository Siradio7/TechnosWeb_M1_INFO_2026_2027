import { clampParam, EffectParamDef } from './effect-param';
import { RackEffect, RackEffectKind } from './rack-effect';

let counter = 0;

/** Génère un identifiant unique d'instance. */
function makeId(kind: RackEffectKind): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${kind}-${crypto.randomUUID()}`;
  }
  counter += 1;
  return `${kind}-${counter}`;
}

/** Borne le mix dans [0, 1] (NaN → 1). */
function clampMix(mix: number): number {
  if (typeof mix !== 'number' || Number.isNaN(mix)) {
    return 1;
  }
  return Math.min(1, Math.max(0, mix));
}

/**
 * Base des effets du pédalier : gère le mélange dry/wet à puissance constante et le bypass.
 * Graphe : input → dryGain → output et input → [traitement] → wetGain → output.
 */
export abstract class MixableEffect implements RackEffect {
  readonly id: string;
  abstract readonly name: string;
  readonly input: GainNode;
  readonly output: GainNode;

  /** Tous les nœuds créés, déconnectés par dispose(). */
  protected readonly nodes: AudioNode[] = [];
  protected readonly params: Record<string, number> = {};

  private readonly dryGain: GainNode;
  private readonly wetGain: GainNode;
  private _mix: number;
  private _bypassed = false;

  protected constructor(
    readonly kind: RackEffectKind,
    readonly paramDefs: readonly EffectParamDef[],
    protected readonly ctx: BaseAudioContext,
    defaultMix: number,
  ) {
    this.id = makeId(kind);
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.nodes.push(this.input, this.output, this.dryGain, this.wetGain);
    this.input.connect(this.dryGain);
    this.dryGain.connect(this.output);
    this.wetGain.connect(this.output);
    for (const def of paramDefs) {
      this.params[def.key] = def.defaultValue;
    }
    this._mix = clampMix(defaultMix);
    this.applyMix();
  }

  /** Raccorde la chaîne de traitement fournie par la sous-classe entre input et wetGain. */
  protected connectProcessing(processIn: AudioNode, processOut: AudioNode): void {
    this.input.connect(processIn);
    processOut.connect(this.wetGain);
  }

  /** Raccorde un nœud à l'entrée du chemin humide (insertion différée d'un traitement). */
  protected connectToWet(node: AudioNode): void {
    node.connect(this.wetGain);
  }

  /** Applique une valeur (déjà bornée) aux nœuds audio. */
  protected abstract applyParam(key: string, value: number): void;

  setParam(key: string, value: number): void {
    const def = this.paramDefs.find((d) => d.key === key);
    if (!def) {
      return;
    }
    const v = clampParam(def, value);
    // Valeur inchangée : rien à faire (évite par exemple de régénérer une réponse impulsionnelle).
    if (this.params[key] === v) {
      return;
    }
    this.params[key] = v;
    this.applyParam(key, v);
  }

  getParam(key: string): number {
    return Object.hasOwn(this.params, key) ? this.params[key] : NaN;
  }

  get mix(): number {
    return this._mix;
  }

  setMix(mix: number): void {
    this._mix = clampMix(mix);
    this.applyMix();
  }

  get bypassed(): boolean {
    return this._bypassed;
  }

  setBypassed(b: boolean): void {
    this._bypassed = b;
    this.applyMix();
  }

  dispose(): void {
    for (const node of this.nodes) {
      node.disconnect();
    }
  }

  private applyMix(): void {
    if (this._bypassed) {
      this.dryGain.gain.value = 1;
      this.wetGain.gain.value = 0;
      return;
    }
    this.dryGain.gain.value = Math.cos((this._mix * Math.PI) / 2);
    this.wetGain.gain.value = Math.sin((this._mix * Math.PI) / 2);
  }
}
