import { describe, it, expect } from 'vitest';
import { InMemoryRecordStore } from './in-memory-record-store';

interface Rec {
  id: string;
  ownerId: string;
  data: { n: number[] };
}

describe('InMemoryRecordStore', () => {
  it('put / get / getAllByOwner / delete', async () => {
    const s = new InMemoryRecordStore();
    await s.put<Rec>('presets', { id: 'a', ownerId: 'u1', data: { n: [1] } });
    await s.put<Rec>('presets', { id: 'b', ownerId: 'u2', data: { n: [2] } });
    expect(await s.get<Rec>('presets', 'a')).toEqual({ id: 'a', ownerId: 'u1', data: { n: [1] } });
    expect(await s.get('presets', 'zzz')).toBeUndefined();
    expect((await s.getAllByOwner<Rec>('presets', 'u1')).map((r) => r.id)).toEqual(['a']);
    expect((await s.getAllByOwner<Rec>('presets', 'u2')).map((r) => r.id)).toEqual(['b']);
    expect(await s.getAllByOwner('presets', 'u3')).toEqual([]);
    await s.delete('presets', 'a');
    expect(await s.get('presets', 'a')).toBeUndefined();
    await expect(s.delete('presets', 'inexistant')).resolves.toBeUndefined();
  });

  it('put remplace un enregistrement de même id', async () => {
    const s = new InMemoryRecordStore();
    await s.put<Rec>('presets', { id: 'a', ownerId: 'u1', data: { n: [1] } });
    await s.put<Rec>('presets', { id: 'a', ownerId: 'u1', data: { n: [9] } });
    expect(await s.getAllByOwner<Rec>('presets', 'u1')).toEqual([{ id: 'a', ownerId: 'u1', data: { n: [9] } }]);
  });

  it('isole les magasins', async () => {
    const s = new InMemoryRecordStore();
    await s.put<Rec>('presets', { id: 'a', ownerId: 'u1', data: { n: [] } });
    expect(await s.get('playlists', 'a')).toBeUndefined();
    expect(await s.getAllByOwner('playlists', 'u1')).toEqual([]);
    await s.delete('playlists', 'a');
    expect(await s.get('presets', 'a')).toBeDefined();
  });

  it('copies profondes : modifier la valeur écrite ou lue ne modifie pas le stockage', async () => {
    const s = new InMemoryRecordStore();
    const v: Rec = { id: 'a', ownerId: 'u1', data: { n: [1, 2] } };
    await s.put('presets', v);
    v.data.n.push(3);
    const got = (await s.get<Rec>('presets', 'a'))!;
    expect(got.data.n).toEqual([1, 2]);
    got.data.n.push(4);
    const all = await s.getAllByOwner<Rec>('presets', 'u1');
    expect(all[0].data.n).toEqual([1, 2]);
    all[0].data.n.length = 0;
    expect((await s.get<Rec>('presets', 'a'))!.data.n).toEqual([1, 2]);
  });

  it('refuse un enregistrement sans id texte (Promise rejetée)', async () => {
    const s = new InMemoryRecordStore();
    await expect(s.put('presets', { ownerId: 'u1' })).rejects.toThrow(/sans id/);
    await expect(s.put('presets', { id: 3, ownerId: 'u1' })).rejects.toThrow();
  });

  it('les méthodes sont asynchrones (renvoient des Promise)', () => {
    const s = new InMemoryRecordStore();
    expect(s.get('presets', 'a')).toBeInstanceOf(Promise);
    expect(s.getAllByOwner('presets', 'u')).toBeInstanceOf(Promise);
    expect(s.delete('presets', 'a')).toBeInstanceOf(Promise);
  });
});
