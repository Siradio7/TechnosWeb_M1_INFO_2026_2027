import { describe, it, expect, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { BreakpointService, MOBILE_QUERY } from './breakpoint.service';

/** Double de MediaQueryList pilotable. */
function fakeMql(matches: boolean) {
  const listeners = new Set<(e: MediaQueryListEvent) => void>();
  const mql = {
    matches,
    media: MOBILE_QUERY,
    addEventListener: vi.fn((_t: string, l: (e: MediaQueryListEvent) => void) => listeners.add(l)),
    removeEventListener: vi.fn((_t: string, l: (e: MediaQueryListEvent) => void) => listeners.delete(l)),
    fire(m: boolean) {
      mql.matches = m;
      for (const l of [...listeners]) l({ matches: m } as MediaQueryListEvent);
    },
    listeners,
  };
  return mql;
}

describe('BreakpointService (UX2)', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('requête média : (max-width: 720px)', () => {
    expect(MOBILE_QUERY).toBe('(max-width: 720px)');
  });

  it('interroge matchMedia avec la requête mobile', () => {
    const mm = vi.fn(() => fakeMql(false));
    vi.stubGlobal('matchMedia', mm);
    TestBed.inject(BreakpointService);
    expect(mm).toHaveBeenCalledWith('(max-width: 720px)');
  });

  it('valeur initiale : vrai si la requête correspond', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => fakeMql(true)));
    expect(TestBed.inject(BreakpointService).isMobile()).toBe(true);
  });

  it('valeur initiale : faux si la requête ne correspond pas', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => fakeMql(false)));
    expect(TestBed.inject(BreakpointService).isMobile()).toBe(false);
  });

  it('suit les changements de la requête (bureau → mobile → bureau)', () => {
    const mql = fakeMql(false);
    vi.stubGlobal('matchMedia', vi.fn(() => mql));
    const s = TestBed.inject(BreakpointService);
    mql.fire(true);
    expect(s.isMobile()).toBe(true);
    mql.fire(false);
    expect(s.isMobile()).toBe(false);
  });

  it('faux sans matchMedia, sans erreur', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(TestBed.inject(BreakpointService).isMobile()).toBe(false);
  });

  it('tolère un MediaQueryList sans addEventListener (ancien navigateur)', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    expect(TestBed.inject(BreakpointService).isMobile()).toBe(true);
    expect(() => TestBed.resetTestingModule()).not.toThrow();
  });

  it('retire son écouteur à la destruction de l’injecteur', () => {
    const mql = fakeMql(false);
    vi.stubGlobal('matchMedia', vi.fn(() => mql));
    TestBed.inject(BreakpointService);
    expect(mql.listeners.size).toBe(1);
    const l = mql.addEventListener.mock.calls[0][1];
    TestBed.resetTestingModule();
    expect(mql.removeEventListener).toHaveBeenCalledWith('change', l);
    expect(mql.listeners.size).toBe(0);
  });

  it('isMobile est en lecture seule (pas de set exposé)', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => fakeMql(false)));
    const s = TestBed.inject(BreakpointService);
    expect((s.isMobile as unknown as { set?: unknown }).set).toBeUndefined();
  });
});
