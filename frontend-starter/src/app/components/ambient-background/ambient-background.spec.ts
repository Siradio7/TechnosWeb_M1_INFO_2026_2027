/// <reference types="node" />
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AmbientBackgroundComponent } from './ambient-background';
import { PlayerService } from '../../shared/services/player.service';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';

const css = readFileSync(join(process.cwd(), 'src/app/components/ambient-background/ambient-background.css'), 'utf8');
const appCss = readFileSync(join(process.cwd(), 'src/app/components/app/app.css'), 'utf8');
const appHtml = readFileSync(join(process.cwd(), 'src/app/components/app/app.html'), 'utf8');

describe('AmbientBackgroundComponent', () => {
  let fixture: ComponentFixture<AmbientBackgroundComponent>;
  let isPlaying: ReturnType<typeof signal<boolean>>;
  let engine: { analyser: unknown; state: () => string; generation: () => number };
  let pending: Map<number, FrameRequestCallback>;
  let nextId: number;
  let raf: ReturnType<typeof vi.fn>;
  let caf: ReturnType<typeof vi.fn>;
  let reduced: boolean;
  let level: number;
  let reads: number;

  const analyser = () => ({
    frequencyBinCount: 1024,
    context: { sampleRate: 48000 },
    getByteFrequencyData: (buf: Uint8Array) => {
      reads++;
      buf.fill(level);
    },
  });

  const flush = (t: number) => {
    const entries = [...pending.entries()].filter(([, cb]) => cb === tickFn());
    for (const [id, cb] of entries) {
      pending.delete(id);
      cb(t);
    }
  };
  const host = () => fixture.nativeElement as HTMLElement;
  /** Callback de boucle du composant (Angular utilise aussi requestAnimationFrame pour son ordonnanceur). */
  const tickFn = () => (fixture.componentInstance as unknown as { tick: FrameRequestCallback }).tick;
  const loops = () => [...pending.values()].filter((cb) => cb === tickFn()).length;
  const loopRequests = () => raf.mock.calls.filter((c) => c[0] === tickFn()).length;
  const prop = (name: string) => host().style.getPropertyValue(name);

  const create = () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerService, useValue: { isPlaying } },
        { provide: AudioEngineService, useValue: engine },
      ],
    });
    fixture = TestBed.createComponent(AmbientBackgroundComponent);
    fixture.detectChanges();
  };
  const setPlaying = (v: boolean) => {
    isPlaying.set(v);
    fixture.detectChanges();
  };

  beforeEach(() => {
    isPlaying = signal(false);
    engine = { analyser: analyser(), state: () => 'running', generation: () => 1 };
    pending = new Map();
    nextId = 1;
    reduced = false;
    level = 200;
    reads = 0;
    raf = vi.fn((cb: FrameRequestCallback) => {
      const id = nextId++;
      pending.set(id, cb);
      return id;
    });
    caf = vi.fn((id: number) => pending.delete(id));
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
    vi.stubGlobal(
      'matchMedia',
      vi.fn((q: string) => ({ matches: reduced && q.includes('prefers-reduced-motion'), media: q, addEventListener() {}, removeEventListener() {} })),
    );
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
  });

  it('est décoratif : aria-hidden et aucun contenu textuel', () => {
    create();
    expect(host().getAttribute('aria-hidden')).toBe('true');
    expect(host().textContent?.trim()).toBe('');
  });

  it('CSS : fixe, plein écran, pointer-events none, z-index 0 sous la coque (z-index 1)', () => {
    const hostRule = css.match(/:host\s*\{([^}]*)\}/)![1];
    expect(hostRule).toMatch(/position:\s*fixed/);
    expect(hostRule).toMatch(/inset:\s*0/);
    expect(hostRule).toMatch(/pointer-events:\s*none/);
    expect(hostRule).toMatch(/z-index:\s*0/);
    expect(appCss).toMatch(/\.shell\s*\{[^}]*position:\s*relative[^}]*z-index:\s*1/);
    // L'app ne redéfinit pas le positionnement de l'hôte du fond.
    expect(appCss).not.toMatch(/app-ambient-background/);
    // Le fond est rendu avant la coque.
    expect(appHtml.indexOf('<app-ambient-background')).toBeLessThan(appHtml.indexOf('class="shell"'));
  });

  it('CSS : halos statiques sous prefers-reduced-motion', () => {
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*animation:\s*none/);
  });

  it('pas de boucle à l’arrêt ; démarre à la lecture', () => {
    create();
    expect(loopRequests()).toBe(0);
    setPlaying(true);
    expect(loopRequests()).toBe(1);
    expect(loops()).toBe(1);
  });

  it('pose --ambient-bass / --ambient-mid dans [0,1] sur l’hôte', () => {
    create();
    setPlaying(true);
    for (let i = 1; i <= 30; i++) flush(i * 40);
    const bass = Number(prop('--ambient-bass'));
    const mid = Number(prop('--ambient-mid'));
    expect(bass).toBeGreaterThan(0);
    expect(mid).toBeGreaterThan(0);
    for (const v of [bass, mid]) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    level = 255;
    for (let i = 31; i <= 90; i++) flush(i * 40);
    expect(Number(prop('--ambient-bass'))).toBeLessThanOrEqual(1);
    expect(Number(prop('--ambient-mid'))).toBeLessThanOrEqual(1);
  });

  it('limite les mises à jour à ~30 par seconde (rAF à 60 Hz et 144 Hz)', () => {
    create();
    setPlaying(true);
    for (let i = 1; i <= 60; i++) flush(1000 + i * (1000 / 60));
    expect(reads).toBeLessThanOrEqual(31);
    expect(reads).toBeGreaterThanOrEqual(20);
    reads = 0;
    for (let i = 1; i <= 144; i++) flush(5000 + i * (1000 / 144));
    expect(reads).toBeLessThanOrEqual(31);
  });

  it('s’arrête à la pause (cancelAnimationFrame) et remet les variables à 0', () => {
    create();
    setPlaying(true);
    flush(100);
    flush(200);
    expect(Number(prop('--ambient-bass'))).toBeGreaterThan(0);
    setPlaying(false);
    expect(caf).toHaveBeenCalled();
    expect(loops()).toBe(0);
    expect(prop('--ambient-bass')).toBe('0');
    expect(prop('--ambient-mid')).toBe('0');
    const before = loopRequests();
    flush(300);
    expect(loopRequests()).toBe(before);
  });

  it('s’arrête à la destruction', () => {
    create();
    setPlaying(true);
    const tick = tickFn();
    fixture.destroy();
    expect([...pending.values()].filter((cb) => cb === tick)).toHaveLength(0);
    expect(caf).toHaveBeenCalled();
  });

  it('jamais deux boucles (lecture → pause → lecture, et effets répétés)', () => {
    create();
    setPlaying(true);
    fixture.detectChanges();
    flush(100);
    setPlaying(false);
    setPlaying(true);
    setPlaying(true);
    expect(loops()).toBe(1);
    for (let i = 0; i < 10; i++) {
      flush(200 + i * 40);
      expect(loops()).toBe(1);
    }
  });

  it('aucune boucle sous prefers-reduced-motion (variables à 0)', () => {
    reduced = true;
    create();
    setPlaying(true);
    expect(loopRequests()).toBe(0);
    expect(loops()).toBe(0);
    expect(prop('--ambient-bass')).toBe('0');
  });

  it('sans analyser : aucune lecture de données et variables inchangées (pas d’erreur)', () => {
    engine.analyser = null;
    create();
    setPlaying(true);
    expect(() => {
      for (let i = 1; i <= 5; i++) flush(i * 40);
    }).not.toThrow();
    expect(reads).toBe(0);
    expect(prop('--ambient-bass')).toBe('0');
  });

  it('non-régression : pas de boucle rAF tant qu’aucun analyser n’existe (lecture sans graphe audio)', () => {
    engine.analyser = null;
    create();
    setPlaying(true);
    for (let i = 1; i <= 5; i++) flush(i * 40);
    expect(loops()).toBe(0);
  });
});
