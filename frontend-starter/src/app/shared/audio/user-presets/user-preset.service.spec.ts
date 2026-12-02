import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { UserPresetService, PRESET_NAME_MAX } from './user-preset.service';
import { PresetSettings, UserPreset } from './user-preset';
import { RECORD_STORE, RecordStore, StoreName } from '../../storage/record-store';
import { InMemoryRecordStore } from '../../testing/in-memory-record-store';
import { AuthService } from '../../services/auth.service';
import { PlayerService } from '../../services/player.service';
import { EqualizerService } from '../equalizer.service';
import { EffectsRackService } from '../effects-rack.service';
import { User } from '../../models/user.model';
import { Track } from '../../models/track.model';

const user = (id: string): User => ({ id, name: id, email: `${id}@x.fr`, createdAt: '2026-01-01' });
const track = (id: string, title = `Titre ${id}`): Track => ({
  id,
  title,
  originalName: `${id}.mp3`,
  mimeType: 'audio/mpeg',
  size: 1,
  createdAt: '2026-01-01',
});
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

const settings = (over: Partial<PresetSettings> = {}): PresetSettings => ({
  playbackRate: 1,
  preservePitch: true,
  eqEnabled: true,
  eqGains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  rack: [],
  ...over,
});

const preset = (over: Partial<UserPreset> = {}): UserPreset => ({
  id: 'id-' + Math.random().toString(36).slice(2),
  ownerId: 'u1',
  name: 'Preset',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  trackId: null,
  trackTitle: null,
  settings: settings(),
  ...over,
});

/** Dépôt dont chaque opération attend une libération manuelle. */
class DeferredStore implements RecordStore {
  readonly inner = new InMemoryRecordStore();
  readonly pending: { op: string; release: () => void }[] = [];
  private gate<T>(op: string, fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.pending.push({ op, release: () => fn().then(resolve, reject) });
    });
  }
  getAllByOwner<T>(store: StoreName, ownerId: string): Promise<T[]> {
    return this.gate(`getAll:${ownerId}`, () => this.inner.getAllByOwner<T>(store, ownerId));
  }
  get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return this.inner.get<T>(store, id);
  }
  put<T>(store: StoreName, value: T): Promise<void> {
    return this.gate('put', () => this.inner.put(store, value));
  }
  delete(store: StoreName, id: string): Promise<void> {
    return this.gate('delete', () => this.inner.delete(store, id));
  }
  release(op: string): void {
    const i = this.pending.findIndex((p) => p.op === op);
    if (i < 0) throw new Error(`aucune opération ${op} en attente`);
    this.pending.splice(i, 1)[0].release();
  }
}

