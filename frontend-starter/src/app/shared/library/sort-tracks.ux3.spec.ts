import { describe, it, expect, afterEach, vi } from 'vitest';
import { Track } from '../models/track.model';
import { TRACK_SORT_KEY, TrackSort, loadTrackSort, saveTrackSort, sortTracks } from './sort-tracks';

/* UX3 — tests adverses du tri de la bibliothèque. */

const t = (id: string, title: string, size = 1): Track => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size,
  createdAt: '2026-01-01T00:00:00Z',
});
const titles = (l: Track[]) => l.map((x) => x.title);
const idsOf = (l: Track[]) => l.map((x) => x.id);

describe('sortTracks (UX3, adverse)', () => {
  afterEach(() => {
    localStorage.removeItem(TRACK_SORT_KEY);
    vi.restoreAllMocks();
  });

  it('titre : ignore accents et casse (é = e = E), ordre français', () => {
    const list = [t('1', 'Zèbre'), t('2', 'école'), t('3', 'Abricot'), t('4', 'Ecole B'), t('5', 'éclair'), t('6', 'abeille')];
    expect(titles(sortTracks(list, 'title'))).toEqual(['abeille', 'Abricot', 'éclair', 'école', 'Ecole B', 'Zèbre']);
  });

  it('titre : stable pour des titres égaux à la casse et aux accents près', () => {
    const list = [t('a', 'Été'), t('b', 'ete'), t('c', 'ÉTÉ'), t('d', 'Alpha')];
    expect(idsOf(sortTracks(list, 'title'))).toEqual(['d', 'a', 'b', 'c']);
  });

  it('taille : décroissante et stable en cas d\'égalité', () => {
    const list = [t('a', 'x', 10), t('b', 'y', 30), t('c', 'z', 10), t('d', 'w', 30)];
    expect(idsOf(sortTracks(list, 'size'))).toEqual(['b', 'd', 'a', 'c']);
  });

  it('ajout récent : conserve l\'ordre de l\'API ; mode inconnu = ordre de l\'API', () => {
    const list = [t('c', 'C'), t('a', 'A'), t('b', 'B')];
    expect(idsOf(sortTracks(list, 'recent'))).toEqual(['c', 'a', 'b']);
    expect(idsOf(sortTracks(list, 'bogus' as TrackSort))).toEqual(['c', 'a', 'b']);
  });

  it('ne modifie jamais la liste d\'entrée et renvoie une nouvelle instance', () => {
    const list = Object.freeze([t('b', 'B', 1), t('a', 'A', 2)]) as readonly Track[];
    for (const mode of ['recent', 'title', 'size'] as TrackSort[]) {
      const out = sortTracks(list, mode);
      expect(out).not.toBe(list);
    }
    expect(idsOf([...list])).toEqual(['b', 'a']);
  });

  it('liste vide et titre vide ne plantent pas', () => {
    expect(sortTracks([], 'title')).toEqual([]);
    expect(titles(sortTracks([t('a', 'B'), t('b', '')], 'title'))).toEqual(['', 'B']);
  });

  it('non-régression (mineur) : « Titre A→Z » trie les numéros comme du texte (« Piste 10 » avant « Piste 2 »)', () => {
    const list = [t('a', 'Piste 10'), t('b', 'Piste 2'), t('c', 'Piste 1')];
    expect(titles(sortTracks(list, 'title'))).toEqual(['Piste 1', 'Piste 2', 'Piste 10']);
  });

  it('loadTrackSort : valeur inconnue, casse différente, JSON ou vide → « recent »', () => {
    for (const v of ['bogus', 'TITLE', '"title"', '', ' size']) {
      localStorage.setItem(TRACK_SORT_KEY, v);
      expect(loadTrackSort()).toBe('recent');
    }
    localStorage.setItem(TRACK_SORT_KEY, 'size');
    expect(loadTrackSort()).toBe('size');
  });

  it('loadTrackSort / saveTrackSort : localStorage qui lève une exception → pas de plantage', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(loadTrackSort()).toBe('recent');
    expect(() => saveTrackSort('title')).not.toThrow();
  });
});
