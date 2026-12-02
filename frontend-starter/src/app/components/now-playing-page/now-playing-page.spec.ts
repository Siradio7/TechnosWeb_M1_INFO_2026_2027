import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, computed, signal } from '@angular/core';
import { Location } from '@angular/common';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { NowPlayingPageComponent } from './now-playing-page';
import { PlayerService } from '../../shared/services/player.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { VisualizerComponent } from '../visualizer/visualizer';
import { MilkdropComponent } from '../milkdrop/milkdrop';
import { WaveformService } from '../../shared/audio/waveform/waveform.service';
import { Track } from '../../shared/models/track.model';
import { routes } from '../../routes';
import { authGuard } from '../../shared/guards/auth.guard';
import { BreakpointService } from '../../shared/services/breakpoint.service';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { FxPanelService } from '../../shared/services/fx-panel.service';

@Component({ template: '<p class="lib">lib</p>' })
class DummyPageComponent {}

const mk = (id: string, title: string, originalName = `${id}.mp3`, mimeType = 'audio/mpeg'): Track => ({
  id,
  title,
  originalName,
  mimeType,
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
});
const FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

describe('NowPlayingPageComponent', () => {
  let fixture: ComponentFixture<NowPlayingPageComponent>;
  let el: HTMLElement;
  let queue: ReturnType<typeof signal<readonly Track[]>>;
  let currentIndex: ReturnType<typeof signal<number>>;
  let player: Record<string, unknown> & { playTrack: ReturnType<typeof vi.fn> };
  let equalizer: {
    enabled: ReturnType<typeof signal<boolean>>;
    gains: ReturnType<typeof signal<readonly number[]>>;
    preset: ReturnType<typeof signal<string>>;
  };
  let rack: { slots: ReturnType<typeof signal<readonly RackSlot[]>> };

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const collapseBtn = () =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Réduire')) as HTMLButtonElement;
  const modeBtn = (label: string) =>
    Array.from(el.querySelectorAll('[role="group"][aria-label="Type de visuel"] button')).find(
      (b) => b.textContent!.trim() === label,
    ) as HTMLButtonElement;
  const tags = () => Array.from(el.querySelectorAll('ul.tags li')).map((li) => li.textContent!.trim());

  beforeEach(() => {
    localStorage.clear();
    queue = signal<readonly Track[]>([]);
    currentIndex = signal(-1);
    player = {
      queue,
      currentIndex,
      currentTrack: computed(() => queue()[currentIndex()] ?? null),
      isPlaying: signal(false),
      playbackRate: signal(1),
      playTrack: vi.fn(),
      currentTime: signal(0),
      duration: signal(0),
      currentBlob: signal<Blob | null>(null),
      seek: vi.fn(),
      crossfading: signal(false),
    };
    equalizer = { enabled: signal(true), gains: signal<readonly number[]>(FLAT), preset: signal('flat') };
    rack = { slots: signal<readonly RackSlot[]>([]) };
    TestBed.configureTestingModule({
      imports: [NowPlayingPageComponent],
      providers: [
        provideRouter([{ path: 'tracks', component: DummyPageComponent }]),
        { provide: PlayerService, useValue: player },
        { provide: EqualizerService, useValue: equalizer },
        { provide: EffectsRackService, useValue: rack },
        {
          provide: WaveformService,
          useValue: { peaks: signal<Float32Array | null>(null), loading: signal(false), error: signal<string | null>(null) },
        },
      ],
    });
    fixture = TestBed.createComponent(NowPlayingPageComponent);
    el = fixture.nativeElement;
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('route now-playing protégée par authGuard', () => {
    const r = routes.find((x) => x.path === 'now-playing');
    expect(r).toBeDefined();
    expect(r!.component).toBe(NowPlayingPageComponent);
    expect(r!.canActivate).toContain(authGuard);
  });

  it('sans piste : « Rien en cours de lecture. », bouton Réduire présent, pas de visualiseur', async () => {
    await render();
    expect(el.textContent).toContain('Rien en cours de lecture.');
    expect(collapseBtn()).toBeDefined();
    expect(el.querySelector('h1')).toBeNull();
    expect(el.querySelector('app-visualizer')).toBeNull();
  });

  describe('avec une piste', () => {
    beforeEach(async () => {
      queue.set([mk('a', 'Blues en La', 'blues.flac', 'audio/flac'), mk('b', 'Valse', 'valse', 'audio/ogg'), mk('c', 'Rock')]);
      currentIndex.set(0);
      await render();
    });

    it('titre h1 et ligne fichier · format', () => {
      expect(el.querySelector('h1')!.textContent!.trim()).toBe('Blues en La');
      expect(el.querySelector('.file')!.textContent!.trim()).toBe('blues.flac · FLAC');
      expect(el.textContent).not.toContain('Rien en cours de lecture.');
    });

    it('F14 : app-waveform présente entre l’en-tête et la section « Visuels »', () => {
      const wf = el.querySelector('app-waveform');
      expect(wf).not.toBeNull();
      const hero = el.querySelector('.hero')!;
      const visuals = el.querySelector('section.visuals')!;
      expect(hero.compareDocumentPosition(wf!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(wf!.compareDocumentPosition(visuals) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(visuals.querySelector('#visuals-title')!.textContent).toContain('Visuels');
      expect(wf!.querySelector('[role="slider"]')).not.toBeNull();
    });

    it('format déduit du MIME sans extension', async () => {
      currentIndex.set(1);
      await render();
      expect(el.querySelector('.file')!.textContent!.trim()).toBe('valse · OGG');
    });

    it('le titre suit le changement de piste', async () => {
      currentIndex.set(2);
      await render();
      expect(el.querySelector('h1')!.textContent!.trim()).toBe('Rock');
    });

    it('visualiseur classique avec height 220', async () => {
      modeBtn('Classique').click();
      await render();
      const vis = fixture.debugElement.query(By.directive(VisualizerComponent));
      expect(vis).not.toBeNull();
      expect((vis.componentInstance as VisualizerComponent).height()).toBe(220);
      expect((el.querySelector('app-visualizer canvas') as HTMLCanvasElement).style.height).toBe('220px');
    });

    it('file d’attente ordonnée, piste en cours aria-current="true"', async () => {
      const items = () => Array.from(el.querySelectorAll('ol.queue li')) as HTMLLIElement[];
      expect(items().map((li) => li.querySelector('.qtitle')!.textContent!.trim())).toEqual(['Blues en La', 'Valse', 'Rock']);
      expect(items().map((li) => li.getAttribute('aria-current'))).toEqual(['true', null, null]);
      currentIndex.set(2);
      await render();
      expect(items().map((li) => li.getAttribute('aria-current'))).toEqual([null, null, 'true']);
    });

    it('boutons « Lire <titre> » → player.playTrack(piste) sans modifier la file', () => {
      const b = el.querySelector('button[aria-label="Lire Valse"]') as HTMLButtonElement;
      expect(b).not.toBeNull();
      b.click();
      expect(player.playTrack).toHaveBeenCalledTimes(1);
      expect(player.playTrack).toHaveBeenCalledWith(queue()[1]);
      expect(queue().map((t) => t.id)).toEqual(['a', 'b', 'c']);
    });

    it('étiquettes : aucune si égaliseur plat et aucun slot actif', () => {
      expect(tags()).toEqual([]);
      expect(el.querySelector('ul.tags')).toBeNull();
    });

    it('étiquettes : égaliseur actif non plat + nom de chaque slot actif, dans l’ordre', async () => {
      equalizer.gains.set([6, 5, 4, 2, 0, 0, 0, 0, 0, 0]);
      equalizer.preset.set('bass');
      rack.slots.set([
        { uid: '1', kind: 'reverb', enabled: true, mix: 0.3, params: {} },
        { uid: '2', kind: 'delay', enabled: false, mix: 0.3, params: {} },
        { uid: '3', kind: 'chorus', enabled: true, mix: 0.3, params: {} },
      ]);
      await render();
      expect(tags().length).toBe(3);
      expect(tags()[0]).toContain('Basses +');
      expect(tags().slice(1)).toEqual(['Réverbération', 'Chorus']);
    });

    it('étiquettes : égaliseur désactivé non compté ; preset personnalisé', async () => {
      equalizer.gains.set([1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
      equalizer.preset.set('custom');
      await render();
      expect(tags().length).toBe(1);
      expect(tags()[0]).toContain('Personnalisé');
      equalizer.enabled.set(false);
      await render();
      expect(tags()).toEqual([]);
    });

    it('F10 : étiquette « Vitesse ×0,85 » en tête quand la vitesse ≠ 1', async () => {
      const rate = player['playbackRate'] as ReturnType<typeof signal<number>>;
      rate.set(0.85);
      await render();
      expect(tags()).toEqual(['Vitesse ×0,85']);
      equalizer.gains.set([6, 5, 4, 2, 0, 0, 0, 0, 0, 0]);
      equalizer.preset.set('bass');
      rack.slots.set([{ uid: '1', kind: 'reverb', enabled: true, mix: 0.3, params: {} }]);
      rate.set(1.25);
      await render();
      expect(tags()[0]).toBe('Vitesse ×1,25');
      expect(tags().length).toBe(3);
    });

    it('F15 : « Fondu en cours… » (aria-live polite) affiché seulement pendant un fondu', async () => {
      const status = () => el.querySelector('.crossfade-status') as HTMLElement;
      const crossfading = player['crossfading'] as ReturnType<typeof signal<boolean>>;
      expect(status()).not.toBeNull();
      expect(status().getAttribute('aria-live')).toBe('polite');
      expect(status().textContent!.trim()).toBe('');
      expect(el.textContent).not.toContain('Fondu en cours');
      crossfading.set(true);
      await render();
      expect(status().textContent!.trim()).toBe('Fondu en cours…');
      crossfading.set(false);
      await render();
      expect(status().textContent!.trim()).toBe('');
    });

    it('F10 : pas d’étiquette de vitesse à ×1', async () => {
      const rate = player['playbackRate'] as ReturnType<typeof signal<number>>;
      rate.set(0.5);
      await render();
      expect(tags()).toEqual(['Vitesse ×0,5']);
      rate.set(1);
      await render();
      expect(tags()).toEqual([]);
      expect(el.textContent).not.toContain('Vitesse');
    });
  });

  describe('type de visuel', () => {
    const withTrack = async () => {
      queue.set([mk('a', 'Blues en La')]);
      currentIndex.set(0);
      await render();
    };
    const recreate = async () => {
      fixture.destroy();
      fixture = TestBed.createComponent(NowPlayingPageComponent);
      el = fixture.nativeElement;
      await render();
    };

    it('groupe « Type de visuel » avec MilkDrop / Classique (type button), MilkDrop par défaut', async () => {
      await withTrack();
      const group = el.querySelector('[role="group"][aria-label="Type de visuel"]');
      expect(group).not.toBeNull();
      expect(modeBtn('MilkDrop').type).toBe('button');
      expect(modeBtn('Classique').type).toBe('button');
      expect(modeBtn('MilkDrop').getAttribute('aria-pressed')).toBe('true');
      expect(modeBtn('Classique').getAttribute('aria-pressed')).toBe('false');
      expect(fixture.componentInstance.visualMode()).toBe('milkdrop');
      const md = fixture.debugElement.query(By.directive(MilkdropComponent));
      expect(md).not.toBeNull();
      expect((md.componentInstance as MilkdropComponent).height()).toBe(360);
      expect(el.querySelector('app-visualizer')).toBeNull();
    });

    it('happy-dom sans WebGL2 : MilkDrop affiche son message sans planter la page', async () => {
      await withTrack();
      expect(el.textContent).toContain('ne prend pas en charge WebGL2');
      expect(el.querySelector('h1')!.textContent!.trim()).toBe('Blues en La');
    });

    it('bascule Classique ↔ MilkDrop, aria-pressed et localStorage mis à jour', async () => {
      await withTrack();
      modeBtn('Classique').click();
      await render();
      expect(modeBtn('Classique').getAttribute('aria-pressed')).toBe('true');
      expect(modeBtn('MilkDrop').getAttribute('aria-pressed')).toBe('false');
      expect(el.querySelector('app-milkdrop')).toBeNull();
      expect(el.querySelector('app-visualizer')).not.toBeNull();
      expect(localStorage.getItem('gpc_visual_mode')).toBe('classic');
      modeBtn('MilkDrop').click();
      await render();
      expect(el.querySelector('app-milkdrop')).not.toBeNull();
      expect(el.querySelector('app-visualizer')).toBeNull();
      expect(localStorage.getItem('gpc_visual_mode')).toBe('milkdrop');
    });

    it('le passage à Classique détruit le composant MilkDrop (écouteurs retirés)', async () => {
      await withTrack();
      const rm = vi.spyOn(document, 'removeEventListener');
      modeBtn('Classique').click();
      await render();
      expect(rm).toHaveBeenCalledWith('fullscreenchange', expect.any(Function));
    });

    it('choix relu depuis localStorage à l’ouverture', async () => {
      localStorage.setItem('gpc_visual_mode', 'classic');
      await recreate();
      await withTrack();
      expect(fixture.componentInstance.visualMode()).toBe('classic');
      expect(el.querySelector('app-visualizer')).not.toBeNull();
      expect(modeBtn('Classique').getAttribute('aria-pressed')).toBe('true');
    });

    it('valeur inconnue en localStorage → MilkDrop', async () => {
      localStorage.setItem('gpc_visual_mode', 'n’importe quoi');
      await recreate();
      expect(fixture.componentInstance.visualMode()).toBe('milkdrop');
    });

    it('localStorage qui lève (lecture et écriture) : toléré, MilkDrop par défaut, bascule en mémoire', async () => {
      const get = vi.fn(() => {
        throw new Error('SecurityError');
      });
      const set = vi.fn(() => {
        throw new Error('QuotaExceededError');
      });
      vi.stubGlobal('localStorage', { getItem: get, setItem: set, clear: vi.fn() });
      await recreate();
      await withTrack();
      expect(fixture.componentInstance.visualMode()).toBe('milkdrop');
      expect(() => modeBtn('Classique').click()).not.toThrow();
      await render();
      expect(set).toHaveBeenCalled();
      expect(fixture.componentInstance.visualMode()).toBe('classic');
      expect(el.querySelector('app-visualizer')).not.toBeNull();
      expect(get).toHaveBeenCalled();
    });
  });

  describe('Réduire', () => {
    it('revient en arrière s’il y a un historique', async () => {
      await render();
      const location = TestBed.inject(Location);
      vi.spyOn(location, 'getState').mockReturnValue({ navigationId: 3 });
      const back = vi.spyOn(location, 'back').mockImplementation(() => undefined);
      const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl');
      collapseBtn().click();
      expect(back).toHaveBeenCalledTimes(1);
      expect(nav).not.toHaveBeenCalled();
    });

    it('sinon navigue vers /tracks', async () => {
      await render();
      const location = TestBed.inject(Location);
      vi.spyOn(location, 'getState').mockReturnValue({ navigationId: 1 });
      const back = vi.spyOn(location, 'back');
      const router = TestBed.inject(Router);
      collapseBtn().click();
      await fixture.whenStable();
      expect(back).not.toHaveBeenCalled();
      expect(router.url).toBe('/tracks');
    });

    it('état d’historique absent → /tracks', async () => {
      await render();
      const location = TestBed.inject(Location);
      vi.spyOn(location, 'getState').mockReturnValue(null);
      const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      collapseBtn().click();
      expect(nav).toHaveBeenCalledWith('/tracks');
    });
  });
});


/* ------------------------------------------------------------------ */
/* UX2 — vue « En cours » mobile : onglets Pochette / Visuels / File   */
/* ------------------------------------------------------------------ */

describe('NowPlayingPageComponent (UX2 mobile)', () => {
  let fixture: ComponentFixture<NowPlayingPageComponent>;
  let el: HTMLElement;
  let isMobile: ReturnType<typeof signal<boolean>>;
  let queue: ReturnType<typeof signal<readonly Track[]>>;
  let currentIndex: ReturnType<typeof signal<number>>;
  let player: Record<string, ReturnType<typeof vi.fn> | ReturnType<typeof signal<unknown>> | unknown>;
  let fns: Record<'togglePlay' | 'previous' | 'next' | 'toggleShuffle' | 'cycleRepeat' | 'playTrack', ReturnType<typeof vi.fn>>;
  let repeat: ReturnType<typeof signal<'off' | 'all' | 'one'>>;
  let hasNext: ReturnType<typeof signal<boolean>>;
  let isPlaying: ReturnType<typeof signal<boolean>>;
  let shuffle: ReturnType<typeof signal<boolean>>;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const tablist = () => el.querySelector('[role="tablist"]') as HTMLElement | null;
  const tabs = () => Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
  const tab = (label: string) => tabs().find((t) => t.textContent!.trim() === label)!;
  const panel = (t: HTMLElement) => document.getElementById(t.getAttribute('aria-controls')!) as HTMLElement;
  const key = (t: HTMLElement, k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    t.dispatchEvent(e);
    return e;
  };
  const byLabel = (l: string) => el.querySelector(`button[aria-label="${l}"]`) as HTMLButtonElement | null;

  const setup = async (opts: { mobile?: boolean; track?: boolean } = {}) => {
    localStorage.clear();
    isMobile = signal(opts.mobile ?? true);
    queue = signal<readonly Track[]>(opts.track === false ? [] : [mk('a', 'Blues en La', 'blues.flac'), mk('b', 'Valse'), mk('c', 'Rock')]);
    currentIndex = signal(opts.track === false ? -1 : 0);
    repeat = signal<'off' | 'all' | 'one'>('off');
    hasNext = signal(true);
    isPlaying = signal(false);
    shuffle = signal(false);
    fns = {
      togglePlay: vi.fn(),
      previous: vi.fn(),
      next: vi.fn(),
      toggleShuffle: vi.fn(),
      cycleRepeat: vi.fn(),
      playTrack: vi.fn(),
    };
    player = {
      queue,
      currentIndex,
      currentTrack: computed(() => queue()[currentIndex()] ?? null),
      isPlaying,
      playbackRate: signal(1),
      currentTime: signal(0),
      duration: signal(0),
      currentBlob: signal<Blob | null>(null),
      seek: vi.fn(),
      crossfading: signal(false),
      repeat,
      shuffle,
      hasNext,
      ...fns,
    };
    TestBed.configureTestingModule({
      imports: [NowPlayingPageComponent],
      providers: [
        provideRouter([{ path: 'tracks', component: DummyPageComponent }]),
        { provide: PlayerService, useValue: player },
        { provide: EqualizerService, useValue: { enabled: signal(true), gains: signal<readonly number[]>(FLAT), preset: signal('flat') } },
        { provide: EffectsRackService, useValue: { slots: signal<readonly RackSlot[]>([]) } },
        { provide: BreakpointService, useValue: { isMobile } },
        {
          provide: WaveformService,
          useValue: { peaks: signal<Float32Array | null>(null), loading: signal(false), error: signal<string | null>(null) },
        },
      ],
    });
    fixture = TestBed.createComponent(NowPlayingPageComponent);
    el = fixture.nativeElement;
    document.body.appendChild(el);
    await render();
  };

  afterEach(() => {
    el?.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('bureau : mise en page d’origine, pas d’onglets', async () => {
    await setup({ mobile: false });
    expect(tablist()).toBeNull();
    expect(el.querySelector('section.visuals')).not.toBeNull();
    expect(el.querySelector('#fx-toggle-mobile')).toBeNull();
  });

  it('mobile sans piste : message et lien vers la bibliothèque, pas d’onglets, bouton Réduire', async () => {
    await setup({ track: false });
    expect(el.textContent).toContain('Rien en cours de lecture.');
    expect(tablist()).toBeNull();
    expect(byLabel('Réduire')).not.toBeNull();
  });

  describe('onglets', () => {
    it('tablist libellé avec 3 onglets Pochette / Visuels / File (type button)', async () => {
      await setup();
      expect(tablist()!.getAttribute('aria-label')?.trim()).toBeTruthy();
      expect(tabs().map((t) => t.textContent!.trim())).toEqual(['Pochette', 'Visuels', 'File']);
      for (const t of tabs()) expect(t.getAttribute('type')).toBe('button');
      for (const t of tabs()) expect(tablist()!.contains(t)).toBe(true);
    });

    it('aria-controls pointe vers un tabpanel existant, qui renvoie à l’onglet par aria-labelledby', async () => {
      await setup();
      for (const t of tabs()) {
        const p = panel(t);
        expect(p, t.textContent!).not.toBeNull();
        expect(p.getAttribute('role')).toBe('tabpanel');
        expect(p.getAttribute('aria-labelledby')).toBe(t.id);
      }
    });

    it('état initial : Pochette sélectionnée, roving tabindex, seul son panneau visible', async () => {
      await setup();
      expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
      expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
      expect(tabs().map((t) => panel(t).hidden)).toEqual([false, true, true]);
      expect(panel(tab('Pochette')).querySelector('app-cover')).not.toBeNull();
    });

    it('clic sur un onglet : sélection, tabindex et panneau visible mis à jour', async () => {
      await setup();
      tab('File').click();
      await render();
      expect(tabs().map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true']);
      expect(tabs().map((t) => t.getAttribute('tabindex'))).toEqual(['-1', '-1', '0']);
      expect(tabs().map((t) => panel(t).hidden)).toEqual([true, true, false]);
      expect(panel(tab('File')).querySelectorAll('ol li').length).toBe(3);
    });

    it('flèche droite : onglet suivant sélectionné et focalisé, avec bouclage', async () => {
      await setup();
      tab('Pochette').focus();
      const e = key(tab('Pochette'), 'ArrowRight');
      await render();
      expect(e.defaultPrevented).toBe(true);
      expect(tab('Visuels').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('Visuels'));
      key(tab('Visuels'), 'ArrowRight');
      await render();
      key(tab('File'), 'ArrowRight');
      await render();
      expect(tab('Pochette').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('Pochette'));
    });

    it('flèche gauche : onglet précédent, avec bouclage', async () => {
      await setup();
      tab('Pochette').focus();
      key(tab('Pochette'), 'ArrowLeft');
      await render();
      expect(tab('File').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('File'));
      key(tab('File'), 'ArrowLeft');
      await render();
      expect(tab('Visuels').getAttribute('aria-selected')).toBe('true');
    });

    it('Début / Fin : premier / dernier onglet', async () => {
      await setup();
      key(tab('Pochette'), 'End');
      await render();
      expect(tab('File').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('File'));
      key(tab('File'), 'Home');
      await render();
      expect(tab('Pochette').getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tab('Pochette'));
    });

    it('autres touches (Tab, Entrée, flèche bas) ignorées, sans preventDefault', async () => {
      await setup();
      for (const k of ['Tab', 'Enter', 'ArrowDown', 'a']) {
        const e = key(tab('Pochette'), k);
        expect(e.defaultPrevented, k).toBe(false);
      }
      await render();
      expect(tab('Pochette').getAttribute('aria-selected')).toBe('true');
    });

    it('les identifiants d’onglets/panneaux sont uniques dans la page', async () => {
      await setup();
      const ids = [...tabs().map((t) => t.id), ...tabs().map((t) => t.getAttribute('aria-controls')!)];
      for (const id of ids) expect(el.querySelectorAll(`[id="${id}"]`).length, id).toBe(1);
    });

    it('non-régression (APG) : le panneau Pochette sans élément focalisable devrait porter tabindex="0"', async () => {
      await setup();
      const p = panel(tab('Pochette'));
      expect(p.querySelector('a, button, input, [tabindex]')).toBeNull();
      expect(p.getAttribute('tabindex')).toBe('0');
    });
  });

  describe('panneau Visuels', () => {
    it('MilkDrop non rendu tant que l’onglet Visuels n’est pas actif', async () => {
      await setup();
      expect(el.querySelector('app-milkdrop')).toBeNull();
      expect(el.querySelector('app-visualizer')).toBeNull();
    });

    it('rendu à l’activation, détruit en quittant l’onglet (pas de rendu en arrière-plan)', async () => {
      await setup();
      tab('Visuels').click();
      await render();
      expect(panel(tab('Visuels')).querySelector('app-milkdrop')).not.toBeNull();
      expect(panel(tab('Visuels')).querySelector('[role="group"][aria-label="Type de visuel"]')).not.toBeNull();
      tab('File').click();
      await render();
      expect(el.querySelector('app-milkdrop')).toBeNull();
    });

    it('bascule Classique dans l’onglet Visuels', async () => {
      await setup();
      tab('Visuels').click();
      await render();
      const classic = Array.from(el.querySelectorAll('[aria-label="Type de visuel"] button')).find(
        (b) => b.textContent!.trim() === 'Classique',
      ) as HTMLButtonElement;
      classic.click();
      await render();
      expect(el.querySelector('app-milkdrop')).toBeNull();
      expect(el.querySelector('app-visualizer')).not.toBeNull();
      expect(classic.getAttribute('aria-pressed')).toBe('true');
    });
  });

  describe('commandes', () => {
    it('titre h1 unique et ligne fichier', async () => {
      await setup();
      expect(el.querySelectorAll('h1').length).toBe(1);
      expect(el.querySelector('h1')!.textContent!.trim()).toBe('Blues en La');
    });

    it('mêmes aria-label que la barre de lecture et bons appels', async () => {
      await setup();
      byLabel('Piste précédente')!.click();
      byLabel('Lecture')!.click();
      byLabel('Piste suivante')!.click();
      byLabel('Aléatoire')!.click();
      byLabel('Répétition : désactivée')!.click();
      expect(fns.previous).toHaveBeenCalledTimes(1);
      expect(fns.togglePlay).toHaveBeenCalledTimes(1);
      expect(fns.next).toHaveBeenCalledTimes(1);
      expect(fns.toggleShuffle).toHaveBeenCalledTimes(1);
      expect(fns.cycleRepeat).toHaveBeenCalledTimes(1);
    });

    it('Lecture ↔ Pause, aria-pressed aléatoire/répétition, libellés de répétition', async () => {
      await setup();
      isPlaying.set(true);
      shuffle.set(true);
      repeat.set('all');
      await render();
      expect(byLabel('Pause')).not.toBeNull();
      expect(byLabel('Aléatoire')!.getAttribute('aria-pressed')).toBe('true');
      expect(byLabel('Répétition : toute la file')!.getAttribute('aria-pressed')).toBe('true');
      repeat.set('one');
      await render();
      expect(byLabel('Répétition : ce morceau')).not.toBeNull();
    });

    it('« Piste suivante » désactivé sans piste suivante', async () => {
      await setup();
      hasNext.set(false);
      await render();
      expect(byLabel('Piste suivante')!.disabled).toBe(true);
    });

    it('bouton FX #fx-toggle-mobile : aria-controls, aria-expanded, ouvre/ferme le panneau', async () => {
      await setup();
      const fx = TestBed.inject(FxPanelService);
      const b = el.querySelector('#fx-toggle-mobile') as HTMLButtonElement;
      expect(b.getAttribute('type')).toBe('button');
      expect(b.getAttribute('aria-controls')).toBe('fx-panel');
      expect(b.getAttribute('aria-expanded')).toBe('false');
      expect(b.getAttribute('aria-label')).toBe('Effets (0 actif)');
      b.click();
      await render();
      expect(fx.open()).toBe(true);
      expect(b.getAttribute('aria-expanded')).toBe('true');
      b.click();
      expect(fx.open()).toBe(false);
    });

    it('volume : curseur libellé relié au moteur', async () => {
      await setup();
      const setVolume = vi.spyOn(TestBed.inject(AudioEngineService), 'setVolume').mockImplementation(() => undefined);
      const r = el.querySelector('input[type="range"][aria-label="Volume"]') as HTMLInputElement;
      r.value = '0.3';
      r.dispatchEvent(new Event('input'));
      expect(setVolume).toHaveBeenCalledWith(0.3);
    });

    it('« Réduire » : navigue vers /tracks sans historique', async () => {
      await setup();
      vi.spyOn(TestBed.inject(Location), 'getState').mockReturnValue(null);
      const nav = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
      byLabel('Réduire')!.click();
      expect(nav).toHaveBeenCalledWith('/tracks');
    });
  });
});