describe('UserPresetService', () => {
  let store: InMemoryRecordStore;
  let currentUser: ReturnType<typeof signal<User | null>>;
  let currentTrack: ReturnType<typeof signal<Track | null>>;
  let player: {
    currentTrack: typeof currentTrack;
    playbackRate: ReturnType<typeof signal<number>>;
    preservePitch: ReturnType<typeof signal<boolean>>;
    setPlaybackRate: ReturnType<typeof vi.fn>;
    setPreservePitch: ReturnType<typeof vi.fn>;
  };
  let eq: {
    gains: ReturnType<typeof signal<readonly number[]>>;
    enabled: ReturnType<typeof signal<boolean>>;
    setGains: ReturnType<typeof vi.fn>;
    setEnabled: ReturnType<typeof vi.fn>;
  };
  let rack: {
    slots: ReturnType<typeof signal<readonly { uid: string; kind: string; enabled: boolean; mix: number; params: Record<string, number> }[]>>;
    replaceAll: ReturnType<typeof vi.fn>;
  };

  function setup(recordStore: RecordStore = store): UserPresetService {
    TestBed.configureTestingModule({
      providers: [
        { provide: RECORD_STORE, useValue: recordStore },
        { provide: AuthService, useValue: { currentUser } },
        { provide: PlayerService, useValue: player },
        { provide: EqualizerService, useValue: eq },
        { provide: EffectsRackService, useValue: rack },
      ],
    });
    return TestBed.inject(UserPresetService);
  }

  /** Exécute les effets puis laisse les Promise se résoudre. */
  const settle = async () => {
    TestBed.tick();
    await flush();
    TestBed.tick();
    await flush();
  };

  beforeEach(() => {
    localStorage.clear();
    store = new InMemoryRecordStore();
    currentUser = signal<User | null>(user('u1'));
    currentTrack = signal<Track | null>(null);
    player = {
      currentTrack,
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn((r: number) => player.playbackRate.set(r)),
      setPreservePitch: vi.fn((b: boolean) => player.preservePitch.set(b)),
    };
    eq = {
      gains: signal<readonly number[]>([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
      enabled: signal(true),
      setGains: vi.fn((g: readonly number[]) => eq.gains.set([...g])),
      setEnabled: vi.fn((b: boolean) => eq.enabled.set(b)),
    };
    rack = {
      slots: signal([]),
      replaceAll: vi.fn((defs: { kind: string; enabled: boolean; mix: number; params: Record<string, number> }[]) =>
        rack.slots.set(defs.map((d, i) => ({ uid: `s${i}`, ...d }))),
      ),
    };
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  describe('chargement', () => {
    it("charge les presets de l'utilisateur connecté, triés sans tenir compte de la casse ni des accents", async () => {
      for (const name of ['Zèbre', 'écho', 'alpha', 'Été', 'Beta']) await store.put('presets', preset({ name }));
      const s = setup();
      await settle();
      expect(s.presets().map((p) => p.name)).toEqual(['alpha', 'Beta', 'écho', 'Été', 'Zèbre']);
      expect(s.loading()).toBe(false);
      expect(s.error()).toBeNull();
      expect(s.available).toBe(true);
    });

    it('loading vaut true pendant le chargement', async () => {
      const deferred = new DeferredStore();
      const s = setup(deferred);
      TestBed.tick();
      expect(s.loading()).toBe(true);
      deferred.release('getAll:u1');
      await flush();
      expect(s.loading()).toBe(false);
    });

    it("ne montre jamais les presets d'un autre utilisateur ; recharge au changement d'utilisateur", async () => {
      await store.put('presets', preset({ id: 'a', ownerId: 'u1', name: 'A' }));
      await store.put('presets', preset({ id: 'b', ownerId: 'u2', name: 'B' }));
      const s = setup();
      await settle();
      expect(s.presets().map((p) => p.id)).toEqual(['a']);
      currentUser.set(user('u2'));
      await settle();
      expect(s.presets().map((p) => p.id)).toEqual(['b']);
    });

    it('vide la liste à la déconnexion', async () => {
      await store.put('presets', preset({ id: 'a' }));
      const s = setup();
      await settle();
      expect(s.presets()).toHaveLength(1);
      currentUser.set(null);
      await settle();
      expect(s.presets()).toEqual([]);
      expect(s.loading()).toBe(false);
    });

    it("ignore la réponse lente d'un ancien utilisateur", async () => {
      const deferred = new DeferredStore();
      await deferred.inner.put('presets', preset({ id: 'a', ownerId: 'u1', name: 'A' }));
      await deferred.inner.put('presets', preset({ id: 'b', ownerId: 'u2', name: 'B' }));
      const s = setup(deferred);
      TestBed.tick();
      currentUser.set(user('u2'));
      TestBed.tick();
      deferred.release('getAll:u2');
      await flush();
      expect(s.presets().map((p) => p.id)).toEqual(['b']);
      deferred.release('getAll:u1');
      await flush();
      expect(s.presets().map((p) => p.id)).toEqual(['b']);
      expect(s.loading()).toBe(false);
    });

    it('ignore les enregistrements corrompus et borne les réglages stockés', async () => {
      await store.put('presets', preset({ id: 'ok', name: 'OK', settings: settings({ playbackRate: 9 }) }));
      await store.put('presets', { ...preset({ id: 'bad' }), settings: { eqGains: [1] } });
      await store.put('presets', { ...preset({ id: 'noname' }), name: 42 });
      const s = setup();
      await settle();
      expect(s.presets().map((p) => p.id)).toEqual(['ok']);
      expect(s.presets()[0].settings.playbackRate).toBe(1.5);
    });

    it('erreur de stockage au chargement → signal error en français', async () => {
      vi.spyOn(store, 'getAllByOwner').mockRejectedValue(new Error('Erreur de la base de données : boum'));
      const s = setup();
      await settle();
      expect(s.error()).toBe('Erreur de la base de données : boum');
      expect(s.loading()).toBe(false);
      expect(s.presets()).toEqual([]);
    });
  });

  describe('save', () => {
    it('captureCurrent lit vitesse, hauteur, égaliseur et pédalier (copies)', () => {
      const s = setup();
      player.playbackRate.set(0.8);
      player.preservePitch.set(false);
      eq.enabled.set(false);
      eq.gains.set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      rack.slots.set([{ uid: 'x', kind: 'delay', enabled: false, mix: 0.4, params: { time: 1 } }]);
      const c = s.captureCurrent();
      expect(c).toEqual({
        playbackRate: 0.8,
        preservePitch: false,
        eqEnabled: false,
        eqGains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
        rack: [{ kind: 'delay', enabled: false, mix: 0.4, params: { time: 1 } }],
      });
      c.rack[0].params['time'] = 99;
      expect(rack.slots()[0].params['time']).toBe(1);
    });

    it('enregistre la configuration actuelle (nom nettoyé) et la persiste pour son propriétaire', async () => {
      const s = setup();
      await settle();
      player.playbackRate.set(1.25);
      const p = await s.save('  Mon réglage  ', false);
      expect(p.name).toBe('Mon réglage');
      expect(p.ownerId).toBe('u1');
      expect(p.trackId).toBeNull();
      expect(p.trackTitle).toBeNull();
      expect(p.settings.playbackRate).toBe(1.25);
      expect(p.createdAt).toBe(p.updatedAt);
      expect(s.presets()).toEqual([p]);
      expect(await store.get('presets', p.id)).toEqual(p);
    });

    it.each(['', '   ', 'x'.repeat(PRESET_NAME_MAX + 1)])('refuse le nom %j avec un message français', async (name) => {
      const s = setup();
      await settle();
      await expect(s.save(name, false)).rejects.toThrow('Le nom doit contenir entre 1 et 60 caractères.');
      expect(s.error()).toBe('Le nom doit contenir entre 1 et 60 caractères.');
      expect(await store.getAllByOwner('presets', 'u1')).toEqual([]);
    });

    it('accepte un nom de 60 caractères (après trim)', async () => {
      const s = setup();
      await settle();
      const p = await s.save(`  ${'é'.repeat(60)}  `, false);
      expect(p.name).toHaveLength(60);
    });

    it('même nom (casse/accents) → remplace en gardant id et createdAt', async () => {
      const s = setup();
      await settle();
      const a = await s.save('Été', false);
      await new Promise((r) => setTimeout(r, 5));
      player.playbackRate.set(0.7);
      const b = await s.save('ete', false);
      expect(b.id).toBe(a.id);
      expect(b.createdAt).toBe(a.createdAt);
      expect(b.updatedAt >= a.updatedAt).toBe(true);
      expect(b.settings.playbackRate).toBe(0.7);
      expect(s.presets()).toHaveLength(1);
      expect(await store.getAllByOwner('presets', 'u1')).toHaveLength(1);
    });

    it('lien à la piste en cours si demandé', async () => {
      const s = setup();
      await settle();
      currentTrack.set(track('t1', 'Ma chanson'));
      const p = await s.save('Lié', true);
      expect(p.trackId).toBe('t1');
      expect(p.trackTitle).toBe('Ma chanson');
      const q = await s.save('Pas lié', false);
      expect(q.trackId).toBeNull();
    });

    it("lien demandé sans piste en cours → pas de lien", async () => {
      const s = setup();
      await settle();
      const p = await s.save('X', true);
      expect(p.trackId).toBeNull();
    });

    it('refusé si déconnecté', async () => {
      currentUser.set(null);
      const s = setup();
      await settle();
      await expect(s.save('X', false)).rejects.toThrow('Connectez-vous pour enregistrer vos réglages.');
      expect(s.error()).toBe('Connectez-vous pour enregistrer vos réglages.');
    });

    it("erreur de stockage → rejet et signal error, la liste n'est pas modifiée", async () => {
      const s = setup();
      await settle();
      vi.spyOn(store, 'put').mockRejectedValueOnce(new Error('Erreur de la base de données : quota'));
      await expect(s.save('X', false)).rejects.toThrow(/quota/);
      expect(s.error()).toBe('Erreur de la base de données : quota');
      expect(s.presets()).toEqual([]);
      // un succès ultérieur efface l'erreur
      await s.save('Y', false);
      expect(s.error()).toBeNull();
    });

    it('non-régression : deux enregistrements simultanés du même nom créent deux presets homonymes', async () => {
      const s = setup();
      await settle();
      await Promise.all([s.save('Double', false), s.save('Double', false)]);
      expect(s.presets().filter((p) => p.name === 'Double')).toHaveLength(1);
      expect(await store.getAllByOwner('presets', 'u1')).toHaveLength(1);
    });

    it("non-régression : un enregistrement en cours lors d'un changement d'utilisateur apparaît dans la liste du nouvel utilisateur", async () => {
      const deferred = new DeferredStore();
      const s = setup(deferred);
      TestBed.tick();
      deferred.release('getAll:u1');
      await flush();
      const saving = s.save('Secret de u1', false);
      currentUser.set(user('u2'));
      TestBed.tick();
      deferred.release('getAll:u2');
      await flush();
      deferred.release('put');
      await saving;
      expect(s.presets().map((p) => p.name)).not.toContain('Secret de u1');
    });
  });

  describe('apply / rename / remove', () => {
    const stored = settings({
      playbackRate: 0.75,
      preservePitch: false,
      eqEnabled: false,
      eqGains: [3, 3, 3, 3, 3, 3, 3, 3, 3, 3],
      rack: [{ kind: 'reverb', enabled: true, mix: 0.5, params: { duration: 3, decay: 3, preDelay: 0, tone: 5000 } }],
    });

    it('apply applique vitesse, hauteur, gains + activation, et remplace le pédalier', async () => {
      await store.put('presets', preset({ id: 'a', name: 'A', settings: stored }));
      const s = setup();
      await settle();
      const r = s.apply('a');
      expect(r?.id).toBe('a');
      expect(player.setPlaybackRate).toHaveBeenCalledWith(0.75);
      expect(player.setPreservePitch).toHaveBeenCalledWith(false);
      expect(eq.setGains).toHaveBeenCalledWith([3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);
      expect(eq.setEnabled).toHaveBeenCalledWith(false);
      expect(rack.replaceAll).toHaveBeenCalledWith(stored.rack);
    });

    it('apply d\'un id inconnu → null, rien appliqué', async () => {
      const s = setup();
      await settle();
      expect(s.apply('nope')).toBeNull();
      expect(rack.replaceAll).not.toHaveBeenCalled();
    });

    it('rename renomme, persiste, retrie ; refuse un nom déjà pris et un id inconnu', async () => {
      await store.put('presets', preset({ id: 'a', name: 'A' }));
      await store.put('presets', preset({ id: 'b', name: 'B' }));
      const s = setup();
      await settle();
      await s.rename('a', '  Zed ');
      expect(s.presets().map((p) => p.name)).toEqual(['B', 'Zed']);
      expect((await store.get<UserPreset>('presets', 'a'))!.name).toBe('Zed');
      await expect(s.rename('a', 'b')).rejects.toThrow('Un réglage nommé « b » existe déjà.');
      expect(s.error()).toBe('Un réglage nommé « b » existe déjà.');
      await expect(s.rename('zzz', 'Nouveau')).rejects.toThrow('Preset introuvable.');
      await expect(s.rename('a', '  ')).rejects.toThrow(/entre 1 et 60/);
      // renommer avec son propre nom (autre casse) est permis
      await s.rename('a', 'ZED');
      expect(s.presets().find((p) => p.id === 'a')!.name).toBe('ZED');
    });

    it('remove supprime du stockage et de la liste', async () => {
      await store.put('presets', preset({ id: 'a', name: 'A' }));
      const s = setup();
      await settle();
      await s.remove('a');
      expect(s.presets()).toEqual([]);
      expect(await store.get('presets', 'a')).toBeUndefined();
    });

    it('remove : erreur de stockage → signal error et rejet', async () => {
      await store.put('presets', preset({ id: 'a', name: 'A' }));
      const s = setup();
      await settle();
      vi.spyOn(store, 'delete').mockRejectedValueOnce(new Error('verrou'));
      await expect(s.remove('a')).rejects.toThrow('verrou');
      expect(s.error()).toBe('verrou');
      expect(s.presets()).toHaveLength(1);
    });
  });

  describe("isolation entre utilisateurs (id d'un autre propriétaire)", () => {
    beforeEach(async () => {
      await store.put('presets', preset({ id: 'other', ownerId: 'u2', name: 'De u2' }));
    });

    it('apply, rename et exportToJson refusent un id appartenant à un autre utilisateur', async () => {
      const s = setup();
      await settle();
      expect(s.presets()).toEqual([]);
      expect(s.apply('other')).toBeNull();
      await expect(s.rename('other', 'Volé')).rejects.toThrow('Preset introuvable.');
      expect(() => s.exportToJson('other')).toThrow('Preset introuvable.');
      expect((await store.get<UserPreset>('presets', 'other'))!.name).toBe('De u2');
    });

    it("non-régression : remove supprime le preset d'un autre utilisateur à partir de son id", async () => {
      const s = setup();
      await settle();
      await s.remove('other').catch(() => undefined);
      expect(await store.get('presets', 'other')).toBeDefined();
    });

    it("import d'un fichier exporté par un autre utilisateur : nouvel id, propriétaire = utilisateur courant", async () => {
      currentUser.set(user('u2'));
      const s = setup();
      await settle();
      const json = s.exportToJson('other');
      currentUser.set(user('u1'));
      await settle();
      const p = await s.importFromJson(json);
      expect(p.id).not.toBe('other');
      expect(p.ownerId).toBe('u1');
      expect((await store.get<UserPreset>('presets', 'other'))!.ownerId).toBe('u2');
    });
  });

  describe('export / import', () => {
    it("exportToJson : format 'sillon-preset', version 1, nom et réglages, sans id ni ownerId", async () => {
      const st = settings({ playbackRate: 1.1 });
      await store.put('presets', preset({ id: 'a', name: 'A', trackId: 't', trackTitle: 'T', settings: st }));
      const s = setup();
      await settle();
      const data = JSON.parse(s.exportToJson('a'));
      expect(data).toEqual({ format: 'sillon-preset', version: 1, name: 'A', settings: st });
      expect(data).not.toHaveProperty('id');
      expect(data).not.toHaveProperty('ownerId');
    });

    it('aller-retour export → import', async () => {
      const st = settings({ eqGains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
      await store.put('presets', preset({ id: 'a', name: 'A', settings: st }));
      const s = setup();
      await settle();
      const json = s.exportToJson('a');
      await s.remove('a');
      const p = await s.importFromJson(json);
      expect(p.name).toBe('A');
      expect(p.settings).toEqual(st);
      expect(p.trackId).toBeNull();
      expect(s.presets().map((x) => x.id)).toEqual([p.id]);
    });

    const file = (over: Record<string, unknown> = {}) =>
      JSON.stringify({ format: 'sillon-preset', version: 1, name: 'Importé', settings: settings(), ...over });

    it.each([
      ['{pas du json', "Le fichier n'est pas un JSON valide."],
      ['', "Le fichier n'est pas un JSON valide."],
      ['[]', "Le fichier n'est pas un réglage Sillon."],
      ['null', "Le fichier n'est pas un réglage Sillon."],
      ['"texte"', "Le fichier n'est pas un réglage Sillon."],
      [JSON.stringify({ format: 'autre', version: 1, settings: settings() }), "Le fichier n'est pas un réglage Sillon."],
      [JSON.stringify({ format: 'sillon-preset', version: 2, settings: settings() }), 'Version de réglage non prise en charge.'],
      [JSON.stringify({ format: 'sillon-preset', version: '1', settings: settings() }), 'Version de réglage non prise en charge.'],
      [JSON.stringify({ format: 'sillon-preset', version: 1, settings: { eqGains: [] } }), 'Les réglages du fichier sont invalides.'],
      [JSON.stringify({ format: 'sillon-preset', version: 1 }), 'Les réglages du fichier sont invalides.'],
    ])('rejette %j avec un message français', async (text, msg) => {
      const s = setup();
      await settle();
      await expect(s.importFromJson(text)).rejects.toThrow(msg);
      expect(await store.getAllByOwner('presets', 'u1')).toEqual([]);
    });

    it('valide et borne les réglages importés', async () => {
      const s = setup();
      await settle();
      const p = await s.importFromJson(
        file({ settings: { ...settings(), playbackRate: 5, rack: [{ kind: 'evil' }, { kind: 'delay', mix: 3 }] } }),
      );
      expect(p.settings.playbackRate).toBe(1.5);
      expect(p.settings.rack).toHaveLength(1);
      expect(p.settings.rack[0].mix).toBe(1);
    });

    it('nom par défaut « Preset importé », nom tronqué à 60 caractères', async () => {
      const s = setup();
      await settle();
      expect((await s.importFromJson(file({ name: undefined }))).name).toBe('Preset importé');
      expect((await s.importFromJson(file({ name: '   ' }))).name).toBe('Preset importé');
      expect((await s.importFromJson(file({ name: 42 }))).name).toBe('Preset importé');
      const long = await s.importFromJson(file({ name: 'L'.repeat(200) }));
      expect(long.name).toBe('L'.repeat(60));
    });

    it('non-régression : le nom importé tronqué ne garde pas d\'espace final', async () => {
      const s = setup();
      await settle();
      const p = await s.importFromJson(file({ name: 'a'.repeat(59) + ' bcd' }));
      expect(p.name).toBe(p.name.trim());
    });

    it("import d'un nom existant → remplace (même id, createdAt et lien à la piste conservés)", async () => {
      await store.put('presets', preset({ id: 'a', name: 'Importé', trackId: 't1', trackTitle: 'T1', createdAt: '2025-01-01T00:00:00.000Z' }));
      const s = setup();
      await settle();
      const p = await s.importFromJson(file({ settings: settings({ playbackRate: 0.6 }) }));
      expect(p.id).toBe('a');
      expect(p.createdAt).toBe('2025-01-01T00:00:00.000Z');
      expect(p.trackId).toBe('t1');
      expect(p.settings.playbackRate).toBe(0.6);
      expect(s.presets()).toHaveLength(1);
    });

    it("ignore id, ownerId, trackId, createdAt fournis par le fichier", async () => {
      const s = setup();
      await settle();
      const p = await s.importFromJson(file({ id: 'forgé', ownerId: 'u2', trackId: 'x', createdAt: '1999' }));
      expect(p.id).not.toBe('forgé');
      expect(p.ownerId).toBe('u1');
      expect(p.trackId).toBeNull();
      expect(p.createdAt).not.toBe('1999');
    });

    it('pollution de prototype via __proto__ : sans effet', async () => {
      const s = setup();
      await settle();
      const text =
        '{"__proto__":{"polluted":true,"format":"x"},"format":"sillon-preset","version":1,"name":"P",' +
        '"settings":{"__proto__":{"polluted":true},"playbackRate":1,"preservePitch":true,"eqEnabled":true,' +
        '"eqGains":[0,0,0,0,0,0,0,0,0,0],"rack":[{"kind":"__proto__"},{"kind":"delay","params":{"__proto__":{"time":1.9}}}]}}';
      const p = await s.importFromJson(text);
      expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
      expect(p.settings.rack).toHaveLength(1);
      expect(p.settings.rack[0].params['time']).toBe(0.35);
      expect(Object.getPrototypeOf(p.settings)).toBe(Object.prototype);
    });

    it('déconnecté → rejet', async () => {
      currentUser.set(null);
      const s = setup();
      await settle();
      await expect(s.importFromJson(file())).rejects.toThrow(/Connectez-vous/);
    });
  });

  describe('application automatique', () => {
    const linked = settings({ playbackRate: 0.7, rack: [{ kind: 'delay', enabled: true, mix: 0.3, params: { time: 0.35, feedback: 0.4, tone: 4000 } }] });

    it('autoApply vaut true par défaut et est persisté dans gpc_preset_auto', () => {
      const s = setup();
      expect(s.autoApply()).toBe(true);
      s.setAutoApply(false);
      expect(s.autoApply()).toBe(false);
      expect(localStorage.getItem('gpc_preset_auto')).toBe('false');
      s.setAutoApply(true);
      expect(localStorage.getItem('gpc_preset_auto')).toBe('true');
    });

    it('relit gpc_preset_auto au démarrage', () => {
      localStorage.setItem('gpc_preset_auto', 'false');
      expect(setup().autoApply()).toBe(false);
    });

    it('applique le preset lié quand la piste démarre, une seule fois par piste, et renseigne lastAutoApplied', async () => {
      await store.put('presets', preset({ id: 'a', name: 'Pour T1', trackId: 't1', settings: linked }));
      const s = setup();
      await settle();
      expect(rack.replaceAll).not.toHaveBeenCalled();
      currentTrack.set(track('t1'));
      TestBed.tick();
      expect(player.setPlaybackRate).toHaveBeenCalledWith(0.7);
      expect(rack.replaceAll).toHaveBeenCalledTimes(1);
      expect(s.lastAutoApplied()).toBe('Pour T1');
      // une autre modification de la liste ne ré-applique pas
      await s.save('Autre', false);
      TestBed.tick();
      await s.rename('a', 'Renommé');
      TestBed.tick();
      expect(rack.replaceAll).toHaveBeenCalledTimes(1);
    });

    it('applique aussi quand la liste se charge alors que la piste joue déjà', async () => {
      await store.put('presets', preset({ id: 'a', name: 'L', trackId: 't1', settings: linked }));
      currentTrack.set(track('t1'));
      const s = setup();
      await settle();
      expect(rack.replaceAll).toHaveBeenCalledTimes(1);
      expect(s.lastAutoApplied()).toBe('L');
    });

    it("n'applique pas quand autoApply est faux", async () => {
      localStorage.setItem('gpc_preset_auto', 'false');
      await store.put('presets', preset({ id: 'a', name: 'L', trackId: 't1', settings: linked }));
      const s = setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      expect(rack.replaceAll).not.toHaveBeenCalled();
      expect(s.lastAutoApplied()).toBeNull();
    });

    it("n'applique rien pour une piste sans preset lié", async () => {
      await store.put('presets', preset({ id: 'a', name: 'L', trackId: 't1', settings: linked }));
      setup();
      await settle();
      currentTrack.set(track('t2'));
      TestBed.tick();
      expect(rack.replaceAll).not.toHaveBeenCalled();
    });

    it('passe de T1 à T2 (tous deux liés) : applique chacun', async () => {
      await store.put('presets', preset({ id: 'a', name: 'L1', trackId: 't1', settings: linked }));
      await store.put('presets', preset({ id: 'b', name: 'L2', trackId: 't2', settings: settings({ playbackRate: 1.2 }) }));
      const s = setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      currentTrack.set(track('t2'));
      TestBed.tick();
      expect(rack.replaceAll).toHaveBeenCalledTimes(2);
      expect(s.lastAutoApplied()).toBe('L2');
    });

    it('ré-applique après arrêt (piste nulle) puis reprise de la même piste', async () => {
      await store.put('presets', preset({ id: 'a', name: 'L1', trackId: 't1', settings: linked }));
      setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      currentTrack.set(null);
      TestBed.tick();
      currentTrack.set(track('t1'));
      TestBed.tick();
      expect(rack.replaceAll).toHaveBeenCalledTimes(2);
    });

    it("non-régression : T1 (lié) → T2 (non lié) → T1 : le preset de T1 n'est pas ré-appliqué", async () => {
      await store.put('presets', preset({ id: 'a', name: 'L1', trackId: 't1', settings: linked }));
      setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      currentTrack.set(track('t2'));
      TestBed.tick();
      currentTrack.set(track('t1'));
      TestBed.tick();
      expect(rack.replaceAll).toHaveBeenCalledTimes(2);
    });

    it("non-régression : enregistrer un preset lié à la piste en cours déclenche une application automatique (pédalier reconstruit)", async () => {
      const s = setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      await s.save('Lié maintenant', true);
      TestBed.tick();
      expect(rack.replaceAll).not.toHaveBeenCalled();
      expect(s.lastAutoApplied()).toBeNull();
    });

    it("QUESTION : réactiver autoApply pendant la lecture applique immédiatement le preset lié (écrase les réglages en cours)", async () => {
      localStorage.setItem('gpc_preset_auto', 'false');
      await store.put('presets', preset({ id: 'a', name: 'L', trackId: 't1', settings: linked }));
      const s = setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      s.setAutoApply(true);
      TestBed.tick();
      // Comportement constaté (documenté) : application immédiate.
      expect(rack.replaceAll).toHaveBeenCalledTimes(1);
    });

    it("QUESTION : l'application automatique remplace des pédales existantes sans confirmation", async () => {
      rack.slots.set([{ uid: 'x', kind: 'flanger', enabled: true, mix: 0.5, params: {} }]);
      const confirm = vi.fn(() => false);
      vi.stubGlobal('confirm', confirm);
      await store.put('presets', preset({ id: 'a', name: 'L', trackId: 't1', settings: linked }));
      setup();
      await settle();
      currentTrack.set(track('t1'));
      TestBed.tick();
      // Comportement constaté (documenté) : pas de confirm, pédalier remplacé.
      expect(confirm).not.toHaveBeenCalled();
      expect(rack.slots().map((x) => x.kind)).toEqual(['delay']);
      vi.unstubAllGlobals();
    });

    it("après changement d'utilisateur, le preset lié du nouvel utilisateur s'applique à la piste en cours", async () => {
      await store.put('presets', preset({ id: 'a', ownerId: 'u1', name: 'L1', trackId: 't1', settings: linked }));
      await store.put('presets', preset({ id: 'b', ownerId: 'u2', name: 'L2', trackId: 't1', settings: settings({ playbackRate: 1.3 }) }));
      currentTrack.set(track('t1'));
      const s = setup();
      await settle();
      expect(s.lastAutoApplied()).toBe('L1');
      currentUser.set(user('u2'));
      await settle();
      expect(s.lastAutoApplied()).toBe('L2');
      expect(player.setPlaybackRate).toHaveBeenLastCalledWith(1.3);
    });
  });

  describe('indisponibilité', () => {
    it("available est faux avec le dépôt IndexedDB par défaut quand indexedDB n'existe pas ; aucun chargement", async () => {
      const hadIdb = 'indexedDB' in globalThis;
      const prev = (globalThis as Record<string, unknown>)['indexedDB'];
      delete (globalThis as Record<string, unknown>)['indexedDB'];
      try {
        TestBed.configureTestingModule({
          providers: [
            { provide: AuthService, useValue: { currentUser } },
            { provide: PlayerService, useValue: player },
            { provide: EqualizerService, useValue: eq },
            { provide: EffectsRackService, useValue: rack },
          ],
        });
        const s = TestBed.inject(UserPresetService);
        await settle();
        expect(s.available).toBe(false);
        expect(s.loading()).toBe(false);
        expect(s.error()).toBeNull();
        await expect(s.save('X', false)).rejects.toThrow(/IndexedDB n'est pas disponible/);
      } finally {
        if (hadIdb) (globalThis as Record<string, unknown>)['indexedDB'] = prev;
      }
    });
  });
});
