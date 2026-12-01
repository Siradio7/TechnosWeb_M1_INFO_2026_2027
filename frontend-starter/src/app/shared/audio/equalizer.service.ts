import { effect, inject, Injectable, OnDestroy, signal, untracked } from '@angular/core';
import { AudioEngineService } from './audio-engine.service';
import { EqualizerEffect } from './effects/equalizer.effect';
import { clampDb, EQ_BANDS, EQ_PRESETS, EqPresetName } from './effects/equalizer-bands';

const STORAGE_KEY = 'gpc_equalizer';

interface StoredEqualizer {
  gains: number[];
  preset: EqPresetName | 'custom';
  enabled: boolean;
}

/** État de l'égaliseur (gains, preset, activation), persisté et raccordé au moteur audio. */
@Injectable({ providedIn: 'root' })
export class EqualizerService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);

  private readonly _gains = signal<readonly number[]>(EQ_BANDS.map(() => 0));
  /** Gains courants (dB), un par bande. */
  readonly gains = this._gains.asReadonly();

  private readonly _preset = signal<EqPresetName | 'custom'>('flat');
  /** Preset courant, ou 'custom' après un réglage manuel. */
  readonly preset = this._preset.asReadonly();

  private readonly _enabled = signal(true);
  /** Égaliseur actif (sinon bypass). */
  readonly enabled = this._enabled.asReadonly();

  private readonly _effect = signal<EqualizerEffect | null>(null);
  /** Instance courante de l'égaliseur (null tant qu'aucun contexte audio n'existe). */
  readonly effect = this._effect.asReadonly();

  private eq: EqualizerEffect | null = null;
  private eqContext: BaseAudioContext | null = null;

  constructor() {
    this.load();
    // L'égaliseur est (re)créé pour chaque contexte ; c'est le pédalier (EffectsRackService) qui assemble la chaîne, égaliseur en tête.
    effect(() => {
      const state = this.engine.state();
      // `context` n'est pas un signal : `generation` signale un nouveau contexte même si l'état reste 'running'.
      this.engine.generation();
      const ctx = this.engine.context;
      if (state !== 'running' || !ctx || ctx === this.eqContext) {
        return;
      }
      untracked(() => {
        const eq = new EqualizerEffect(ctx);
        eq.setGains(this._gains());
        eq.setBypassed(!this._enabled());
        this.eq?.dispose();
        this.eq = eq;
        this.eqContext = ctx;
        this._effect.set(eq);
      });
    });
  }

  /** Règle une bande ; le preset passe à 'custom'. */
  setGain(index: number, db: number): void {
    if (!Number.isInteger(index) || index < 0 || index >= EQ_BANDS.length) {
      return;
    }
    const next = [...this._gains()];
    next[index] = clampDb(db);
    this._gains.set(next);
    this._preset.set('custom');
    this.eq?.setGain(index, next[index]);
    this.save();
  }

  /** Applique un preset. */
  applyPreset(name: EqPresetName): void {
    const gains = [...EQ_PRESETS[name].gains];
    this._gains.set(gains);
    this._preset.set(name);
    this.eq?.setGains(gains);
    this.save();
  }

  /** Remplace tous les gains (bornés) ; preset correspondant s'ils égalent exactement un preset, sinon 'custom'. */
  setGains(gains: readonly number[]): void {
    if (gains.length !== EQ_BANDS.length) {
      return;
    }
    const next = gains.map((g) => clampDb(g));
    const match = (Object.keys(EQ_PRESETS) as EqPresetName[]).find((name) =>
      EQ_PRESETS[name].gains.every((g, i) => g === next[i]),
    );
    this._gains.set(next);
    this._preset.set(match ?? 'custom');
    this.eq?.setGains(next);
    this.save();
  }

  /** Remet toutes les bandes à 0 dB. */
  reset(): void {
    this.applyPreset('flat');
  }

  /** Active ou met en bypass l'égaliseur. */
  setEnabled(b: boolean): void {
    this._enabled.set(b);
    this.eq?.setBypassed(!b);
    this.save();
  }

  ngOnDestroy(): void {
    this.eq?.dispose();
    this.eq = null;
    this.eqContext = null;
    this._effect.set(null);
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const data: unknown = JSON.parse(raw);
      if (typeof data !== 'object' || data === null) {
        return;
      }
      const { gains, preset, enabled } = data as Partial<Record<keyof StoredEqualizer, unknown>>;
      if (
        !Array.isArray(gains) ||
        gains.length !== EQ_BANDS.length ||
        !gains.every((g) => typeof g === 'number' && Number.isFinite(g))
      ) {
        return;
      }
      this._gains.set(gains.map((g: number) => clampDb(g)));
      if (typeof preset === 'string' && (preset === 'custom' || Object.hasOwn(EQ_PRESETS, preset))) {
        this._preset.set(preset as EqPresetName | 'custom');
      } else {
        this._preset.set('custom');
      }
      if (typeof enabled === 'boolean') {
        this._enabled.set(enabled);
      }
    } catch {
      // JSON invalide ou stockage indisponible : valeurs par défaut.
    }
  }

  private save(): void {
    const data: StoredEqualizer = {
      gains: [...this._gains()],
      preset: this._preset(),
      enabled: this._enabled(),
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Stockage indisponible : on ignore.
    }
  }
}
