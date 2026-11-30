import { Injectable, OnDestroy, signal } from '@angular/core';
import { AudioEffect } from './effects/effect';

/** État du moteur audio ('idle' tant que le contexte n'existe pas). */
export type AudioEngineState = 'idle' | 'running' | 'suspended' | 'closed';

/**
 * Moteur audio basé sur la Web Audio API native.
 *
 * Graphe : deckA/deckB → sources → gains de deck → inputBus → [effets] → masterGain → analyser → destination.
 * L'AudioContext n'est créé qu'à la première interaction (politique d'autoplay) via {@link ensureStarted}.
 */
@Injectable({ providedIn: 'root' })
export class AudioEngineService implements OnDestroy {
  private _decks: [HTMLAudioElement, HTMLAudioElement];

  private ctx: AudioContext | null = null;
  private deckGains: [GainNode, GainNode] | null = null;
  private _inputBus: GainNode | null = null;
  private _masterGain: GainNode | null = null;
  private _analyser: AnalyserNode | null = null;

  private readonly _state = signal<AudioEngineState>('idle');
  /** État courant du contexte audio. */
  readonly state = this._state.asReadonly();

  private readonly _volume = signal(0.8);
  /** Volume maître dans [0, 1]. */
  readonly volume = this._volume.asReadonly();

  private readonly _generation = signal(0);
  /** Incrémenté à chaque création d'un AudioContext : permet de réagir à un nouveau contexte même si `state` ne change pas. */
  readonly generation = this._generation.asReadonly();

  private readonly _effects = signal<readonly AudioEffect[]>([]);
  /** Chaîne d'effets courante, dans l'ordre du signal. */
  readonly effects = this._effects.asReadonly();

  constructor() {
    this._decks = [this.createDeck(), this.createDeck()];
  }

  /** Les deux lecteurs (platines A et B). */
  get decks(): readonly [HTMLAudioElement, HTMLAudioElement] {
    return this._decks;
  }

  get context(): AudioContext | null {
    return this.ctx;
  }

  get analyser(): AnalyserNode | null {
    return this._analyser;
  }

  get inputBus(): GainNode | null {
    return this._inputBus;
  }

  get masterGain(): GainNode | null {
    return this._masterGain;
  }

  /** Gain de la platine demandée (null tant que non démarré). */
  deckGain(index: 0 | 1): GainNode | null {
    return this.deckGains ? this.deckGains[index] : null;
  }

  /** Crée le contexte et le graphe au premier appel, puis reprend le contexte si nécessaire. */
  async ensureStarted(): Promise<void> {
    if (!this.ctx) {
      this.build();
    }
    const ctx = this.ctx!;
    if (ctx.state !== 'running') {
      await ctx.resume();
    }
    this.syncState();
  }

  /** Construit le contexte et le graphe ; en cas d'échec, le contexte créé est refermé. */
  private build(): void {
    const ctx = new AudioContext();
    try {
      const sourceA = ctx.createMediaElementSource(this._decks[0]);
      const sourceB = ctx.createMediaElementSource(this._decks[1]);
      const gainA = ctx.createGain();
      const gainB = ctx.createGain();
      gainA.gain.value = 1;
      gainB.gain.value = 0;
      const inputBus = ctx.createGain();
      const masterGain = ctx.createGain();
      masterGain.gain.value = this._volume();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;

      sourceA.connect(gainA);
      sourceB.connect(gainB);
      gainA.connect(inputBus);
      gainB.connect(inputBus);
      masterGain.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.deckGains = [gainA, gainB];
      this._inputBus = inputBus;
      this._masterGain = masterGain;
      this._analyser = analyser;
      this.wire([], this._effects());
      this._generation.update((g) => g + 1);
      console.debug('[AudioEngine] contexte créé');
    } catch (error) {
      this.ctx = null;
      this.deckGains = null;
      this._inputBus = null;
      this._masterGain = null;
      this._analyser = null;
      void ctx.close();
      throw error;
    }
  }

  /** Règle le volume maître, borné dans [0, 1] (NaN → 0). */
  setVolume(v: number): void {
    const clamped = Number.isNaN(v) ? 0 : Math.min(1, Math.max(0, v));
    this._volume.set(clamped);
    if (this._masterGain) {
      this._masterGain.gain.value = clamped;
    }
  }

  /** Remplace la chaîne d'effets et recâble le graphe si le contexte existe (ne dispose pas les effets). */
  setEffects(effects: AudioEffect[]): void {
    const previous = this._effects();
    // Un même effet présent deux fois créerait une boucle output → input : on ne garde que la première occurrence.
    const next = [...new Set(effects)];
    this._effects.set(next);
    if (this.ctx) {
      this.wire(previous, next);
    }
  }

  /** Met le contexte en pause. */
  async suspend(): Promise<void> {
    if (this.ctx && this.ctx.state === 'running') {
      await this.ctx.suspend();
    }
    this.syncState();
  }

  /** Ferme le contexte et libère le graphe ; de nouveaux éléments audio sont créés pour un redémarrage ultérieur. */
  async close(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) {
      return;
    }
    for (const deck of this._decks) {
      deck.pause();
    }
    this.ctx = null;
    this.deckGains = null;
    this._inputBus = null;
    this._masterGain = null;
    this._analyser = null;
    // Les effets appartiennent au contexte fermé et ne peuvent pas être reliés à un nouveau contexte.
    this._effects.set([]);
    // Un élément ne peut être lié qu'à une seule MediaElementAudioSourceNode : on en recrée.
    this._decks = [this.createDeck(), this.createDeck()];
    if (ctx.state !== 'closed') {
      await ctx.close();
    }
    // Si ensureStarted() a recréé un contexte pendant la fermeture, on ne masque pas son état.
    if (!this.ctx) {
      this._state.set('closed');
    }
    console.debug('[AudioEngine] contexte fermé');
  }

  ngOnDestroy(): void {
    void this.close();
  }

  private createDeck(): HTMLAudioElement {
    const el = new Audio();
    el.preload = 'auto';
    return el;
  }

  /** Câble inputBus → effets → masterGain après avoir déconnecté l'ancienne chaîne. */
  private wire(previous: readonly AudioEffect[], next: readonly AudioEffect[]): void {
    const inputBus = this._inputBus;
    const masterGain = this._masterGain;
    if (!inputBus || !masterGain) {
      return;
    }
    inputBus.disconnect();
    for (const effect of previous) {
      effect.output.disconnect();
    }
    let current: AudioNode = inputBus;
    for (const effect of next) {
      current.connect(effect.input);
      current = effect.output;
    }
    current.connect(masterGain);
  }

  /** Recopie l'état du contexte ; sans contexte, l'état courant ('idle' ou 'closed') est conservé. */
  private syncState(): void {
    const s = this.ctx?.state;
    if (s === 'running' || s === 'suspended' || s === 'closed') {
      this._state.set(s);
    }
  }
}
