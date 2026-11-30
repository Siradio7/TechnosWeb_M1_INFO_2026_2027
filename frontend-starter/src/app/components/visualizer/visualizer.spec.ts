import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { VisualizerComponent } from './visualizer';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { FakeAnalyserNode, FakeAudioContext } from '../../shared/testing/fake-audio-context';

type Fn = ReturnType<typeof vi.fn>;
interface Ctx2d {
  clearRect: Fn;
  fillRect: Fn;
  beginPath: Fn;
  moveTo: Fn;
  lineTo: Fn;
  stroke: Fn;
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
}

const makeCtx = (): Ctx2d => ({
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 0,
});

describe('VisualizerComponent', () => {
  let fixture: ComponentFixture<VisualizerComponent>;
  let el: HTMLElement;
  let ctx2d: Ctx2d | null;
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
  let observers: { observe: Fn; disconnect: Fn }[];

  /** Callback d'image du composant (Angular utilise aussi requestAnimationFrame pour son ordonnanceur). */
  const frameFn = () => (fixture.componentInstance as unknown as { frame: FrameRequestCallback }).frame;
  /** Nombre d'appels requestAnimationFrame faits par le visualiseur. */
  const frameRequests = () => raf.mock.calls.filter((c) => c[0] === frameFn()).length;
  /** Nombre d'images du visualiseur en attente. */
  const pendingFrames = () => [...pending.values()].filter((cb) => cb === frameFn()).length;
  /** Exécute les callbacks requestAnimationFrame en attente. */
  const runFrame = (now: number) => {
    const cbs = [...pending.values()];
    pending.clear();
    for (const cb of cbs) cb(now);
  };
  const render = () => fixture.detectChanges();
  const create = () => {
    fixture = TestBed.createComponent(VisualizerComponent);
    el = fixture.nativeElement;
    render();
  };
  const buttons = () => Array.from(el.querySelectorAll('button'));
  const button = (label: string) => buttons().find((b) => b.textContent!.trim() === label)!;
  const canvas = () => el.querySelector('canvas') as HTMLCanvasElement;
  const meter = () => el.querySelector('meter') as HTMLMeterElement;
  const dbText = () => el.querySelector('.db')!.textContent!.trim();
  const play = (v: boolean) => {
    player.isPlaying.set(v);
    render();
  };
  const squareWave = (arr: Uint8Array) => arr.forEach((_, i) => (arr[i] = i % 2 ? 192 : 64));

  beforeEach(() => {
    pending = new Map();
    nextId = 1;
    raf = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    });
    caf = vi.fn((id: number) => pending.delete(id));
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    observers = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = vi.fn();
        unobserve = vi.fn();
        constructor() {
          observers.push(this);
        }
      },
    );
    ctx2d = makeCtx();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      () => ctx2d as unknown as RenderingContext,
    );
    analyser = new FakeAudioContext().createAnalyser();
    engine = { analyser, state: signal('running'), generation: signal(1) };
    player = { isPlaying: signal(false) };
    TestBed.configureTestingModule({
      imports: [VisualizerComponent],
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
  });

  describe('rendu et accessibilité', () => {
    beforeEach(() => create());

    it('canevas role="img" avec aria-label du mode spectre', () => {
      expect(canvas().getAttribute('role')).toBe('img');
      expect(canvas().getAttribute('aria-label')).toBe('Visualisation du spectre de fréquences');
    });

    it('boutons Spectre / Oscilloscope avec aria-pressed, bascule du mode', () => {
      expect(button('Spectre').getAttribute('aria-pressed')).toBe('true');
      expect(button('Oscilloscope').getAttribute('aria-pressed')).toBe('false');
      expect(button('Spectre').type).toBe('button');
      button('Oscilloscope').click();
      render();
      expect(button('Spectre').getAttribute('aria-pressed')).toBe('false');
      expect(button('Oscilloscope').getAttribute('aria-pressed')).toBe('true');
      expect(canvas().getAttribute('aria-label')).toContain('oscilloscope');
      button('Spectre').click();
      render();
      expect(fixture.componentInstance.mode()).toBe('spectrum');
    });

    it('vu-mètre <meter> 0..1 étiqueté, texte « −∞ dB » au repos', () => {
      const m = meter();
      expect(m.getAttribute('min')).toBe('0');
      expect(m.getAttribute('max')).toBe('1');
      expect(Number(m.value)).toBe(0);
      expect(m.id).not.toBe('');
      expect(el.querySelector(`label[for="${m.id}"]`)).not.toBeNull();
      expect(dbText()).toBe('−∞ dB');
    });

    it('input height : 160 px par défaut, appliqué à la hauteur du canevas', () => {
      expect(fixture.componentInstance.height()).toBe(160);
      expect(canvas().style.height).toBe('160px');
      fixture.componentRef.setInput('height', 220);
      render();
      expect(canvas().style.height).toBe('220px');
    });

    it('dessine la ligne médiane au repos', () => {
      const { width, height } = canvas();
      expect(ctx2d!.clearRect).toHaveBeenCalled();
      expect(ctx2d!.moveTo).toHaveBeenCalledWith(0, height / 2);
      expect(ctx2d!.lineTo).toHaveBeenCalledWith(width, height / 2);
      expect(frameRequests()).toBe(0);
    });
  });

  describe('boucle d’animation', () => {
    beforeEach(() => create());

    it('pas de boucle tant que la lecture est arrêtée', () => {
      runFrame(16);
      expect(frameRequests()).toBe(0);
    });

    it('démarre quand isPlaying passe à true et se reprogramme à chaque image', () => {
      play(true);
      expect(frameRequests()).toBe(1);
      expect(pendingFrames()).toBe(1);
      runFrame(1000);
      expect(pendingFrames()).toBe(1);
      runFrame(1016);
      expect(frameRequests()).toBe(3);
    });

    it('ne démarre pas sans analyseur, démarre quand generation change avec un analyseur', () => {
      play(false);
      engine.analyser = null;
      play(true);
      expect(frameRequests()).toBe(0);
      engine.analyser = analyser;
      engine.generation.update((g) => g + 1);
      render();
      expect(frameRequests()).toBe(1);
    });

    it('s’arrête (cancelAnimationFrame), dessine le repos et remet le vu-mètre à 0', () => {
      analyser.getByteTimeDomainData = (arr: Uint8Array) => squareWave(arr);
      play(true);
      runFrame(1000);
      render();
      expect(dbText()).toBe('−6 dB');
      expect(Number(meter().value)).toBeCloseTo(dbToMeterRef(20 * Math.log10(0.5)), 6);
      ctx2d!.moveTo.mockClear();
      play(false);
      expect(caf).toHaveBeenCalled();
      expect(pendingFrames()).toBe(0);
      expect(dbText()).toBe('−∞ dB');
      expect(Number(meter().value)).toBe(0);
      expect(ctx2d!.moveTo).toHaveBeenCalledWith(0, canvas().height / 2);
      runFrame(2000);
      expect(frameRequests()).toBe(2);
    });

    it('s’arrête si l’analyseur disparaît pendant la lecture', () => {
      play(true);
      engine.analyser = null;
      runFrame(1000);
      expect(pendingFrames()).toBe(0);
    });

    it('s’arrête à la destruction et déconnecte le ResizeObserver', () => {
      play(true);
      runFrame(1000);
      expect(observers).toHaveLength(1);
      expect(observers[0].observe).toHaveBeenCalledWith(canvas());
      fixture.destroy();
      expect(caf).toHaveBeenCalled();
      expect(pendingFrames()).toBe(0);
      expect(observers[0].disconnect).toHaveBeenCalled();
      // un changement ultérieur ne relance rien
      player.isPlaying.set(false);
      player.isPlaying.set(true);
      TestBed.tick();
      expect(pendingFrames()).toBe(0);
    });

    it('jamais deux boucles : bascules rapides de isPlaying', () => {
      play(true);
      player.isPlaying.set(false);
      player.isPlaying.set(true);
      render();
      expect(pendingFrames()).toBe(1);
      play(false);
      play(true);
      play(false);
      play(true);
      expect(pendingFrames()).toBe(1);
      runFrame(1000);
      expect(pendingFrames()).toBe(1);
    });

    it('jamais deux boucles : generation / state changent pendant la lecture', () => {
      play(true);
      runFrame(1000);
      const calls = frameRequests();
      engine.generation.update((g) => g + 1);
      render();
      engine.state.set('suspended');
      render();
      engine.state.set('running');
      render();
      expect(pendingFrames()).toBe(1);
      expect(frameRequests()).toBe(calls);
    });

    it('réutilise les mêmes Uint8Array d’une image à l’autre', () => {
      const freq: Uint8Array[] = [];
      const time: Uint8Array[] = [];
      analyser.getByteFrequencyData = (a: Uint8Array) => void freq.push(a);
      analyser.getByteTimeDomainData = (a: Uint8Array) => {
        time.push(a);
        a.fill(128);
      };
      play(true);
      runFrame(1000);
      runFrame(1016);
      runFrame(1032);
      expect(freq).toHaveLength(3);
      expect(new Set(freq).size).toBe(1);
      expect(new Set(time).size).toBe(1);
      expect(freq[0]).toBeInstanceOf(Uint8Array);
      expect(freq[0].length).toBe(analyser.frequencyBinCount);
      expect(time[0].length).toBe(analyser.fftSize);
    });

    it('réalloue si fftSize change', () => {
      const time: Uint8Array[] = [];
      const orig = analyser.getByteTimeDomainData.bind(analyser);
      analyser.getByteTimeDomainData = (a: Uint8Array) => {
        time.push(a);
        orig(a);
      };
      play(true);
      runFrame(1000);
      analyser.fftSize = 512;
      runFrame(1016);
      expect(time[1].length).toBe(512);
    });
  });

  describe('modes de dessin', () => {
    beforeEach(() => create());

    it('spectre : 48 barres', () => {
      play(true);
      ctx2d!.fillRect.mockClear();
      runFrame(1000);
      expect(ctx2d!.fillRect).toHaveBeenCalledTimes(48);
    });

    it('oscilloscope : une ligne par échantillon, aucune barre', () => {
      button('Oscilloscope').click();
      render();
      play(true);
      ctx2d!.fillRect.mockClear();
      ctx2d!.lineTo.mockClear();
      runFrame(1000);
      expect(ctx2d!.fillRect).not.toHaveBeenCalled();
      expect(ctx2d!.lineTo).toHaveBeenCalledTimes(analyser.fftSize - 1);
    });

    it('niveau arrondi à l’entier en dB', () => {
      analyser.getByteTimeDomainData = (a: Uint8Array) => a.fill(128 + 13); // ~ −19,85 dB
      play(true);
      runFrame(1000);
      render();
      expect(dbText()).toBe('−20 dB');
    });
  });

  it('ne plante pas si getContext("2d") renvoie null', () => {
    ctx2d = null;
    expect(() => create()).not.toThrow();
    analyser.getByteTimeDomainData = (a: Uint8Array) => squareWave(a);
    play(true);
    expect(() => runFrame(1000)).not.toThrow();
    render();
    expect(dbText()).toBe('−6 dB');
    expect(() => play(false)).not.toThrow();
  });

  describe('prefers-reduced-motion', () => {
    it('sans matchMedia : dessine à chaque image', () => {
      vi.stubGlobal('matchMedia', undefined);
      create();
      play(true);
      ctx2d!.clearRect.mockClear();
      for (const t of [1000, 1016, 1033, 1050]) runFrame(t);
      expect(ctx2d!.clearRect).toHaveBeenCalledTimes(4);
    });

    it('reduce = false : dessine à chaque image', () => {
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
      create();
      play(true);
      ctx2d!.clearRect.mockClear();
      for (const t of [1000, 1016, 1033, 1050]) runFrame(t);
      expect(ctx2d!.clearRect).toHaveBeenCalledTimes(4);
    });

    it('reduce = true : ~4 images/s', () => {
      const mm = vi.fn(() => ({ matches: true }));
      vi.stubGlobal('matchMedia', mm);
      create();
      expect(mm).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
      play(true);
      ctx2d!.clearRect.mockClear();
      // 1 s à 60 i/s
      for (let i = 0; i < 60; i++) runFrame(1000 + i * (1000 / 60));
      const draws = ctx2d!.clearRect.mock.calls.length;
      expect(draws).toBeGreaterThanOrEqual(3);
      expect(draws).toBeLessThanOrEqual(5);
      // la boucle continue malgré la limitation
      expect(pendingFrames()).toBe(1);
    });

    it('reduce = true : le vu-mètre suit le rythme limité du dessin', () => {
      vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
      create();
      let level = 0;
      analyser.getByteTimeDomainData = (a: Uint8Array) => a.fill(128 + (level += 8));
      play(true);
      runFrame(1000);
      const first = fixture.componentInstance.db();
      runFrame(1016); // image non dessinée : vu-mètre inchangé
      expect(fixture.componentInstance.db()).toBe(first);
      runFrame(1300); // 250 ms plus tard : mis à jour
      expect(fixture.componentInstance.db()).not.toBe(first);
    });
  });

  it('canevas : taille ajustée au devicePixelRatio non entier, jamais 0', () => {
    vi.stubGlobal('devicePixelRatio', 1.5);
    create();
    // jsdom : clientWidth = 0 → la taille par défaut est conservée
    expect(canvas().width).toBeGreaterThan(0);
    expect(canvas().height).toBeGreaterThan(0);
    Object.defineProperty(canvas(), 'clientWidth', { configurable: true, value: 333 });
    Object.defineProperty(canvas(), 'clientHeight', { configurable: true, value: 161 });
    // déclenche le ResizeObserver
    (fixture.componentInstance as unknown as { resize(): void }).resize();
    expect(canvas().width).toBe(500); // 333 × 1,5 = 499,5 → 500
    expect(canvas().height).toBe(242); // 161 × 1,5 = 241,5 → 242
  });
});

/** Référence indépendante de dbToMeter. */
function dbToMeterRef(db: number): number {
  return Math.min(1, Math.max(0, (db + 60) / 60));
}
