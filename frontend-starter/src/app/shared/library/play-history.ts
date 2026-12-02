import { Track } from '../models/track.model';

/** Nombre maximal de morceaux gardés dans l'historique d'écoute. */
export const HISTORY_MAX = 8;

/** Morceau de l'historique (instantané d'affichage). */
export type HistoryTrack = Pick<Track, 'id' | 'title' | 'originalName' | 'mimeType' | 'size' | 'createdAt'>;

/** Enregistrement IndexedDB : un seul par utilisateur. */
export interface PlayHistoryRecord {
  id: string;
  ownerId: string;
  tracks: HistoryTrack[];
}

/** Ajoute un morceau en tête de l'historique, sans doublon, borné à `max` entrées. */
export function pushHistory(list: readonly HistoryTrack[], track: Track, max = HISTORY_MAX): HistoryTrack[] {
  const entry: HistoryTrack = {
    id: track.id,
    title: track.title,
    originalName: track.originalName,
    mimeType: track.mimeType,
    size: track.size,
    createdAt: track.createdAt,
  };
  return [entry, ...list.filter((t) => t.id !== track.id)].slice(0, max);
}
