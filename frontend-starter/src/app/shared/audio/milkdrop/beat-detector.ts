/** Détecteur de battements par comparaison à une moyenne glissante d'énergie. */
export class BeatDetector {
  private readonly history: number[] = [];
  private lastBeat = Number.NEGATIVE_INFINITY;

  constructor(
    readonly threshold = 1.35,
    readonly refractoryMs = 250,
    private readonly historySize = 43,
  ) {}

  /** Ajoute une mesure ; renvoie true si un battement est détecté. */
  update(energy: number, timeMs: number): boolean {
    const e = Number.isFinite(energy) ? Math.max(0, energy) : 0;
    let avg = 0;
    for (const v of this.history) avg += v;
    avg = this.history.length ? avg / this.history.length : 0;
    this.history.push(e);
    if (this.history.length > this.historySize) this.history.shift();
    if (e <= 0 || avg <= 0) return false;
    if (e > this.threshold * avg && timeMs - this.lastBeat >= this.refractoryMs) {
      this.lastBeat = timeMs;
      return true;
    }
    return false;
  }

  /** Réinitialise l'historique. */
  reset(): void {
    this.history.length = 0;
    this.lastBeat = Number.NEGATIVE_INFINITY;
  }
}
