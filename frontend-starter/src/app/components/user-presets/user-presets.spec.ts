import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { UserPresetsComponent } from './user-presets';
import { UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { PresetSettings, UserPreset } from '../../shared/audio/user-presets/user-preset';
import { RECORD_STORE } from '../../shared/storage/record-store';
import { InMemoryRecordStore } from '../../shared/testing/in-memory-record-store';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { User } from '../../shared/models/user.model';
import { Track } from '../../shared/models/track.model';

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
  createdAt: '2026-03-04T10:20:00.000Z',
  updatedAt: '2026-03-04T10:20:00.000Z',
  trackId: null,
  trackTitle: null,
  settings: settings(),
  ...over,
});
const track = (id: string, title: string): Track => ({ id, title, originalName: 'x.mp3', mimeType: 'audio/mpeg', size: 1, createdAt: '' });
const flush = () => new Promise<void>((r) => setTimeout(r, 0));

type Slot = { uid: string; kind: string; enabled: boolean; mix: number; params: Record<string, number> };

describe('UserPresetsComponent (« Mes réglages »)', () => {
  let store: InMemoryRecordStore;
  let fixture: ComponentFixture<UserPresetsComponent>;
  let el: HTMLElement;
  let currentUser: ReturnType<typeof signal<User | null>>;
  let currentTrack: ReturnType<typeof signal<Track | null>>;
  let slots: ReturnType<typeof signal<readonly Slot[]>>;
  let replaceAll: ReturnType<typeof vi.fn>;
  let confirmSpy: ReturnType<typeof vi.fn>;
  let providers: unknown[];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    await flush();
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const create = async () => {
    TestBed.configureTestingModule({ imports: [UserPresetsComponent], providers: providers as never[] });
    fixture = TestBed.createComponent(UserPresetsComponent);
    el = fixture.nativeElement;
    await render();
  };
  const button = (text: string, root: ParentNode = el) =>
    Array.from(root.querySelectorAll('button')).find((b) => b.textContent!.trim() === text) as HTMLButtonElement | undefined;
  const byLabel = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
  const nameInput = () => el.querySelector('form.save input[name="name"]') as HTMLInputElement;
  const type = async (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await render();
  };
  const submit = async (form: HTMLFormElement) => {
    form.dispatchEvent(new Event('submit', { cancelable: true }));
    await render();
  };
  const items = () => Array.from(el.querySelectorAll('li.item')) as HTMLElement[];
  const status = () => el.querySelector('[role="status"]') as HTMLElement;
  const alert = () => el.querySelector('[role="alert"]') as HTMLElement | null;
  const live = () => el.querySelector('[aria-live="polite"]') as HTMLElement;

  beforeEach(() => {
    localStorage.clear();
    store = new InMemoryRecordStore();
    currentUser = signal<User | null>({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '' });
    currentTrack = signal<Track | null>(null);
    slots = signal<readonly Slot[]>([]);
    replaceAll = vi.fn((defs: Omit<Slot, 'uid'>[]) => slots.set(defs.map((d, i) => ({ uid: `s${i}`, ...d }))));
    confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    const playbackRate = signal(1);
    const preservePitch = signal(true);
    const gains = signal<readonly number[]>([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const enabled = signal(true);
    providers = [
      { provide: RECORD_STORE, useValue: store },
      { provide: AuthService, useValue: { currentUser } },
      {
        provide: PlayerService,
        useValue: {
          currentTrack,
          playbackRate,
          preservePitch,
          setPlaybackRate: vi.fn((r: number) => playbackRate.set(r)),
          setPreservePitch: vi.fn((b: boolean) => preservePitch.set(b)),
        },
      },
      {
        provide: EqualizerService,
        useValue: { gains, enabled, setGains: vi.fn((g: number[]) => gains.set(g)), setEnabled: vi.fn((b: boolean) => enabled.set(b)) },
      },
      { provide: EffectsRackService, useValue: { slots, replaceAll } },
    ];
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('formulaire', () => {
    it('titre, champ Nom (label, required, maxlength 60) et bouton Enregistrer désactivé si vide', async () => {
      await create();
      expect(el.querySelector('h2')!.textContent!.trim()).toBe('Mes réglages');
      const input = nameInput();
      expect(input.closest('label')!.textContent).toContain('Nom');
      expect(input.required).toBe(true);
      expect(input.getAttribute('maxlength')).toBe('60');
      const save = button('Enregistrer')!;
      expect(save.type).toBe('submit');
      expect(save.disabled).toBe(true);
      await type(input, '   ');
      expect(save.disabled).toBe(true);
      await type(input, 'Soirée');
      expect(save.disabled).toBe(false);
    });

    it('case « Lier à : <titre> » seulement s\'il y a une piste en cours', async () => {
      await create();
      expect(el.querySelector('input[name="link"]')).toBeNull();
      currentTrack.set(track('t1', 'Ma chanson'));
      await render();
      const box = el.querySelector('input[name="link"]') as HTMLInputElement;
      expect(box).not.toBeNull();
      expect(box.closest('label')!.textContent!.trim()).toBe('Lier à : Ma chanson');
    });

    it('enregistre (avec lien), affiche un message role=status, vide le champ', async () => {
      currentTrack.set(track('t1', 'Ma chanson'));
      await create();
      await type(nameInput(), 'Soirée');
      const box = el.querySelector('input[name="link"]') as HTMLInputElement;
      box.checked = true;
      box.dispatchEvent(new Event('change'));
      await submit(el.querySelector('form.save') as HTMLFormElement);
      expect(status().textContent!.trim()).toBe('Réglages « Soirée » enregistrés.');
      expect(nameInput().value).toBe('');
      const stored = await store.getAllByOwner<UserPreset>('presets', 'u1');
      expect(stored).toHaveLength(1);
      expect(stored[0].trackId).toBe('t1');
      expect(items()).toHaveLength(1);
      expect(items()[0].textContent).toContain('Lié à Ma chanson');
    });

    it("échec d'enregistrement → message role=alert", async () => {
      await create();
      vi.spyOn(store, 'put').mockRejectedValueOnce(new Error('Erreur de la base de données : quota'));
      await type(nameInput(), 'X');
      await submit(el.querySelector('form.save') as HTMLFormElement);
      expect(alert()!.textContent!.trim()).toBe('Erreur de la base de données : quota');
      expect(status().textContent!.trim()).toBe('');
    });
  });

  describe('liste', () => {
    it('état vide', async () => {
      await create();
      expect(el.textContent).toContain("Aucun réglage enregistré pour l'instant.");
      expect(el.querySelector('ul.list')).toBeNull();
    });

    it('« Chargement… » pendant le chargement', async () => {
      let release!: () => void;
      vi.spyOn(store, 'getAllByOwner').mockImplementation(() => new Promise((r) => (release = () => r([]))));
      TestBed.configureTestingModule({ imports: [UserPresetsComponent], providers: providers as never[] });
      fixture = TestBed.createComponent(UserPresetsComponent);
      el = fixture.nativeElement;
      fixture.detectChanges();
      expect(el.textContent).toContain('Chargement…');
      release();
      await render();
      expect(el.textContent).not.toContain('Chargement…');
    });

    it('affiche nom, date française et « Lié à <titre> », triés', async () => {
      await store.put('presets', preset({ name: 'Zulu' }));
      await store.put('presets', preset({ name: 'alpha', trackId: 't', trackTitle: 'Chanson T' }));
      await create();
      const names = items().map((li) => li.querySelector('.title')!.textContent!.trim());
      expect(names).toEqual(['alpha', 'Zulu']);
      expect(items()[0].textContent).toContain('Lié à Chanson T');
      expect(items()[1].textContent).not.toContain('Lié à');
      const expected = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date('2026-03-04T10:20:00.000Z'));
      expect(items()[0].textContent).toContain(`Mis à jour le ${expected}`);
      expect(expected).toMatch(/mars/);
      for (const action of ['Appliquer', 'Renommer', 'Exporter', 'Supprimer']) {
        expect(byLabel(`${action} alpha`)).not.toBeNull();
      }
    });

    it("un nom contenant du HTML n'est jamais interprété", async () => {
      await store.put('presets', preset({ name: '<img src=x onerror="window.__pwn=1"><b>gras</b>', trackTitle: '<i>t</i>', trackId: 't' }));
      await create();
      expect(el.querySelector('li img, li b, li i')).toBeNull();
      expect(items()[0].querySelector('.title')!.textContent).toBe('<img src=x onerror="window.__pwn=1"><b>gras</b>');
      expect((window as unknown as Record<string, unknown>)['__pwn']).toBeUndefined();
    });
  });

  describe('Appliquer', () => {
    beforeEach(async () => {
      await store.put('presets', preset({ id: 'a', name: 'A', settings: settings({ rack: [{ kind: 'delay', enabled: true, mix: 0.3, params: { time: 0.35, feedback: 0.4, tone: 4000 } }] }) }));
    });

    it('sans pédale : applique sans confirmation et annonce', async () => {
      await create();
      byLabel('Appliquer A')!.click();
      await render();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(replaceAll).toHaveBeenCalledTimes(1);
      expect(live().textContent!.trim()).toBe('Réglages « A » appliqués');
    });

    it('avec des pédales : confirmation ; annulation → rien', async () => {
      slots.set([
        { uid: 'x', kind: 'flanger', enabled: true, mix: 0.5, params: {} },
        { uid: 'y', kind: 'chorus', enabled: true, mix: 0.5, params: {} },
      ]);
      await create();
      confirmSpy.mockReturnValueOnce(false);
      byLabel('Appliquer A')!.click();
      await render();
      expect(confirmSpy).toHaveBeenCalledWith('Remplacer les 2 pédales actuelles par les réglages « A » ?');
      expect(replaceAll).not.toHaveBeenCalled();
      expect(live().textContent!.trim()).toBe('');
      byLabel('Appliquer A')!.click();
      await render();
      expect(replaceAll).toHaveBeenCalledTimes(1);
    });

    it('une seule pédale : libellé au singulier', async () => {
      slots.set([{ uid: 'x', kind: 'flanger', enabled: true, mix: 0.5, params: {} }]);
      await create();
      byLabel('Appliquer A')!.click();
      expect(confirmSpy).toHaveBeenCalledWith('Remplacer la pédale actuelle par les réglages « A » ?');
    });
  });

  describe('Renommer', () => {
    beforeEach(async () => {
      await store.put('presets', preset({ id: 'a', name: 'A' }));
      await store.put('presets', preset({ id: 'b', name: 'B' }));
    });

    const editInput = () => el.querySelector('li.item form input[type="text"]') as HTMLInputElement | null;

    it('passe en édition en place (Valider / Annuler, champ prérempli et étiqueté)', async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      const input = editInput()!;
      expect(input.value).toBe('A');
      expect(input.required).toBe(true);
      expect(input.getAttribute('maxlength')).toBe('60');
      expect(input.closest('label')!.textContent).toContain('Nouveau nom de « A »');
      expect(button('Valider')).toBeDefined();
      expect(button('Annuler')).toBeDefined();
    });

    it('Valider renomme et affiche un message', async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      await type(editInput()!, 'Zèbre');
      await submit(editInput()!.form!);
      expect(editInput()).toBeNull();
      expect(items().map((li) => li.querySelector('.title')!.textContent!.trim())).toEqual(['B', 'Zèbre']);
      expect(status().textContent!.trim()).toBe('Réglage renommé en « Zèbre ».');
    });

    it('nom déjà pris → alerte, reste en édition', async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      await type(editInput()!, 'b');
      await submit(editInput()!.form!);
      expect(alert()!.textContent!.trim()).toBe('Un réglage nommé « b » existe déjà.');
      expect(editInput()).not.toBeNull();
    });

    it('Annuler et Échap annulent', async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      button('Annuler')!.click();
      await render();
      expect(editInput()).toBeNull();
      byLabel('Renommer A')!.click();
      await render();
      editInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(editInput()).toBeNull();
      expect((await store.get<UserPreset>('presets', 'a'))!.name).toBe('A');
    });

    it('accessibilité : : le focus va dans le champ quand on passe en édition', async () => {
      await create();
      byLabel('Renommer A')!.focus();
      byLabel('Renommer A')!.click();
      await render();
      expect(document.activeElement).toBe(editInput());
    });

    it('accessibilité : : après Annuler / Échap, le focus revient sur le bouton Renommer', async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      editInput()!.focus();
      expect(document.activeElement).toBe(editInput());
      editInput()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await render();
      expect(document.activeElement).toBe(byLabel('Renommer A'));
    });

    it("non-régression : l'erreur « nom déjà pris » reste affichée après Annuler", async () => {
      await create();
      byLabel('Renommer A')!.click();
      await render();
      await type(editInput()!, 'B');
      await submit(editInput()!.form!);
      expect(alert()).not.toBeNull();
      button('Annuler')!.click();
      await render();
      byLabel('Appliquer B')!.click();
      await render();
      expect(alert()).toBeNull();
    });
  });

  describe('Exporter', () => {
    it('crée un Blob JSON, télécharge via un lien temporaire nommé <nom>.sillon.json et révoque l\'URL', async () => {
      vi.useFakeTimers({ toFake: ['setTimeout'] });
      try {
        await store.put('presets', preset({ id: 'a', name: 'Mix: a/b\\c*?"<>|d' }));
        const create$ = vi.fn((_b: Blob) => 'blob:fake');
        const revoke = vi.fn();
        vi.stubGlobal('URL', Object.assign(Object.create(URL), { createObjectURL: create$, revokeObjectURL: revoke }));
        let clicked: HTMLAnchorElement | null = null;
        let inDom = false;
        vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
          clicked = this;
          inDom = document.body.contains(this);
        });
        TestBed.configureTestingModule({ imports: [UserPresetsComponent], providers: providers as never[] });
        fixture = TestBed.createComponent(UserPresetsComponent);
        el = fixture.nativeElement;
        fixture.detectChanges();
        await vi.runAllTimersAsync();
        fixture.detectChanges();
        (el.querySelector('button[aria-label^="Exporter"]') as HTMLButtonElement).click();
        expect(create$).toHaveBeenCalledTimes(1);
        const blob = create$.mock.calls[0][0];
        expect(blob.type).toBe('application/json');
        const data = JSON.parse(await blob.text());
        expect(data.format).toBe('sillon-preset');
        expect(data.name).toBe('Mix: a/b\\c*?"<>|d');
        expect(clicked).not.toBeNull();
        expect(clicked!.download).toBe('Mix_ a_b_c_d.sillon.json');
        expect(clicked!.getAttribute('href')).toBe('blob:fake');
        expect(inDom).toBe(true);
        expect(document.body.contains(clicked!)).toBe(false);
        vi.runAllTimers();
        expect(revoke).toHaveBeenCalledWith('blob:fake');
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('Supprimer', () => {
    beforeEach(async () => {
      await store.put('presets', preset({ id: 'a', name: 'A' }));
      await store.put('presets', preset({ id: 'b', name: 'B' }));
    });

    it('demande confirmation ; annulation → rien', async () => {
      await create();
      confirmSpy.mockReturnValueOnce(false);
      byLabel('Supprimer A')!.click();
      await render();
      expect(confirmSpy).toHaveBeenCalledWith('Supprimer définitivement les réglages « A » ?');
      expect(items()).toHaveLength(2);
      expect(await store.get('presets', 'a')).toBeDefined();
    });

    it('confirmation → supprime et affiche un message', async () => {
      await create();
      byLabel('Supprimer A')!.click();
      await render();
      expect(items()).toHaveLength(1);
      expect(await store.get('presets', 'a')).toBeUndefined();
      expect(status().textContent!.trim()).toBe('Réglages « A » supprimés.');
    });

    it('accessibilité : : après suppression, le focus ne retombe pas sur <body>', async () => {
      await create();
      const btn = byLabel('Supprimer A')!;
      btn.focus();
      expect(document.activeElement).toBe(btn);
      btn.click();
      await render();
      expect(document.activeElement).not.toBe(document.body);
      expect(el.contains(document.activeElement)).toBe(true);
    });
  });

  describe('Importer', () => {
    const importInput = () => el.querySelector('input[type="file"]') as HTMLInputElement;
    const choose = async (content: string) => {
      const input = importInput();
      const file = new File([content], 'p.sillon.json', { type: 'application/json' });
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
      await render();
      await render();
    };

    it('champ fichier étiqueté « Importer un fichier », accepte le JSON', async () => {
      await create();
      const input = importInput();
      expect(input.id).toBeTruthy();
      expect(el.querySelector(`label[for="${input.id}"]`)!.textContent!.trim()).toBe('Importer un fichier');
      expect(input.getAttribute('accept')).toContain('json');
    });

    it('importe un fichier valide et affiche le résultat', async () => {
      await create();
      await choose(JSON.stringify({ format: 'sillon-preset', version: 1, name: 'Du fichier', settings: settings() }));
      expect(status().textContent!.trim()).toBe('Réglages « Du fichier » importés.');
      expect(items().map((li) => li.querySelector('.title')!.textContent!.trim())).toEqual(['Du fichier']);
    });

    it('fichier invalide → message role=alert', async () => {
      await create();
      await choose('{oups');
      expect(alert()!.textContent!.trim()).toBe("Le fichier n'est pas un JSON valide.");
      expect(items()).toHaveLength(0);
    });
  });

  describe('application automatique', () => {
    it('case « Appliquer automatiquement… » reflète et modifie le réglage persisté', async () => {
      await create();
      const label = Array.from(el.querySelectorAll('label')).find((l) => l.textContent!.includes('Appliquer automatiquement'))!;
      const box = label.querySelector('input[type="checkbox"]') as HTMLInputElement;
      expect(box.checked).toBe(true);
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      await render();
      expect(TestBed.inject(UserPresetService).autoApply()).toBe(false);
      expect(localStorage.getItem('gpc_preset_auto')).toBe('false');
    });

    it('annonce (aria-live) le preset appliqué automatiquement', async () => {
      await store.put('presets', preset({ id: 'a', name: 'Pour T1', trackId: 't1' }));
      await create();
      currentTrack.set(track('t1', 'T1'));
      await render();
      expect(replaceAll).toHaveBeenCalledTimes(1);
      expect(live().textContent!.trim()).toBe('Réglages « Pour T1 » appliqués pour ce morceau');
    });
  });

  describe('IndexedDB indisponible', () => {
    it('message, formulaire et import désactivés', async () => {
      const hadIdb = 'indexedDB' in globalThis;
      const prev = (globalThis as Record<string, unknown>)['indexedDB'];
      delete (globalThis as Record<string, unknown>)['indexedDB'];
      try {
        providers = providers.filter((p) => (p as { provide: unknown }).provide !== RECORD_STORE);
        await create();
        expect(el.textContent).toContain("La sauvegarde des réglages n'est pas disponible dans ce navigateur.");
        expect((el.querySelector('form.save fieldset') as HTMLFieldSetElement).disabled).toBe(true);
        expect((el.querySelector('input[type="file"]') as HTMLInputElement).disabled).toBe(true);
        expect(button('Enregistrer')!.disabled).toBe(true);
        expect(alert()).toBeNull();
      } finally {
        if (hadIdb) (globalThis as Record<string, unknown>)['indexedDB'] = prev;
      }
    });
  });
});
