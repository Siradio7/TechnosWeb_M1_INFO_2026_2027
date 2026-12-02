import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { StudioMetersComponent } from './studio-meters';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { FakeAnalyserNode, installFakeAudioContext } from '../../shared/testing/fake-audio-context';

describe('StudioMetersComponent — UX4 (adverse)', () => {
  let restore: () => void;
  let playing: WritableSignal<boolean>;
  let pending: Map<number, FrameRequestCallback>;
  let nextId: number;
  let raf: ReturnType<typeof vi.fn>;
  let caf: ReturnType<typeof vi.fn>;
  let visibility: DocumentVisibilityState;

  beforeEach(() => {
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    playing = signal(false);
    pending = new Map();
    nextId = 1;
    // Seules les images de la boucle du composant (fonction « loop ») sont retenues ; Angular utilise aussi rAF.
    raf = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      if (cb.name === 'loop') pending.set(id, cb);
      else setTimeout(() => cb(0), 0);
      return id;
    });
    caf = vi.fn((id: number) => pending.delete(id));
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    TestBed.configureTestingModule({
      imports: [StudioMetersComponent],
      providers: [{ provide: PlayerService, useValue: { isPlaying: playing } }],
    });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Exécute les images en attente à l'instant t. */
  const frame = (t: number) => {
    const cbs = [...pending.values()];
    pending.clear();
    cbs.forEach((cb) => cb(t));
  };

  const create = async (start = true) => {
    const engine = TestBed.inject(AudioEngineService);
    if (start) await engine.ensureStarted();
    const fixture = TestBed.createComponent(StudioMetersComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return { fixture, engine };
  };

  it("moteur non démarré : aucun AudioContext créé, aucune image demandée, même en lecture", async () => {
    const { fixture, engine } = await create(false);
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(engine.context).toBeNull();
    expect(pending.size).toBe(0);
    // sample() sans analyseurs : pas d'erreur.
    expect(() => fixture.componentInstance.sample()).not.toThrow();
  });

  it('lecture → une seule boucle rAF ; pause → annulée ; plusieurs reprises → jamais deux boucles', async () => {
    const { fixture } = await create();
    expect(pending.size).toBe(0);
    for (let i = 0; i < 3; i++) {
      playing.set(true);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(pending.size).toBe(1);
      frame(1000 * (i + 1));
      frame(1000 * (i + 1) + 40);
      expect(pending.size).toBe(1);
      playing.set(false);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(pending.size).toBe(0);
    }
  });

  it('page cachée → boucle arrêtée ; visible → relancée', async () => {
    const { fixture } = await create();
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(pending.size).toBe(1);
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(pending.size).toBe(0);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    fixture.detectChanges();
    await fixture.whenStable();
    expect(pending.size).toBe(1);
  });

  it('destruction : boucle annulée et plus aucune relance (écouteur retiré)', async () => {
    const { fixture } = await create();
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(pending.size).toBe(1);
    fixture.destroy();
    expect(pending.size).toBe(0);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    playing.set(false);
    playing.set(true);
    TestBed.tick();
    expect(pending.size).toBe(0);
  });

  it('fermeture du moteur pendant la lecture : boucle arrêtée, sample() sans analyseurs sans erreur', async () => {
    const { fixture, engine } = await create();
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    await engine.close();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(pending.size).toBe(0);
    expect(() => fixture.componentInstance.sample()).not.toThrow();
  });

  it('échantillons NaN / ±Infinity : aucune valeur NaN exposée, niveau borné dans [0, 1]', async () => {
    const { fixture, engine } = await create();
    const m = engine.meters!;
    (m.inputL as unknown as FakeAnalyserNode).getFloatTimeDomainData = (a: Float32Array) => a.fill(Number.NaN);
    (m.inputR as unknown as FakeAnalyserNode).getFloatTimeDomainData = (a: Float32Array) => a.fill(Number.POSITIVE_INFINITY);
    (m.outputL as unknown as FakeAnalyserNode).getFloatTimeDomainData = (a: Float32Array) => a.fill(-4);
    fixture.componentInstance.sample();
    fixture.detectChanges();
    const bars = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="meter"]');
    for (const b of Array.from(bars)) {
      const now = Number(b.getAttribute('aria-valuenow'));
      const level = Number(b.style.getPropertyValue('--level'));
      expect(Number.isFinite(now)).toBe(true);
      expect(now).toBeGreaterThanOrEqual(-60);
      expect(now).toBeLessThanOrEqual(0);
      expect(level).toBeGreaterThanOrEqual(0);
      expect(level).toBeLessThanOrEqual(1);
      expect(b.getAttribute('aria-valuetext')).not.toContain('NaN');
    }
    expect(bars[0].getAttribute('aria-valuetext')).toBe('silence');
  });

  it('arrêt : les barres retombent à zéro et les valeurs accessibles au silence', async () => {
    const { fixture, engine } = await create();
    (engine.meters!.outputL as unknown as FakeAnalyserNode).getFloatTimeDomainData = (a: Float32Array) => a.fill(0.9);
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.componentInstance.sample();
    fixture.detectChanges();
    const bar = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="meter"]')[2];
    expect(Number(bar.style.getPropertyValue('--level'))).toBeGreaterThan(0.9);
    playing.set(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(bar.style.getPropertyValue('--level')).toBe('0');
    expect(bar.getAttribute('aria-valuetext')).toBe('silence');
  });

  it('limite ~30 i/s : les images trop rapprochées ne lisent pas les analyseurs', async () => {
    const { fixture, engine } = await create();
    const spy = vi.spyOn(engine.meters!.outputL as unknown as FakeAnalyserNode, 'getFloatTimeDomainData');
    playing.set(true);
    fixture.detectChanges();
    await fixture.whenStable();
    for (let t = 1000; t < 2000; t += 1000 / 120) frame(t);
    // 120 images/s pendant 1 s → environ 30 échantillonnages.
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(25);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(41);
  });
});
