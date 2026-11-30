import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MilkdropComponent } from './milkdrop';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { FakeAnalyserNode, FakeAudioContext } from '../../shared/testing/fake-audio-context';
import { FakeGL2 } from '../../shared/testing/fake-webgl2';
import { MilkdropFrame, MilkdropRenderer } from '../../shared/audio/milkdrop/milkdrop-renderer';
import { MILKDROP_PRESETS } from '../../shared/audio/milkdrop/presets';
import { clampPreset } from '../../shared/audio/milkdrop/milkdrop-preset';

type Fn = ReturnType<typeof vi.fn>;
const UNSUPPORTED = 'Votre navigateur ne prend pas en charge WebGL2 : visualisation indisponible.';
const FPS = 60;
const DT = 1000 / FPS;

describe('MilkdropComponent', () => {
  let fixture: ComponentFixture<MilkdropComponent>;
  let el: HTMLElement;
  let analyser: FakeAnalyserNode;
  let engine: {
    analyser: FakeAnalyserNode | null;
    state: ReturnType<typeof signal<string>>;
    generation: ReturnType<typeof signal<number>>;
  };
  let player: { isPlaying: ReturnType<typeof signal<boolean>> };
  let pending: Map<number, FrameRequestCallback>;
  let nextId: number;
  let raf: Fn;
  let caf: Fn;
  let observers: { observe: Fn; disconnect: Fn; cb: () => void }[];
  let gls: FakeGL2[];
  let contexts: WeakMap<HTMLCanvasElement, FakeGL2>;
  let clock: number;
  /** Niveau (0–255) appliqué à tous les bins de fréquence. */
  let level: number;

  const comp = () => fixture.componentInstance;
  const frameFn = () => (comp() as unknown as { frame: FrameRequestCallback }).frame;
  const frameRequests = () => raf.mock.calls.filter((c) => c[0] === frameFn()).length;
  const pendingFrames = () => [...pending.values()].filter((cb) => cb === frameFn()).length;
  /** Exécute une image du visualiseur à l'instant `now` (horloge performance.now() alignée). */
  const runFrame = (now: number) => {
    clock = now;
    for (const [id, cb] of [...pending.entries()]) {
      if (cb === frameFn()) {
        pending.delete(id);
        cb(now);
      }
    }
  };
  /** Exécute des images de `from` à `to` (exclu) à 60 i/s ; `lv` donne le niveau à chaque instant. */
  const runFrames = (from: number, to: number, lv?: (t: number) => number) => {
    for (let t = from; t < to; t += DT) {
      if (lv) level = lv(t);
      runFrame(t);
    }
  };
  const render = () => fixture.detectChanges();
  const create = () => {
    fixture = TestBed.createComponent(MilkdropComponent);
    el = fixture.nativeElement;
    render();
  };
  const play = (v: boolean) => {
    player.isPlaying.set(v);
    render();
  };
  const btn = (label: string) => el.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
  const select = () => el.querySelector('select') as HTMLSelectElement;
  const canvas = () => el.querySelector('canvas') as HTMLCanvasElement | null;
  const renderSpy = () => MilkdropRenderer.prototype.render as unknown as Fn;
  const frames = (): MilkdropFrame[] => renderSpy().mock.calls.map((c) => c[0] as MilkdropFrame);
  const lastFrame = () => frames().at(-1)!;
  const enableWebGL = () => {
    vi.stubGlobal('WebGL2RenderingContext', class {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement, type: string) {
      if (type !== 'webgl2') return null;
      // Comme un navigateur : un seul contexte par canevas.
      let gl = contexts.get(this);
      if (!gl) {
        gl = new FakeGL2();
        contexts.set(this, gl);
        gls.push(gl);
      }
      return gl as unknown as RenderingContext;
    } as never);
  };
  const mockMatchMedia = (matches: boolean) => {
    const listeners: (() => void)[] = [];
    const mql = {
      matches,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn((_t: string, l: () => void) => listeners.push(l)),
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', vi.fn(() => mql));
    return { mql, fire: (m: boolean) => ((mql.matches = m), listeners.forEach((l) => l())) };
  };

  beforeEach(() => {
    pending = new Map();
    nextId = 1;
    gls = [];
    contexts = new WeakMap();
    clock = 1000;
    level = 0;
    raf = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    });
    caf = vi.fn((id: number) => pending.delete(id));
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
        constructor(public cb: () => void) {
          observers.push(this);
        }
      },
    );
    mockMatchMedia(false);
    analyser = new FakeAudioContext().createAnalyser();
    analyser.getByteFrequencyData = (arr: Uint8Array) => arr.fill(level);
    engine = { analyser, state: signal('running'), generation: signal(1) };
    player = { isPlaying: signal(false) };
    vi.spyOn(MilkdropRenderer.prototype, 'render');
    TestBed.configureTestingModule({
      imports: [MilkdropComponent],
      providers: [
        { provide: AudioEngineService, useValue: engine },
        { provide: PlayerService, useValue: player },
      ],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('sans WebGL2 (happy-dom)', () => {
    it('message d’indisponibilité, pas de canevas ni de contrôles, aucune boucle', () => {
      create();
      play(true);
      expect(el.textContent).toContain(UNSUPPORTED);
      expect(el.querySelector('[role="status"]')!.textContent!.trim()).toBe(UNSUPPORTED);
      expect(canvas()).toBeNull();
      expect(btn('Preset suivant')).toBeNull();
      expect(frameRequests()).toBe(0);
      expect(comp().supported()).toBe(false);
    });

    it('constructeur du renderer qui lève → message, sans planter', () => {
      vi.spyOn(MilkdropRenderer, 'isSupported').mockReturnValue(true);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      create();
      expect(el.textContent).toContain(UNSUPPORTED);
      expect(canvas()).toBeNull();
      expect(warn).toHaveBeenCalled();
    });

    it('destruction sans renderer : pas d’erreur, écouteurs retirés', () => {
      const rm = vi.spyOn(document, 'removeEventListener');
      create();
      expect(() => fixture.destroy()).not.toThrow();
      expect(rm).toHaveBeenCalledWith('fullscreenchange', expect.any(Function));
    });
  });

  describe('avec WebGL2 simulé', () => {
    beforeEach(() => enableWebGL());

    describe('rendu et accessibilité', () => {
      beforeEach(() => create());

      it('canevas role="img" dont l’aria-label contient le preset courant', () => {
        expect(canvas()).not.toBeNull();
        expect(canvas()!.getAttribute('role')).toBe('img');
        expect(canvas()!.getAttribute('aria-label')).toContain(MILKDROP_PRESETS[0].label);
        btn('Preset suivant').click();
        render();
        expect(canvas()!.getAttribute('aria-label')).toContain(MILKDROP_PRESETS[1].label);
        expect(canvas()!.style.height).toBe('320px');
      });

      it('boutons « Preset précédent » / « Preset suivant » (type button) avec retour circulaire', () => {
        expect(btn('Preset précédent').type).toBe('button');
        expect(btn('Preset suivant').type).toBe('button');
        btn('Preset précédent').click();
        expect(comp().presetIndex()).toBe(MILKDROP_PRESETS.length - 1);
        btn('Preset suivant').click();
        btn('Preset suivant').click();
        expect(comp().presetIndex()).toBe(1);
      });

      it('select « Preset » étiqueté, une option par preset, sélection appliquée', () => {
        const s = select();
        expect(s.closest('label')!.textContent).toContain('Preset');
        expect(Array.from(s.options).map((o) => o.textContent!.trim())).toEqual(MILKDROP_PRESETS.map((p) => p.label));
        s.value = '3';
        s.dispatchEvent(new Event('change'));
        render();
        expect(comp().presetIndex()).toBe(3);
        expect(select().selectedIndex).toBe(3);
      });

      it('selectPreset borne tout index (négatif, trop grand)', () => {
        comp().selectPreset(-13);
        expect(comp().presetIndex()).toBe(((-13 % 6) + 6) % 6);
        comp().selectPreset(1000);
        expect(comp().presetIndex()).toBe(1000 % 6);
      });

      it('case « Changement automatique » étiquetée, cochée par défaut', () => {
        const cb = el.querySelector('input[type="checkbox"]') as HTMLInputElement;
        expect(cb.closest('label')!.textContent).toContain('Changement automatique');
        expect(cb.checked).toBe(true);
        cb.checked = false;
        cb.dispatchEvent(new Event('change'));
        expect(comp().autoCycle()).toBe(false);
      });

      it('annonce aria-live du nom du preset, masquée après 2,5 s', () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
        const live = el.querySelector('[aria-live="polite"]')!;
        expect(live.textContent!.trim()).toBe('');
        btn('Preset suivant').click();
        render();
        expect(live.textContent!.trim()).toBe(MILKDROP_PRESETS[1].label);
        vi.advanceTimersByTime(2600);
        render();
        expect(live.textContent!.trim()).toBe('');
      });

      it('pas de plein écran sans API : bouton masqué', () => {
        expect(comp().fullscreenAvailable).toBe(false);
        const fs = Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Plein écran'));
        expect(fs).toBeUndefined();
      });

      it('pas de note « Animation atténuée » sans prefers-reduced-motion', () => {
        expect(el.textContent).not.toContain('Animation atténuée');
      });
    });

    describe('boucle d’animation', () => {
      it('ne démarre pas à l’arrêt ; démarre à la lecture', () => {
        create();
        expect(frameRequests()).toBe(0);
        play(true);
        expect(frameRequests()).toBe(1);
        expect(pendingFrames()).toBe(1);
      });

      it('déjà en lecture à la création → démarre', () => {
        player.isPlaying.set(true);
        create();
        expect(pendingFrames()).toBe(1);
      });

      it('ne démarre pas sans analyser', () => {
        engine.analyser = null;
        create();
        play(true);
        expect(frameRequests()).toBe(0);
      });

      it('chaque image appelle render puis redemande une image', () => {
        create();
        play(true);
        runFrame(1016);
        runFrame(1032);
        expect(renderSpy()).toHaveBeenCalledTimes(2);
        expect(pendingFrames()).toBe(1);
      });

      it('s’arrête quand la lecture s’arrête', () => {
        create();
        play(true);
        runFrame(1016);
        play(false);
        expect(pendingFrames()).toBe(0);
        expect(caf).toHaveBeenCalled();
      });

      it('jamais deux boucles (relances répétées, changements de génération)', () => {
        create();
        play(true);
        engine.generation.set(2);
        render();
        engine.state.set('suspended');
        render();
        engine.state.set('running');
        render();
        runFrame(1016);
        engine.generation.set(3);
        render();
        expect(pendingFrames()).toBe(1);
      });

      it('s’arrête à la destruction et libère le renderer, le ResizeObserver et les écouteurs', () => {
        const rm = vi.spyOn(document, 'removeEventListener');
        create();
        play(true);
        const dispose = vi.spyOn(MilkdropRenderer.prototype, 'dispose');
        fixture.destroy();
        expect(pendingFrames()).toBe(0);
        expect(dispose).toHaveBeenCalledTimes(1);
        expect(observers.length).toBe(1);
        expect(observers[0].disconnect).toHaveBeenCalled();
        expect(rm).toHaveBeenCalledWith('fullscreenchange', expect.any(Function));
        expect(gls[0].loseContext).toHaveBeenCalled();
      });

      it('image tardive après destruction : aucun rendu ni nouvelle demande', () => {
        create();
        play(true);
        const cb = frameFn();
        fixture.destroy();
        const before = raf.mock.calls.length;
        cb(2000);
        expect(renderSpy()).not.toHaveBeenCalled();
        expect(raf.mock.calls.length).toBe(before);
      });

      it('analyser disparu en cours de route → la boucle s’arrête sans erreur', () => {
        create();
        play(true);
        engine.analyser = null;
        expect(() => runFrame(1016)).not.toThrow();
        expect(pendingFrames()).toBe(0);
      });

      it('données transmises : bandes finies dans [0,1], timeSec croissant, onde = domaine temporel', () => {
        create();
        play(true);
        level = 200;
        runFrames(1016, 1200);
        for (const f of frames()) {
          for (const v of Object.values(f.bands)) {
            expect(Number.isFinite(v)).toBe(true);
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThanOrEqual(1);
          }
          expect(Number.isFinite(f.timeSec)).toBe(true);
          expect(f.wave.length).toBe(analyser.fftSize);
        }
        expect(lastFrame().bands.bass).toBeGreaterThan(0.7);
        expect(lastFrame().timeSec).toBeGreaterThan(frames()[0].timeSec);
      });

      it('preset transmis toujours borné (clampPreset)', () => {
        create();
        play(true);
        runFrames(1016, 1100);
        for (const f of frames()) expect(clampPreset(f.preset)).toEqual(f.preset);
      });
    });

    describe('redimensionnement', () => {
      let restore: () => void;
      beforeEach(() => {
        const proto = HTMLCanvasElement.prototype as unknown as Record<string, unknown>;
        let w = 400;
        let h = 200;
        Object.defineProperty(proto, 'clientWidth', { configurable: true, get: () => w });
        Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => h });
        (globalThis as unknown as { __setSize: (a: number, b: number) => void }).__setSize = (a, b) => {
          w = a;
          h = b;
        };
        restore = () => {
          delete proto['clientWidth'];
          delete proto['clientHeight'];
        };
        vi.stubGlobal('devicePixelRatio', 2);
      });
      afterEach(() => restore());
      const setSize = (a: number, b: number) =>
        (globalThis as unknown as { __setSize: (a: number, b: number) => void }).__setSize(a, b);

      it('taille du canevas = taille CSS × min(dpr, 1.5), suivie par ResizeObserver', () => {
        const resize = vi.spyOn(MilkdropRenderer.prototype, 'resize');
        create();
        expect(resize).toHaveBeenLastCalledWith(600, 300);
        expect(observers[0].observe).toHaveBeenCalledWith(canvas());
        setSize(800, 100);
        observers[0].cb();
        expect(resize).toHaveBeenLastCalledWith(1200, 150);
      });

      it('taille 0 (onglet masqué, display:none) → pas de redimensionnement', () => {
        const resize = vi.spyOn(MilkdropRenderer.prototype, 'resize');
        create();
        resize.mockClear();
        setSize(0, 0);
        observers[0].cb();
        expect(resize).not.toHaveBeenCalled();
      });
    });

    describe('changement automatique et transitions', () => {
      beforeEach(() => {
        create();
        play(true); // start() à clock = 1000
      });

      it('change de preset après 20 s, pas avant', () => {
        runFrame(1000 + 19_990);
        expect(comp().presetIndex()).toBe(0);
        runFrame(1000 + 20_000);
        expect(comp().presetIndex()).toBe(1);
        runFrame(1000 + 39_990);
        expect(comp().presetIndex()).toBe(1);
        runFrame(1000 + 40_000);
        expect(comp().presetIndex()).toBe(2);
      });

      it('transition de 2 s : valeurs interpolées puis preset cible exact', () => {
        const a = MILKDROP_PRESETS[0];
        const b = MILKDROP_PRESETS[1];
        runFrame(21_000); // bascule
        expect(lastFrame().preset.zoom).toBeCloseTo(a.zoom, 6);
        runFrame(22_000); // milieu
        const mid = lastFrame().preset;
        expect(mid.zoom).toBeCloseTo((a.zoom + b.zoom) / 2, 6);
        expect(mid.name).toBe(b.name);
        runFrame(23_000); // fin
        expect(lastFrame().preset).toEqual(clampPreset(b));
        runFrame(30_000);
        expect(lastFrame().preset).toEqual(clampPreset(b));
      });

      it('changement manuel : transition depuis l’état courant et remise à zéro du minuteur de 20 s', () => {
        clock = 15_000;
        btn('Preset suivant').click();
        runFrame(15_000 + 19_990);
        expect(comp().presetIndex()).toBe(1);
        runFrame(15_000 + 20_000);
        expect(comp().presetIndex()).toBe(2);
      });

      it('désactivé : aucun changement automatique', () => {
        comp().autoCycle.set(false);
        runFrame(100_000);
        expect(comp().presetIndex()).toBe(0);
      });

      it('battement fort après ≥ 15 s → changement anticipé', () => {
        // Fond faible, puis une montée franche de basses (bass lissé > 0.6) à 17 s.
        runFrames(1000, 17_000, () => 20);
        expect(comp().presetIndex()).toBe(0);
        level = 255;
        runFrame(17_000);
        expect(comp().presetIndex()).toBe(1);
      });

      it('battement fort avant 15 s → pas de changement', () => {
        runFrames(1000, 10_000, () => 20);
        level = 255;
        runFrame(10_000);
        expect(comp().presetIndex()).toBe(0);
      });
    });

    describe('reprise après une pause', () => {
      it('le temps passé en pause ne déclenche pas un changement immédiat à la reprise', () => {
        create();
        play(true);
        runFrame(1016);
        play(false);
        clock = 600_000; // 10 min de pause
        play(true);
        runFrame(600_016);
        expect(comp().presetIndex()).toBe(0);
      });
    });

    describe('sécurité photosensibilité (WCAG 2.3.1)', () => {
      /** Nombre de flashs : montées de beatPulse au-dessus de 0.5. */
      const flashTimes = (): number[] => {
        const out: number[] = [];
        let above = false;
        frames().forEach((f, i) => {
          const on = f.beatPulse > 0.5;
          if (on && !above) out.push(i * DT);
          above = on;
        });
        return out;
      };
      const pulse10Hz = (t: number) => (Math.floor(t / 50) % 2 === 0 ? 255 : 10);

      it('basses à 10 Hz pendant 2 s → au plus 3 flashs par seconde (toute fenêtre glissante)', () => {
        create();
        play(true);
        renderSpy().mockClear();
        runFrames(1000, 3000, pulse10Hz);
        const times = flashTimes();
        expect(times.length).toBeGreaterThan(0); // le signal est bien détecté
        expect(times.length).toBeLessThanOrEqual(6);
        for (const t of times) expect(times.filter((x) => x >= t && x < t + 1000).length).toBeLessThanOrEqual(3);
        // Intensité du flash bornée : beatFlash × beatPulse ≤ 0.25.
        for (const f of frames()) expect(f.preset.beatFlash * f.beatPulse).toBeLessThanOrEqual(0.25);
      });

      it('beatPulse toujours dans [0,1] et retombe sous 0.5 entre deux flashs', () => {
        create();
        play(true);
        renderSpy().mockClear();
        runFrames(1000, 3000, pulse10Hz);
        for (const f of frames()) {
          expect(f.beatPulse).toBeGreaterThanOrEqual(0);
          expect(f.beatPulse).toBeLessThanOrEqual(1);
        }
        const ts = flashTimes();
        for (let i = 1; i < ts.length; i++) expect(ts[i] - ts[i - 1]).toBeGreaterThanOrEqual(333);
      });
    });

    describe('prefers-reduced-motion', () => {
      let media: ReturnType<typeof mockMatchMedia>;
      beforeEach(() => {
        media = mockMatchMedia(true);
        create();
        play(true);
      });

      it('note « Animation atténuée… » affichée', () => {
        expect(el.querySelector('.note')!.textContent).toContain('Animation atténuée');
      });

      it('aucun flash : beatPulse 0 et beatFlash 0 transmis, même sur battements', () => {
        runFrames(1000, 3000, (t) => (Math.floor(t / 50) % 2 === 0 ? 255 : 10));
        for (const f of frames()) {
          expect(f.beatPulse).toBe(0);
          expect(f.preset.beatFlash).toBe(0);
        }
      });

      it('vitesses (rotation, warpSpeed, hueSpeed) divisées par 4', () => {
        runFrame(1016);
        const p = MILKDROP_PRESETS[0];
        const f = lastFrame().preset;
        expect(f.rotation).toBeCloseTo(p.rotation / 4, 10);
        expect(f.warpSpeed).toBeCloseTo(p.warpSpeed / 4, 10);
        expect(f.hueSpeed).toBeCloseTo(p.hueSpeed / 4, 10);
        expect(f.zoom).toBe(p.zoom);
      });

      it('pas de changement de preset sur battement fort (seulement à 20 s)', () => {
        runFrames(1000, 17_000, () => 20);
        level = 255;
        runFrame(17_000);
        expect(comp().presetIndex()).toBe(0);
        runFrame(21_000);
        expect(comp().presetIndex()).toBe(1);
      });

      it('suit le changement de préférence en direct et retire l’écouteur à la destruction', () => {
        media.fire(false);
        render();
        expect(el.textContent).not.toContain('Animation atténuée');
        fixture.destroy();
        expect(media.mql.removeEventListener).toHaveBeenCalledWith('change', expect.any(Function));
      });
    });

    describe('plein écran (API disponible)', () => {
      let requestFullscreen: Fn;
      let exitFullscreen: Fn;
      let fsElement: Element | null;
      beforeEach(() => {
        fsElement = null;
        exitFullscreen = vi.fn(() => Promise.resolve());
        requestFullscreen = vi.fn(() => Promise.resolve());
        Object.defineProperty(document, 'exitFullscreen', { configurable: true, value: exitFullscreen });
        Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: true });
        Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => fsElement });
        Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', { configurable: true, value: requestFullscreen });
        create();
      });
      afterEach(() => {
        const d = document as unknown as Record<string, unknown>;
        delete d['exitFullscreen'];
        delete d['fullscreenEnabled'];
        delete d['fullscreenElement'];
        delete (HTMLElement.prototype as unknown as Record<string, unknown>)['requestFullscreen'];
      });
      const fsBtn = () =>
        Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Plein écran')) as HTMLButtonElement;

      it('bouton visible, aria-pressed="false"', () => {
        expect(fsBtn()).toBeDefined();
        expect(fsBtn().getAttribute('aria-pressed')).toBe('false');
      });

      it('appelle requestFullscreen sur le conteneur, puis exitFullscreen', () => {
        fsBtn().click();
        expect(requestFullscreen).toHaveBeenCalledTimes(1);
        expect(requestFullscreen.mock.contexts[0]).toBe(el.querySelector('section.milkdrop'));
        fsElement = el.querySelector('section.milkdrop');
        document.dispatchEvent(new Event('fullscreenchange'));
        render();
        expect(comp().isFullscreen()).toBe(true);
        expect(fsBtn().getAttribute('aria-pressed')).toBe('true');
        expect(canvas()!.style.height).toBe('');
        fsBtn().click();
        expect(exitFullscreen).toHaveBeenCalledTimes(1);
      });

      it('refus du plein écran : avertissement, pas d’exception', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        requestFullscreen.mockReturnValueOnce(Promise.reject(new Error('denied')));
        fsBtn().click();
        await Promise.resolve();
        await Promise.resolve();
        expect(warn).toHaveBeenCalled();
      });

      it('écouteur fullscreenchange retiré à la destruction (plus de mise à jour après)', () => {
        fixture.destroy();
        fsElement = document.body;
        expect(() => document.dispatchEvent(new Event('fullscreenchange'))).not.toThrow();
      });
    });

    describe('perte du contexte WebGL', () => {
      it('webglcontextlost : défaut empêché (restauration possible) et boucle arrêtée', () => {
        create();
        play(true);
        const ev = new Event('webglcontextlost', { cancelable: true });
        canvas()!.dispatchEvent(ev);
        expect(ev.defaultPrevented).toBe(true);
        expect(pendingFrames()).toBe(0);
      });

      it('webglcontextrestored : un nouveau renderer est créé', () => {
        create();
        play(true);
        canvas()!.dispatchEvent(new Event('webglcontextlost', { cancelable: true }));
        const programs = () => gls[0].created.filter((r) => r.kind === 'program').length;
        const before = programs();
        canvas()!.dispatchEvent(new Event('webglcontextrestored'));
        expect(programs()).toBeGreaterThan(before);
      });
    });
  });
});
