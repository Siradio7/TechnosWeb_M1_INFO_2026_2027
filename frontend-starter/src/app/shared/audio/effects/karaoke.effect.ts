import { EffectParamDef } from './effect-param';
import { MixableEffect } from './mixable-effect';

/** Paramètres du suppresseur de voix. */
export const KARAOKE_PARAMS: readonly EffectParamDef[] = [
  { key: 'bassCutoff', label: 'Coupure des basses', min: 60, max: 400, step: 10, unit: 'Hz', defaultValue: 150 },
  { key: 'bassLevel', label: 'Niveau des basses', min: 0, max: 1, step: 0.05, unit: '', defaultValue: 1 },
  { key: 'strength', label: 'Intensité', min: 0, max: 1, step: 0.05, unit: '', defaultValue: 1 },
];

/** Mix par défaut du karaoké. */
export const KARAOKE_DEFAULT_MIX = 1;

/**
 * Karaoké : retire le contenu centré du mixage stéréo (« side » = G − D, envoyé sur les deux canaux),
 * en réinjectant les basses du signal d'origine (somme G+D filtrée en passe-bas).
 */
export class KaraokeEffect extends MixableEffect {
  readonly name = 'Karaoké';
  private readonly side: GainNode;
  private readonly bassFilter: BiquadFilterNode;
  private readonly bassGain: GainNode;
  private readonly passLeft: GainNode;
  private readonly passRight: GainNode;

  constructor(ctx: BaseAudioContext) {
    super('karaoke', KARAOKE_PARAMS, ctx, KARAOKE_DEFAULT_MIX);
    const splitter = ctx.createChannelSplitter(2);
    try {
      splitter.channelCount = 2;
      splitter.channelCountMode = 'explicit';
    } catch {
      // Certains navigateurs figent ces valeurs sur le séparateur : sans conséquence.
    }
    const left = ctx.createGain();
    const right = ctx.createGain();
    right.gain.value = -1;
    this.side = ctx.createGain();
    const bassSum = ctx.createGain();
    bassSum.gain.value = 0.5;
    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowpass';
    this.bassGain = ctx.createGain();
    const merger = ctx.createChannelMerger(2);
    // Passage du signal d'origine (gain 1 − intensité) : intensité 0 = morceau intact, 1 = voix retirée.
    this.passLeft = ctx.createGain();
    this.passRight = ctx.createGain();
    this.nodes.push(splitter, left, right, this.side, bassSum, this.bassFilter, this.bassGain, merger, this.passLeft, this.passRight);

    splitter.connect(left, 0);
    splitter.connect(right, 1);
    left.connect(this.side);
    right.connect(this.side);
    this.side.connect(merger, 0, 0);
    this.side.connect(merger, 0, 1);

    splitter.connect(bassSum, 0);
    splitter.connect(bassSum, 1);
    bassSum.connect(this.bassFilter);
    this.bassFilter.connect(this.bassGain);
    this.bassGain.connect(merger, 0, 0);
    this.bassGain.connect(merger, 0, 1);

    splitter.connect(this.passLeft, 0);
    splitter.connect(this.passRight, 1);
    this.passLeft.connect(merger, 0, 0);
    this.passRight.connect(merger, 0, 1);

    this.connectProcessing(splitter, merger);
    for (const def of KARAOKE_PARAMS) {
      this.applyParam(def.key, this.params[def.key]);
    }
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'bassCutoff':
        this.bassFilter.frequency.value = value;
        break;
      case 'bassLevel':
      case 'strength': {
        // Intensité s : (1 − s) × morceau d'origine + s × (side + basses). Les basses réinjectées
        // suivent l'intensité pour ne pas être doublées quand le morceau d'origine repasse.
        const s = this.params['strength'];
        this.side.gain.value = s;
        this.passLeft.gain.value = 1 - s;
        this.passRight.gain.value = 1 - s;
        this.bassGain.gain.value = this.params['bassLevel'] * s;
        break;
      }
    }
  }
}
