import { describe, it, expect } from 'vitest';
import { validatePlaylist } from './validate-playlist';
import { PLAYLIST_NAME_MAX, PLAYLIST_TRACKS_MAX } from './playlist';

const tr = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Titre ${id}`,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 10,
  ...over,
});
const raw = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  ownerId: 'u1',
  name: 'Ma playlist',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  tracks: [tr('a'), tr('b')],
  ...over,
});

describe('validatePlaylist (F13)', () => {
  it('accepte une playlist valide et renvoie une copie propre', () => {
    const input = raw();
    const p = validatePlaylist(input, 'u1')!;
    expect(p).toEqual(input);
    expect(p).not.toBe(input);
    expect(p.tracks[0]).not.toBe(input.tracks[0]);
  });

  it('retire les champs inconnus de la playlist et des pistes', () => {
    const p = validatePlaylist(raw({ extra: 1, tracks: [tr('a', { evil: '<script>' })] }), 'u1')!;
    expect(Object.keys(p).sort()).toEqual(['createdAt', 'id', 'name', 'ownerId', 'tracks', 'updatedAt']);
    expect(Object.keys(p.tracks[0]).sort()).toEqual(['id', 'mimeType', 'originalName', 'size', 'title']);
  });

  it('refuse un autre propriétaire ou un propriétaire absent', () => {
    expect(validatePlaylist(raw(), 'u2')).toBeNull();
    expect(validatePlaylist(raw({ ownerId: undefined }), 'u1')).toBeNull();
  });

  it.each([null, undefined, 42, 'x', [], [raw()]])('refuse une valeur non objet (%s)', (v) => {
    expect(validatePlaylist(v, 'u1')).toBeNull();
  });

  it('refuse un id absent, vide ou non textuel', () => {
    expect(validatePlaylist(raw({ id: '' }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ id: 3 }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ id: undefined }), 'u1')).toBeNull();
  });

  it('refuse un nom invalide (type, vide, blanc, > 60) et rogne le nom', () => {
    expect(validatePlaylist(raw({ name: 3 }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ name: '' }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ name: '   ' }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ name: 'x'.repeat(PLAYLIST_NAME_MAX + 1) }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ name: 'x'.repeat(PLAYLIST_NAME_MAX) }), 'u1')!.name.length).toBe(PLAYLIST_NAME_MAX);
    expect(validatePlaylist(raw({ name: '  Rock  ' }), 'u1')!.name).toBe('Rock');
    expect(validatePlaylist(raw({ name: 'x' }), 'u1')!.name).toBe('x');
  });

  it('refuse des dates non textuelles ou des pistes non tableau', () => {
    expect(validatePlaylist(raw({ createdAt: 1 }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ updatedAt: null }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ tracks: {} }), 'u1')).toBeNull();
    expect(validatePlaylist(raw({ tracks: undefined }), 'u1')).toBeNull();
  });

  it('accepte une playlist vide', () => {
    expect(validatePlaylist(raw({ tracks: [] }), 'u1')!.tracks).toEqual([]);
  });

  it('ignore les pistes invalides', () => {
    const p = validatePlaylist(
      raw({
        tracks: [
          null,
          'a',
          [],
          tr(''),
          tr('n1', { id: 5 }),
          tr('n2', { title: 1 }),
          tr('n3', { originalName: null }),
          tr('n4', { mimeType: undefined }),
          tr('n5', { size: '10' }),
          tr('n6', { size: -1 }),
          tr('n7', { size: Number.NaN }),
          tr('n8', { size: Infinity }),
          tr('ok'),
        ],
      }),
      'u1',
    )!;
    expect(p.tracks.map((t) => t.id)).toEqual(['ok']);
  });

  it('ignore les doublons (le premier est gardé)', () => {
    const p = validatePlaylist(raw({ tracks: [tr('a'), tr('b'), tr('a', { title: 'autre' })] }), 'u1')!;
    expect(p.tracks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(p.tracks[0].title).toBe('Titre a');
  });

  it('garde au plus 500 pistes valides (invalides et doublons non comptés)', () => {
    const many = [null, tr('t0'), ...Array.from({ length: PLAYLIST_TRACKS_MAX + 20 }, (_, i) => tr(`t${i}`))];
    const p = validatePlaylist(raw({ tracks: many }), 'u1')!;
    expect(p.tracks.length).toBe(PLAYLIST_TRACKS_MAX);
    expect(p.tracks[0].id).toBe('t0');
    expect(p.tracks[PLAYLIST_TRACKS_MAX - 1].id).toBe(`t${PLAYLIST_TRACKS_MAX - 1}`);
  });

  it('accepte une taille de 0 et des titres vides', () => {
    const p = validatePlaylist(raw({ tracks: [tr('z', { size: 0, title: '' })] }), 'u1')!;
    expect(p.tracks.length).toBe(1);
  });
});
