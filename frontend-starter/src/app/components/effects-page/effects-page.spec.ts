import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { EffectsPageComponent, STUDIO_TAB_KEY } from './effects-page';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { Router } from '@angular/router';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';
import { routes } from '../../routes';
import { authGuard } from '../../shared/guards/auth.guard';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { RECORD_STORE } from '../../shared/storage/record-store';
import { InMemoryRecordStore } from '../../shared/testing/in-memory-record-store';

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

  it("affiche le titre « Studio » et l'éditeur de courbe d'égalisation", async () => {
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Studio');
    expect(el.querySelector('app-equalizer-panel')).toBeNull();
    const eq = el.querySelector('app-eq-curve-editor');
    expect(eq).not.toBeNull();
    expect(eq!.querySelectorAll('[role="slider"]')).toHaveLength(10);
  });

  it("n'affiche plus de visualiseur sur la page", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('app-visualizer')).toBeNull();
    expect(el.querySelector('canvas')).toBeNull();
    expect(el.querySelector('app-eq-curve-editor')).not.toBeNull();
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
    const eq = el.querySelector('app-eq-curve-editor');
    expect(rack).not.toBeNull();
    expect(rack!.textContent).toContain('Pédalier');
    expect(eq!.compareDocumentPosition(rack!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  describe('parcours du signal', () => {
    const path = (el: HTMLElement) => el.querySelector('[aria-label="Parcours du signal"]') as HTMLElement;
    const steps = (el: HTMLElement) =>
      Array.from(path(el).querySelectorAll('li:not([aria-hidden="true"])')).map((li) => li.textContent!.trim());

    it('liste Entrée → Égaliseur → pédales → Sortie, flèches masquées', async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      expect(path(el).tagName).toBe('OL');
      expect(steps(el)).toEqual(['Entrée', 'Égaliseur', '0 pédale', 'Sortie']);
      expect(path(el).querySelectorAll('li[aria-hidden="true"]')).toHaveLength(3);
      // Le parcours précède l'éditeur de courbe.
      expect(path(el).compareDocumentPosition(el.querySelector('app-eq-curve-editor')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it('« 1 pédale » / « N pédales » selon les pédales ACTIVES (les contournées ne comptent pas)', async () => {
      const rack = TestBed.inject(EffectsRackService);
      const fixture = TestBed.createComponent(EffectsPageComponent);
      const el: HTMLElement = fixture.nativeElement;
      const render = async () => {
        fixture.detectChanges();
        await fixture.whenStable();
      };
      rack.add('compressor');
      await render();
      expect(steps(el)[2]).toBe('1 pédale');
      rack.add('delay');
      rack.add('reverb');
      await render();
      expect(steps(el)[2]).toBe('3 pédales');
      rack.setEnabled(rack.slots()[1].uid, false);
      await render();
      expect(steps(el)[2]).toBe('2 pédales');
      rack.setEnabled(rack.slots()[0].uid, false);
      await render();
      expect(steps(el)[2]).toBe('1 pédale');
    });
  });

  describe('F10 — section « Vitesse et ambiances »', () => {
    it('présente au-dessus de l\'égaliseur, avec le potentiomètre Vitesse et les 6 ambiances', async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      const pc = el.querySelector('app-playback-controls');
      const eq = el.querySelector('app-eq-curve-editor');
      expect(pc).not.toBeNull();
      expect(pc!.querySelector('h2')!.textContent!.trim()).toBe('Vitesse et ambiances');
      expect(pc!.querySelector('[role="slider"][aria-label="Vitesse"]')).not.toBeNull();
      expect(pc!.querySelectorAll('button.ambience')).toHaveLength(6);
      expect(pc!.compareDocumentPosition(eq!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // l'égaliseur garde ses 10 curseurs (le potentiomètre de vitesse n'y est pas compté)
      expect(eq!.querySelectorAll('[role="slider"]')).toHaveLength(10);
    });

    it('appliquer une ambiance met à jour le parcours du signal', async () => {
      vi.stubGlobal('confirm', vi.fn(() => true));
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      const lofi = Array.from(el.querySelectorAll('button.ambience')).find((b) => b.textContent!.includes('Lo-fi')) as HTMLButtonElement;
      lofi.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(TestBed.inject(EffectsRackService).slots()).toHaveLength(3);
      expect(el.querySelector('.step.accent')!.textContent!.trim()).toBe('3 pédales');
      vi.unstubAllGlobals();
    });
  });
  describe('F12 — section « Mes réglages »', () => {
    it('présente après le pédalier, avec son titre et le formulaire', async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      const presets = el.querySelector('app-user-presets');
      const rack = el.querySelector('app-effects-rack');
      expect(presets).not.toBeNull();
      expect(presets!.querySelector('h2')!.textContent!.trim()).toBe('Mes réglages');
      expect(rack!.compareDocumentPosition(presets!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(presets!.querySelector('button[type="submit"]')!.textContent!.trim()).toBe('Enregistrer');
    });

    it("sans IndexedDB (happy-dom) : message d'indisponibilité, pas d'erreur", async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const presets = (fixture.nativeElement as HTMLElement).querySelector('app-user-presets')!;
      if (typeof indexedDB === 'undefined') {
        expect(presets.textContent).toContain("La sauvegarde des réglages n'est pas disponible");
      }
      expect(presets.querySelector('[role="alert"]')).toBeNull();
    });

    it('avec un dépôt en mémoire : la section est utilisable', async () => {
      TestBed.overrideProvider(RECORD_STORE, { useValue: new InMemoryRecordStore() });
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const presets = (fixture.nativeElement as HTMLElement).querySelector('app-user-presets')!;
      expect(presets.textContent).not.toContain("n'est pas disponible");
      expect((presets.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(false);
    });
  });

  describe('UX4 — onglets', () => {
    const tabs = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const render = async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      return fixture;
    };

    it('tablist ARIA : 4 onglets reliés à leurs panneaux, roving tabindex, premier onglet par défaut', async () => {
      const fixture = await render();
      const el: HTMLElement = fixture.nativeElement;
      expect(tabs(el).map((t) => t.textContent!.trim().split(/\s+/)[0])).toEqual(['Ambiances', 'Égaliseur', 'Pédalier', 'Mes']);
      for (const t of tabs(el)) {
        const panel = el.querySelector(`#${t.getAttribute('aria-controls')}`)!;
        expect(panel.getAttribute('role')).toBe('tabpanel');
        expect(panel.getAttribute('aria-labelledby')).toBe(t.id);
      }
      expect(tabs(el).map((t) => t.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false']);
      expect(tabs(el).map((t) => t.tabIndex)).toEqual([0, -1, -1, -1]);
      expect((el.querySelector('#studio-panel-egaliseur') as HTMLElement).hidden).toBe(true);
    });

    it('flèches (en boucle), Début et Fin déplacent sélection et focus ; onglet mémorisé', async () => {
      const fixture = await render();
      const el: HTMLElement = fixture.nativeElement;
      const list = el.querySelector('[role="tablist"]')!;
      const press = async (key: string) => {
        list.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
      };
      await press('ArrowLeft');
      expect(tabs(el)[3].getAttribute('aria-selected')).toBe('true');
      expect(document.activeElement).toBe(tabs(el)[3]);
      expect(localStorage.getItem(STUDIO_TAB_KEY)).toBe('reglages');
      await press('ArrowRight');
      expect(tabs(el)[0].getAttribute('aria-selected')).toBe('true');
      await press('End');
      expect(tabs(el)[3].tabIndex).toBe(0);
      await press('Home');
      await press('ArrowRight');
      expect(tabs(el)[1].getAttribute('aria-selected')).toBe('true');
      expect((el.querySelector('#studio-panel-egaliseur') as HTMLElement).hidden).toBe(false);
    });

    it("restaure l'onglet mémorisé ; ?onglet= prime, valeur inconnue → premier onglet", async () => {
      localStorage.setItem(STUDIO_TAB_KEY, 'pedalier');
      let el: HTMLElement = (await render()).nativeElement;
      expect(tabs(el)[2].getAttribute('aria-selected')).toBe('true');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [EffectsPageComponent] });
      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/effects?onglet=egaliseur');
      el = (await render()).nativeElement;
      expect(tabs(el)[1].getAttribute('aria-selected')).toBe('true');
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [EffectsPageComponent] });
      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/effects?onglet=inconnu');
      el = (await render()).nativeElement;
      expect(tabs(el)[0].getAttribute('aria-selected')).toBe('true');
    });
  });

  describe('UX4 — interrupteur et historique', () => {
    it('« Effets activés » (role=switch) contourne la chaîne et se reflète', async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      const el: HTMLElement = fixture.nativeElement;
      const sw = el.querySelector<HTMLButtonElement>('[role="switch"]')!;
      expect(sw.textContent!.trim()).toBe('Effets activés');
      expect(sw.getAttribute('aria-checked')).toBe('true');
      sw.click();
      fixture.detectChanges();
      expect(TestBed.inject(AudioEngineService).bypassed()).toBe(true);
      expect(sw.getAttribute('aria-checked')).toBe('false');
    });

    it('Annuler/Rétablir : boutons désactivés à vide, Ctrl+Z hors champ texte, annonce', async () => {
      const fixture = TestBed.createComponent(EffectsPageComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      const el: HTMLElement = fixture.nativeElement;
      const undo = el.querySelector<HTMLButtonElement>('button[aria-label^="Annuler"]')!;
      const redo = el.querySelector<HTMLButtonElement>('button[aria-label^="Rétablir"]')!;
      expect(undo.disabled).toBe(true);
      expect(redo.disabled).toBe(true);
      const rack = TestBed.inject(EffectsRackService);
      rack.add('delay');
      fixture.detectChanges();
      await fixture.whenStable();
      expect(undo.disabled).toBe(false);
      // Dans un champ texte, Ctrl+Z appartient au champ.
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      expect(rack.slots()).toHaveLength(1);
      input.remove();
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      fixture.detectChanges();
      expect(rack.slots()).toHaveLength(0);
      expect(el.querySelector('.page-head [aria-live]')!.textContent).toContain('Annulé : ajout de');
      expect(redo.disabled).toBe(false);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', metaKey: true, shiftKey: true, bubbles: true }));
      expect(rack.slots()).toHaveLength(1);
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }));
      expect(rack.slots()).toHaveLength(1);
    });
  });
});
