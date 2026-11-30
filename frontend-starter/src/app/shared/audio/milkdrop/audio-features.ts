/** Énergies moyennes normalisées [0,1] des trois bandes. */
export interface AudioBands {
  bass: number;
  mid: number;
  treb: number;
}

const clamp01 = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

/** Moyenne (/255) des bins dont la fréquence est dans [lo, hi[. */
function bandAverage(freq: ArrayLike<number>, sampleRate: number, lo: number, hi: number): number {
  const n = freq.length;
  if (n === 0 || !(sampleRate > 0)) return 0;
  const binHz = sampleRate / (2 * n);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const f = i * binHz;
    if (f >= lo && f < hi) {
      sum += freq[i];
      count++;
    }
  }
  return count === 0 ? 0 : clamp01(sum / count / 255);
}

/** Calcule les bandes grave / médium / aigu à partir des données fréquentielles en octets. */
export function computeBands(freq: ArrayLike<number>, sampleRate: number): AudioBands {
  return {
    bass: bandAverage(freq, sampleRate, 20, 250),
    mid: bandAverage(freq, sampleRate, 250, 4000),
    treb: bandAverage(freq, sampleRate, 4000, 16000),
  };
}

function smooth(prev: number, next: number, attack: number, release: number): number {
  const k = next > prev ? attack : release;
  return clamp01(prev + (next - prev) * k);
}

/** Lissage exponentiel asymétrique (montée rapide, descente lente). */
export function smoothBands(prev: AudioBands, next: AudioBands, attack = 0.6, release = 0.15): AudioBands {
  return {
    bass: smooth(prev.bass, next.bass, attack, release),
    mid: smooth(prev.mid, next.mid, attack, release),
    treb: smooth(prev.treb, next.treb, attack, release),
  };
}
