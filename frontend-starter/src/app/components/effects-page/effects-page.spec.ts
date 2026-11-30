import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { EffectsPageComponent } from './effects-page';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';
import { routes } from '../../routes';
import { authGuard } from '../../shared/guards/auth.guard';

describe('EffectsPageComponent', () => {
  let restore: () => void;

  beforeEach(() => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ imports: [EffectsPageComponent] });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('affiche un titre et le panneau égaliseur', async () => {
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('h1')?.textContent).toContain('Effets');
    expect(el.querySelector('app-equalizer-panel')).not.toBeNull();
    expect(el.querySelectorAll('input[type="range"]')).toHaveLength(10);
  });

  it("affiche le visualiseur au-dessus de l'égaliseur", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const viz = el.querySelector('app-visualizer');
    const eq = el.querySelector('app-equalizer-panel');
    expect(viz).not.toBeNull();
    expect(viz!.querySelector('canvas[role="img"]')).not.toBeNull();
    expect(viz!.compareDocumentPosition(eq!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("la route 'effects' charge la page et est protégée par authGuard", () => {
    const route = routes.find((r) => r.path === 'effects');
    expect(route).toBeDefined();
    expect(route!.component).toBe(EffectsPageComponent);
    expect(route!.canActivate).toContain(authGuard);
    // déclarée avant le joker
    expect(routes.indexOf(route!)).toBeLessThan(routes.findIndex((r) => r.path === '**'));
  });

  it("affiche le pédalier sous l'égaliseur", async () => {
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    const rack = el.querySelector('app-effects-rack');
    const eq = el.querySelector('app-equalizer-panel');
    expect(rack).not.toBeNull();
    expect(rack!.textContent).toContain('Pédalier');
    expect(eq!.compareDocumentPosition(rack!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
