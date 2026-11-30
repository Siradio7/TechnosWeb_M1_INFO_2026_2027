/**
 * Oscillateur basse fréquence réutilisable : OscillatorNode → GainNode.
 * Produit une oscillation dans [−depth, +depth] qui s'ajoute à la valeur de base de l'AudioParam cible.
 */
export class Lfo {
  private readonly osc: OscillatorNode;
  private readonly gain: GainNode;

  constructor(ctx: BaseAudioContext, rate: number, depth: number, type: OscillatorType | 'cosine' = 'sine') {
    this.osc = ctx.createOscillator();
    if (type === 'cosine') {
      // Cosinus : seul le coefficient réel du fondamental est non nul.
      const wave = ctx.createPeriodicWave(new Float32Array([0, 1]), new Float32Array([0, 0]), {
        disableNormalization: true,
      });
      this.osc.setPeriodicWave(wave);
    } else {
      this.osc.type = type;
    }
    this.osc.frequency.value = rate;
    this.gain = ctx.createGain();
    this.gain.gain.value = depth;
    this.osc.connect(this.gain);
    this.osc.start();
  }

  /** Module l'AudioParam cible. */
  connect(target: AudioParam): void {
    this.gain.connect(target);
  }

  /** Change la fréquence d'oscillation (Hz). */
  setRate(hz: number): void {
    this.osc.frequency.value = hz;
  }

  /** Change l'amplitude de l'oscillation. */
  setDepth(d: number): void {
    this.gain.gain.value = d;
  }

  get nodes(): AudioNode[] {
    return [this.osc, this.gain];
  }

  /** Arrête l'oscillateur et déconnecte les nœuds. */
  dispose(): void {
    try {
      this.osc.stop();
    } catch {
      // Déjà arrêté.
    }
    this.osc.disconnect();
    this.gain.disconnect();
  }
}
