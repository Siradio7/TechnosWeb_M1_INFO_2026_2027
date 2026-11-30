import { EffectParamDef } from './effect-param';
import { Lfo } from './lfo';
import { MixableEffect } from './mixable-effect';

/** Paramètres du phaser. */
export const PHASER_PARAMS: readonly EffectParamDef[] = [
  { key: 'rate', label: 'Vitesse', min: 0.05, max: 5, step: 0.05, unit: 'Hz', defaultValue: 0.5 },
  { key: 'depth', label: 'Profondeur', min: 0, max: 1500, step: 10, unit: 'Hz', defaultValue: 800 },
  { key: 'frequency', label: 'Fréquence', min: 200, max: 2000, step: 10, unit: 'Hz', defaultValue: 1000 },
  { key: 'feedback', label: 'Réinjection', min: 0, max: 0.8, step: 0.01, unit: '', defaultValue: 0.3 },
];

/** Mix par défaut du phaser. */
export const PHASER_DEFAULT_MIX = 0.5;

/** Nombre d'étages passe-tout. */
const STAGES = 6;

/**
 * Phaser : 6 filtres passe-tout en série dont la fréquence est modulée par un même LFO,
 * avec rétroaction dernier filtre → gain → DelayNode (requis pour le cycle) → premier filtre.
 */
export class PhaserEffect extends MixableEffect {
  readonly name = 'Phaser';
  private readonly filters: BiquadFilterNode[] = [];
  private readonly feedbackGain: GainNode;
  private readonly feedbackDelay: DelayNode;
  private readonly lfo: Lfo;

  constructor(ctx: BaseAudioContext) {
    super('phaser', PHASER_PARAMS, ctx, PHASER_DEFAULT_MIX);
    this.lfo = new Lfo(ctx, this.params['rate'], 0);
    for (let i = 0; i < STAGES; i++) {
      const f = ctx.createBiquadFilter();
      f.type = 'allpass';
      f.Q.value = 0.7;
      this.lfo.connect(f.frequency);
      if (i > 0) {
        this.filters[i - 1].connect(f);
      }
      this.filters.push(f);
    }
    const first = this.filters[0];
    const last = this.filters[STAGES - 1];
    this.feedbackGain = ctx.createGain();
    this.feedbackDelay = ctx.createDelay(0.01);
    this.feedbackDelay.delayTime.value = 0.0001;
    last.connect(this.feedbackGain);
    this.feedbackGain.connect(this.feedbackDelay);
    this.feedbackDelay.connect(first);
    this.nodes.push(...this.filters, this.feedbackGain, this.feedbackDelay);
    this.connectProcessing(first, last);
    for (const def of PHASER_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'rate':
        this.lfo.setRate(value);
        break;
      case 'frequency':
        for (const f of this.filters) {
          f.frequency.value = value;
        }
        this.updateDepth();
        break;
      case 'depth':
        this.updateDepth();
        break;
      case 'feedback':
        this.feedbackGain.gain.value = Math.min(0.8, value);
        break;
    }
  }

  /** Profondeur effective bornée pour que la fréquence reste positive. */
  private updateDepth(): void {
    this.lfo.setDepth(Math.max(0, Math.min(this.params['depth'], this.params['frequency'] - 50)));
  }

  override dispose(): void {
    this.lfo.dispose();
    super.dispose();
  }
}
