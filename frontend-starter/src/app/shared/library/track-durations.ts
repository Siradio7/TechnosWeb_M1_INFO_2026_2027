/** Nombre maximal de durées gardées en cache. */
export const DURATIONS_MAX = 500;

/** Ajoute (ou rafraîchit) une durée dans le cache, en retirant les plus anciennes au-delà de `max`. */
export function rememberDuration(
  cache: Readonly<Record<string, number>>,
  id: string,
  seconds: number,
  max = DURATIONS_MAX,
): Record<string, number> {
  if (!Number.isFinite(seconds) || seconds <= 0) return { ...cache };
  const entries = Object.entries(cache).filter(([k]) => k !== id);
  entries.push([id, Math.round(seconds * 10) / 10]);
  return Object.fromEntries(entries.slice(-max));
}

/** Formate une durée connue en « m:ss » ; « — » si elle est inconnue. */
export function formatDuration(seconds: number | undefined): string {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
