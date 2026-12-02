import { describe, it, expect, beforeEach } from 'vitest';
import { sortTracks, loadTrackSort, saveTrackSort, TRACK_SORT_KEY } from './sort-tracks';
import { Track } from '../models/track.model';

const t = (id: string, title: string, size: number, createdAt: string): Track => ({ id, title, originalName: `${id}.mp3`, mimeType: 'audio/mpeg', size, createdAt });
const list = [t('a', 'zèbre', 10, '2026-01-01T00:00:00Z'), t('b', 'Écho', 30, '2026-03-01T00:00:00Z'), t('c', 'alpha', 20, '2026-02-01T00:00:00Z')];

describe('sortTracks', () => {
  it("ajout récent : ordre de l'API conservé", () => expect(sortTracks(list, 'recent').map((x) => x.id)).toEqual(['a', 'b', 'c']));
  it('titre A→Z (accents et casse ignorés)', () => expect(sortTracks(list, 'title').map((x) => x.id)).toEqual(['c', 'b', 'a']));
  it('taille décroissante', () => expect(sortTracks(list, 'size').map((x) => x.id)).toEqual(['b', 'c', 'a']));
  it('ne modifie pas la liste source', () => {
    sortTracks(list, 'title');
    expect(list[0].id).toBe('a');
  });
});

describe('mémorisation du tri', () => {
  beforeEach(() => localStorage.removeItem(TRACK_SORT_KEY));
  it('défaut « recent », puis valeur mémorisée', () => {
    expect(loadTrackSort()).toBe('recent');
    saveTrackSort('size');
    expect(loadTrackSort()).toBe('size');
  });
  it('ignore une valeur invalide', () => {
    localStorage.setItem(TRACK_SORT_KEY, 'n-importe');
    expect(loadTrackSort()).toBe('recent');
  });
});
