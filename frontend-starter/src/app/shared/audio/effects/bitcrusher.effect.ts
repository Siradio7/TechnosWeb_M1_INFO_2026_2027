import { signal } from '@angular/core';
import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';
import { BITCRUSHER_PROCESSOR_NAME, bitcrusherUnavailable, ensureBitcrusherModule } from './worklet-loader';

/** Paramètres du bitcrusher. */
export const BITCRUSHER_PARAMS: readonly EffectParamDef[] = [
  { key: 'bits', label: 'Résolution', min: 1, max: 16, step: 1, unit: 'bits', defaultValue: 8 },
  { key: 'downsample', label: 'Sous-échantillonnage', min: 1, max: 32, step: 1, unit: '×', defaultValue: 4 },
];

/** Mix par défaut du bitcrusher. */
export const BITCRUSHER_DEFAULT_MIX = 1;

/**
 * Bitcrusher : réduction de résolution et de fréquence d'échantillonnage dans un AudioWorklet.
 * En attendant le module (ou s'il est indisponible), un gain neutre laisse passer le son.
 */
export class BitcrusherEffect extends MixableEffect {
  readonly name = 'Bitcrusher';
  /** Vrai une fois le nœud AudioWorklet en place. */
  readonly ready = signal(false);
  /** Vrai si le module n'a pas pu être chargé. */
  readonly unavailable = signal(false);

  private readonly bypassNode: GainNode;
  private worklet: AudioWorkletNode | null = null;
  private disposed = false;

  constructor(ctx: BaseAudioContext, params?: Readonly<Record<string, number>>) {
    super('bitcrusher', BITCRUSHER_PARAMS, ctx, BITCRUSHER_DEFAULT_MIX);
    if (params) {
      for (const def of BITCRUSHER_PARAMS) {
        if (params[def.key] !== undefined) {
          this.setParam(def.key, params[def.key]);
        }
      }
    }
    this.bypassNode = ctx.createGain();
    this.nodes.push(this.bypassNode);
    this.connectProcessing(this.bypassNode, this.bypassNode);
    void ensureBitcrusherModule(ctx).then((ok) => this.onModule(ok));
  }

  /** Crée le nœud AudioWorklet (méthode isolée pour pouvoir l'espionner en test). */
  protected createWorkletNode(ctx: BaseAudioContext): AudioWorkletNode {
    return new AudioWorkletNode(ctx, BITCRUSHER_PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
  }

  protected applyParam(key: string, value: number): void {
    this.worklet?.parameters.get(key)?.setValueAtTime(value, this.ctx.currentTime);
  }

  override dispose(): void {
    this.disposed = true;
    // Sans ce message, process() renverrait true pour toujours et le processeur ne serait jamais libéré.
    (this.worklet as Partial<AudioWorkletNode> | null)?.port?.postMessage('stop');
    super.dispose();
  }

  private onModule(ok: boolean): void {
    if (this.disposed) {
      return;
    }
    if (!ok) {
      this.unavailable.set(true);
      return;
    }
    try {
      const node = this.createWorkletNode(this.ctx);
      this.worklet = node;
      this.nodes.push(node);
      for (const def of BITCRUSHER_PARAMS) {
        this.applyParam(def.key, this.params[def.key]);
      }
      // Remplace le passage direct par le nœud de traitement.
      this.bypassNode.disconnect();
      this.bypassNode.connect(node);
      this.connectToWet(node);
      this.ready.set(true);
    } catch (err) {
      console.warn('Bitcrusher : création du nœud AudioWorklet impossible.', err);
      this.unavailable.set(true);
      bitcrusherUnavailable.set(true);
    }
  }

}
