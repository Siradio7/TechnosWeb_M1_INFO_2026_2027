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
