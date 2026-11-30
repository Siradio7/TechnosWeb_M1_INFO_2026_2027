import { EffectParamDef } from './effect-param';
import { Lfo } from './lfo';
import { MixableEffect } from './mixable-effect';
import { orbitPosition } from './orbit';

/** Paramètres du son « 8D ». */
export const ORBIT_PARAMS: readonly EffectParamDef[] = [
  { key: 'rate', label: 'Vitesse', min: 0.02, max: 1, step: 0.01, unit: 'Hz', defaultValue: 0.1 },
  { key: 'radius', label: 'Rayon', min: 0.5, max: 5, step: 0.1, unit: 'm', defaultValue: 2 },
];

/** Mix par défaut du son « 8D ». */
export const ORBIT_DEFAULT_MIX = 1;

/** Période de rafraîchissement du repli setPosition (ms). */
const FALLBACK_INTERVAL_MS = 50;

/**
 * Son « 8D » : un PannerNode HRTF dont la source décrit un cercle autour de l'auditeur.
 * positionX est modulé par un LFO sinus (profondeur radius), positionZ par un LFO cosinus
 * (profondeur −radius) : les deux restent en quadrature, d'où un mouvement circulaire.
 * Repli pour les navigateurs sans positionX : setPosition() appelé périodiquement.
 */
export class OrbitEffect extends MixableEffect {
  readonly name = 'Son 8D';
  private readonly panner: PannerNode;
  private readonly lfoX: Lfo;
  private readonly lfoZ: Lfo;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(ctx: BaseAudioContext) {
    super('orbit', ORBIT_PARAMS, ctx, ORBIT_DEFAULT_MIX);
    const radius = this.params['radius'];
    const rate = this.params['rate'];
    this.panner = ctx.createPanner();
    this.panner.panningModel = 'HRTF';
    this.panner.distanceModel = 'inverse';
    this.panner.rolloffFactor = 1;
    this.panner.refDistance = radius;
    this.lfoX = new Lfo(ctx, rate, radius, 'sine');
    this.lfoZ = new Lfo(ctx, rate, -radius, 'cosine');
    if (this.panner.positionX) {
      this.panner.positionX.value = 0;
      this.panner.positionY.value = 0;
      this.panner.positionZ.value = 0;
      this.lfoX.connect(this.panner.positionX);
      this.lfoZ.connect(this.panner.positionZ);
    } else {
      this.startFallback();
    }
    this.nodes.push(this.panner);
    this.connectProcessing(this.panner, this.panner);
  }

  protected applyParam(key: string, value: number): void {
    switch (key) {
      case 'rate':
        this.lfoX.setRate(value);
        this.lfoZ.setRate(value);
        break;
      case 'radius':
        this.lfoX.setDepth(value);
        this.lfoZ.setDepth(-value);
        this.panner.refDistance = value;
        break;
    }
  }

  /**
   * Anime la position via setPosition() quand positionX n'est pas exposé.
   * Le nombre de tours est cumulé à chaque pas (tours += vitesse × dt) : changer la vitesse
   * ne fait pas sauter la source, et la rotation se fige pendant que le contexte est suspendu.
   */
  private startFallback(): void {
    let last = Date.now();
    let turns = 0;
    const tick = (): void => {
      const now = Date.now();
      const dt = (now - last) / 1000;
      last = now;
      if ((this.ctx as Partial<AudioContext>).state !== 'suspended') {
        turns += this.params['rate'] * dt;
      }
      const { x, z } = orbitPosition(turns, 1, this.params['radius']);
      this.panner.setPosition(x, 0, z);
    };
    tick();
    this.timer = setInterval(tick, FALLBACK_INTERVAL_MS);
  }

  override dispose(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.lfoX.dispose();
    this.lfoZ.dispose();
    super.dispose();
  }
}
