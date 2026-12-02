import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { WaveformComponent } from './waveform';
import { PlayerService } from '../../shared/services/player.service';
import { WaveformService } from '../../shared/audio/waveform/waveform.service';
import { Track } from '../../shared/models/track.model';

const track: Track = {
  id: 'a',
  title: 'A',
  originalName: 'a.mp3',
  mimeType: 'audio/mpeg',
  size: 1000,
  createdAt: '2026-10-01T12:00:00.000Z',
};

function spyGetter(ctor: { prototype: object }, prop: string, value: number) {
  let proto: object | null = ctor.prototype;
  while (proto && !Object.getOwnPropertyDescriptor(proto, prop)) proto = Object.getPrototypeOf(proto);
  if (!proto) throw new Error(`getter ${prop} introuvable`);
  return vi.spyOn(proto as Record<string, number>, prop, 'get').mockReturnValue(value);
}

function fakeCtx() {
  return {
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    fillStyle: '',
    globalAlpha: 1,
  };
}

describe('WaveformComponent', () => {
  let fixture: ComponentFixture<WaveformComponent>;
  let el: HTMLElement;
  let currentTrack: ReturnType<typeof signal<Track | null>>;
  let currentTime: ReturnType<typeof signal<number>>;
  let duration: ReturnType<typeof signal<number>>;
  let seek: ReturnType<typeof vi.fn>;
  let wf: {
    peaks: ReturnType<typeof signal<Float32Array | null>>;
    loading: ReturnType<typeof signal<boolean>>;
    error: ReturnType<typeof signal<string | null>>;
  };

  const create = async () => {
    fixture = TestBed.createComponent(WaveformComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const slider = () => el.querySelector('[role="slider"]') as HTMLElement;
  const key = (k: string) => {
    const ev = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    slider().dispatchEvent(ev);
    return ev;
  };
  const pointer = (type: string, clientX: number, button = 0) => {
    const ev = new PointerEvent(type, { clientX, button, pointerId: 1, bubbles: true, cancelable: true });
    slider().dispatchEvent(ev);
    return ev;
  };
  const mockRect = () =>
    vi.spyOn(slider(), 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 0,
      right: 210,
      bottom: 96,
      width: 200,
      height: 96,
      x: 10,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);

  beforeEach(() => {
    currentTrack = signal<Track | null>(null);
    currentTime = signal(0);
    duration = signal(0);
    seek = vi.fn();
    wf = { peaks: signal<Float32Array | null>(null), loading: signal(false), error: signal<string | null>(null) };
    TestBed.configureTestingModule({
      imports: [WaveformComponent],
      providers: [
        { provide: PlayerService, useValue: { currentTrack, currentTime, duration, seek } },
        { provide: WaveformService, useValue: wf },
      ],
    });
  });

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rien sans piste', async () => {
    await create();
    expect(el.querySelector('.waveform')).toBeNull();
    expect(slider()).toBeNull();
    expect(el.querySelector('canvas')).toBeNull();
  });

  describe('avec une piste', () => {
    beforeEach(async () => {
      currentTrack.set(track);
      duration.set(185);
      currentTime.set(61.6);
      await create();
    });

    it('canvas aria-hidden et hauteur 96 par défaut', () => {
      expect(el.querySelector('canvas')!.getAttribute('aria-hidden')).toBe('true');
      expect((el.querySelector('.waveform') as HTMLElement).style.height).toBe('96px');
    });

    it('« Analyse de la forme d’onde… » (role status) pendant le chargement', async () => {
      expect(el.querySelector('[role="status"]')).toBeNull();
      wf.loading.set(true);
      await render();
      const st = el.querySelector('[role="status"]')!;
      expect(st.textContent!.trim()).toBe("Analyse de la forme d'onde…");
    });

    it('erreur affichée (et prioritaire sur le chargement)', async () => {
      wf.loading.set(true);
      wf.error.set("Forme d'onde indisponible pour ce morceau.");
      await render();
      expect(el.querySelector('.state.error')!.textContent).toContain('indisponible');
      expect(el.querySelector('[role="status"]')).toBeNull();
    });

    it('slider accessible : label, min, max, now arrondi, valuetext', () => {
      const s = slider();
      expect(s.getAttribute('aria-label')).toBe('Position dans le morceau');
      expect(s.getAttribute('tabindex')).toBe('0');
      expect(s.getAttribute('aria-valuemin')).toBe('0');
      expect(s.getAttribute('aria-valuemax')).toBe('185');
      expect(s.getAttribute('aria-valuenow')).toBe('62');
      expect(s.getAttribute('aria-valuetext')).toBe('1:01 sur 3:05');
    });

    it('les attributs suivent currentTime', async () => {
      currentTime.set(125);
      await render();
      expect(slider().getAttribute('aria-valuenow')).toBe('125');
      expect(slider().getAttribute('aria-valuetext')).toBe('2:05 sur 3:05');
    });

    describe('clavier', () => {
      beforeEach(() => currentTime.set(100));
      it.each([
        ['ArrowLeft', 95],
        ['ArrowDown', 95],
        ['ArrowRight', 105],
        ['ArrowUp', 105],
        ['PageUp', 130],
        ['PageDown', 70],
        ['Home', 0],
        ['End', 185],
      ])('%s → seek(%d), preventDefault', (k, expected) => {
        const ev = key(k as string);
        expect(seek).toHaveBeenCalledTimes(1);
        expect(seek).toHaveBeenCalledWith(expected);
        expect(ev.defaultPrevented).toBe(true);
      });

      it('bornés dans [0, durée]', () => {
        currentTime.set(2);
        key('ArrowLeft');
        key('PageDown');
        currentTime.set(183);
        key('ArrowRight');
        key('PageUp');
        expect(seek.mock.calls.map((c) => c[0])).toEqual([0, 0, 185, 185]);
      });

      it('touche non gérée : pas de seek ni de preventDefault (la page peut défiler / Tab fonctionne)', () => {
        for (const k of ['a', 'Tab', ' ', 'Enter']) {
          const ev = key(k);
          expect(ev.defaultPrevented).toBe(false);
        }
        expect(seek).not.toHaveBeenCalled();
      });
    });

    describe('souris / pointeur', () => {
      it('clic → un seek à la position cliquée', () => {
        mockRect();
        pointer('pointerdown', 60);
        expect(seek).not.toHaveBeenCalled();
        pointer('pointerup', 60);
        expect(seek).toHaveBeenCalledTimes(1);
        expect(seek.mock.calls[0][0]).toBeCloseTo(185 * 0.25);
      });

      it('clic hors bornes → borné à [0, durée]', () => {
        mockRect();
        pointer('pointerdown', 500);
        pointer('pointerup', 500);
        pointer('pointerdown', -50);
        pointer('pointerup', -50);
        expect(seek.mock.calls.map((c) => c[0])).toEqual([185, 0]);
      });

      it('bouton droit ignoré', () => {
        mockRect();
        pointer('pointerdown', 60, 2);
        pointer('pointerup', 60, 2);
        expect(seek).not.toHaveBeenCalled();
      });

      it('glisser : aria-valuenow suit le doigt, un seul seek au relâchement', async () => {
        mockRect();
        pointer('pointerdown', 10);
        for (const x of [30, 70, 110, 150]) pointer('pointermove', x);
        await render();
        expect(slider().getAttribute('aria-valuenow')).toBe(String(Math.round(185 * 0.7)));
        expect(seek).not.toHaveBeenCalled();
        pointer('pointerup', 150);
        expect(seek).toHaveBeenCalledTimes(1);
        expect(seek.mock.calls[0][0]).toBeCloseTo(185 * 0.7);
        await render();
        expect(slider().getAttribute('aria-valuenow')).toBe('62');
      });

      it('pointercancel abandonne le glisser sans seek', () => {
        mockRect();
        pointer('pointerdown', 10);
        pointer('pointermove', 100);
        slider().dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
        pointer('pointerup', 100);
        expect(seek).not.toHaveBeenCalled();
        expect(fixture.componentInstance.dragTime()).toBeNull();
      });

      it('lostpointercapture abandonne le glisser sans seek', () => {
        mockRect();
        pointer('pointerdown', 10);
        pointer('pointermove', 100);
        slider().dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1 }));
        pointer('pointerup', 100);
        expect(seek).not.toHaveBeenCalled();
      });

      it('survol : infobulle avec le temps, masquée à la sortie', async () => {
        mockRect();
        pointer('pointermove', 110);
        await render();
        const tip = el.querySelector('.tooltip')!;
        expect(tip.textContent!.trim()).toBe('1:32');
        slider().dispatchEvent(new PointerEvent('pointerleave'));
        await render();
        expect(el.querySelector('.tooltip')).toBeNull();
      });

      it('durée 0 : pointerdown ignoré', async () => {
        duration.set(0);
        await render();
        mockRect();
        pointer('pointerdown', 60);
        pointer('pointerup', 60);
        expect(seek).not.toHaveBeenCalled();
      });
    });
  });

  describe('dessin', () => {
    let ctx: ReturnType<typeof fakeCtx>;
    beforeEach(() => {
      ctx = fakeCtx();
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as RenderingContext);
      spyGetter(HTMLCanvasElement, 'clientWidth', 300);
      spyGetter(HTMLCanvasElement, 'clientHeight', 96);
      currentTrack.set(track);
      duration.set(100);
      wf.peaks.set(new Float32Array(1000).fill(0.5));
    });

    it('dessine les barres quand les pics sont là', async () => {
      await create();
      expect(ctx.clearRect).toHaveBeenCalled();
      expect(ctx.fillRect.mock.calls.length).toBeGreaterThanOrEqual(100);
    });

    it('pas de boucle requestAnimationFrame permanente (aucune demande au repos)', async () => {
      const raf = vi.fn((cb: FrameRequestCallback) => setTimeout(() => cb(performance.now()), 16) as unknown as number);
      vi.stubGlobal('requestAnimationFrame', raf);
      await create();
      currentTime.set(5);
      await render();
      await new Promise((r) => setTimeout(r, 100));
      raf.mockClear();
      await new Promise((r) => setTimeout(r, 150));
      expect(raf).not.toHaveBeenCalled();
    });

    it('redessin limité au quart de seconde (pas à chaque timeupdate)', async () => {
      await create();
      ctx.clearRect.mockClear();
      for (const t of [10.0, 10.05, 10.1, 10.15, 10.2]) {
        currentTime.set(t);
        await render();
      }
      expect(ctx.clearRect.mock.calls.length).toBeLessThanOrEqual(1);
    });

    it('non-régression : couleurs du thème relues via getComputedStyle à chaque redessin (3 appels / image)', async () => {
      await create();
      const gcs = vi.spyOn(globalThis, 'getComputedStyle');
      for (const t of [1, 2, 3, 4, 5]) {
        currentTime.set(t);
        await render();
      }
      // Attendu : couleurs mises en cache (lecture unique ou au changement de thème).
      expect(gcs.mock.calls.length).toBeLessThanOrEqual(1);
    });
  });

  it('contexte 2D absent : pas de plantage, slider fonctionnel', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    spyGetter(HTMLCanvasElement, 'clientWidth', 300);
    spyGetter(HTMLCanvasElement, 'clientHeight', 96);
    currentTrack.set(track);
    duration.set(100);
    wf.peaks.set(new Float32Array(1000).fill(0.5));
    await create();
    currentTime.set(30);
    await render();
    key('Home');
    expect(seek).toHaveBeenCalledWith(0);
  });

  it('getContext qui lève : pas de plantage', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
      throw new Error('no canvas');
    });
    currentTrack.set(track);
    duration.set(100);
    await expect(create()).resolves.toBeUndefined();
    expect(slider()).not.toBeNull();
  });

  it('ResizeObserver observé puis déconnecté à la destruction', async () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        disconnect = disconnect;
        unobserve = vi.fn();
      },
    );
    currentTrack.set(track);
    duration.set(100);
    await create();
    expect(observe).toHaveBeenCalledTimes(1);
    expect(disconnect).not.toHaveBeenCalled();
    fixture.destroy();
    expect(disconnect).toHaveBeenCalled();
  });

  it('ResizeObserver déconnecté quand la piste disparaît (canvas retiré)', async () => {
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = vi.fn();
        disconnect = disconnect;
        unobserve = vi.fn();
      },
    );
    currentTrack.set(track);
    await create();
    currentTrack.set(null);
    await render();
    expect(disconnect).toHaveBeenCalled();
  });

  describe('durée inconnue', () => {
    beforeEach(() => {
      currentTrack.set(track);
      currentTime.set(12);
    });

    it('durée 0 : aria-valuemax 0, valuetext « 0:12 sur 0:00 »', async () => {
      duration.set(0);
      await create();
      expect(slider().getAttribute('aria-valuemax')).toBe('0');
      expect(slider().getAttribute('aria-valuetext')).toBe('0:12 sur 0:00');
    });

    it('non-régression : durée NaN → aria-valuemax « NaN »', async () => {
      duration.set(NaN);
      await create();
      expect(slider().getAttribute('aria-valuemax')).not.toBe('NaN');
    });

    it('non-régression : durée NaN → End / flèche appellent seek(NaN)', async () => {
      duration.set(NaN);
      await create();
      key('End');
      key('ArrowRight');
      for (const [v] of seek.mock.calls) expect(Number.isNaN(v)).toBe(false);
    });

    it('non-régression : durée 0 (métadonnées pas encore lues) → « → » ramène la lecture au début', async () => {
      duration.set(0);
      await create();
      currentTime.set(42);
      key('ArrowRight');
      expect(seek).not.toHaveBeenCalledWith(0);
    });
  });
});
