import { AudioEffect } from './effect';
import { clampDb, EQ_BANDS, EQ_PEAKING_Q } from './equalizer-bands';

/** Égaliseur 10 bandes : input → 10 BiquadFilterNode en série → output. */
export class EqualizerEffect implements AudioEffect {
  readonly id = 'equalizer';
  readonly name = 'Égaliseur';
  readonly input: GainNode;
  readonly output: GainNode;

  private readonly filters: BiquadFilterNode[];
  private readonly _gains: number[] = EQ_BANDS.map(() => 0);
  private _bypassed = false;

  constructor(ctx: BaseAudioContext) {
    this.input = ctx.createGain();
    this.output = ctx.createGain();
    this.filters = EQ_BANDS.map((band) => {
      const filter = ctx.createBiquadFilter();
      filter.type = band.type;
      filter.frequency.value = band.frequency;
      if (band.type === 'peaking') {
        filter.Q.value = EQ_PEAKING_Q;
      }
      filter.gain.value = 0;
      return filter;
    });
    let current: AudioNode = this.input;
    for (const filter of this.filters) {
      current.connect(filter);
      current = filter;
    }
    current.connect(this.output);
  }

  /** Règle le gain (dB) d'une bande ; un index hors limites est ignoré. */
  setGain(index: number, db: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= this.filters.length) {
      return;
    }
    const value = clampDb(db);
    this._gains[index] = value;
    if (!this._bypassed) {
      this.filters[index].gain.value = value;
    }
  }

  /** Copie des gains mémorisés. */
  get gains(): readonly number[] {
    return [...this._gains];
  }

  /** Applique les 10 premières valeurs fournies. */
  setGains(gains: readonly number[]): void {
    gains.slice(0, this.filters.length).forEach((db, i) => this.setGain(i, db));
  }

  get bypassed(): boolean {
    return this._bypassed;
  }

  /** En bypass, les filtres sont mis à plat ; les gains mémorisés sont réappliqués à la sortie du bypass. */
  setBypassed(b: boolean): void {
    this._bypassed = b;
    this.filters.forEach((filter, i) => {
      filter.gain.value = b ? 0 : this._gains[i];
    });
  }

  dispose(): void {
    this.input.disconnect();
    for (const filter of this.filters) {
      filter.disconnect();
    }
    this.output.disconnect();
  }
}
