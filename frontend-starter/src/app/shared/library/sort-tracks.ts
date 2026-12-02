import { Track } from '../models/track.model';

export type TrackSort = 'recent' | 'title' | 'size';
export const TRACK_SORT_KEY = 'sillon.librarySort';
export const TRACK_SORTS: readonly { value: TrackSort; label: string }[] = [
  { value: 'recent', label: 'Ajout récent' },
  { value: 'title', label: 'Titre A→Z' },
  { value: 'size', label: 'Taille' },
];

function key(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
}

/** Trie une copie des pistes : ordre de l'API (ajout récent d'abord), titre A→Z (accents ignorés) ou taille décroissante. */
export function sortTracks(list: readonly Track[], mode: TrackSort): Track[] {
  const copy = [...list];
  switch (mode) {
    case 'title':
      return copy.sort((a, b) => key(a.title).localeCompare(key(b.title), 'fr', { numeric: true }));
    case 'size':
      return copy.sort((a, b) => b.size - a.size);
    default:
      // L'API renvoie déjà les pistes de la plus récente à la plus ancienne.
      return copy;
  }
}

export function isTrackSort(v: unknown): v is TrackSort {
  return v === 'recent' || v === 'title' || v === 'size';
}

export function loadTrackSort(): TrackSort {
  try {
    const v = localStorage.getItem(TRACK_SORT_KEY);
    return isTrackSort(v) ? v : 'recent';
  } catch {
    return 'recent';
  }
}

export function saveTrackSort(mode: TrackSort): void {
  try {
    localStorage.setItem(TRACK_SORT_KEY, mode);
  } catch {
    // Stockage indisponible : le tri n'est simplement pas mémorisé.
  }
}
