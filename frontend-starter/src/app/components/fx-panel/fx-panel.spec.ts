import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { FxPanelComponent } from './fx-panel';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { FxPanelService } from '../../shared/services/fx-panel.service';
import { eqCurvePath } from '../../shared/audio/eq-curve';

@Component({ template: '<p class="studio">studio</p>' })
class DummyPageComponent {}

const FLAT = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

describe('FxPanelComponent', () => {
  let fixture: ComponentFixture<FxPanelComponent>;
  let el: HTMLElement;
  let panel: FxPanelService;
  let router: Router;
  let toggle: HTMLButtonElement;
  let equalizer: {
    enabled: ReturnType<typeof signal<boolean>>;
    gains: ReturnType<typeof signal<readonly number[]>>;
    preset: ReturnType<typeof signal<string>>;
    setEnabled: ReturnType<typeof vi.fn>;
  };
  let rack: { slots: ReturnType<typeof signal<readonly RackSlot[]>>; setEnabled: ReturnType<typeof vi.fn> };

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const aside = () => el.querySelector('aside') as HTMLElement;
  const rows = () => Array.from(el.querySelectorAll('.chain li')) as HTMLLIElement[];
  const links = () => Array.from(el.querySelectorAll('a')) as HTMLAnchorElement[];
  const linkByText = (t: string) => links().find((a) => a.textContent!.includes(t));
  const eqCheckbox = () =>
    Array.from(el.querySelectorAll('label')).find((l) => l.textContent!.includes("Activer l'égaliseur"))!
      .querySelector('input') as HTMLInputElement;

  beforeEach(() => {
    equalizer = {
      enabled: signal(true),
      gains: signal<readonly number[]>(FLAT),
      preset: signal('flat'),
      setEnabled: vi.fn((b: boolean) => equalizer.enabled.set(b)),
    };
    rack = {
      slots: signal<readonly RackSlot[]>([]),
      setEnabled: vi.fn((uid: string, b: boolean) =>
        rack.slots.update((s) => s.map((x) => (x.uid === uid ? { ...x, enabled: b } : x))),
      ),
    };
    TestBed.configureTestingModule({
      imports: [FxPanelComponent],
      providers: [
        provideRouter([{ path: 'effects', component: DummyPageComponent }]),
        { provide: EqualizerService, useValue: equalizer },
        { provide: EffectsRackService, useValue: rack },
      ],
    });
    panel = TestBed.inject(FxPanelService);
    router = TestBed.inject(Router);
    panel.openPanel();
    toggle = document.createElement('button');
    toggle.id = 'fx-toggle';
    document.body.appendChild(toggle);
    fixture = TestBed.createComponent(FxPanelComponent);
    el = fixture.nativeElement;
  });

  afterEach(() => {
    toggle.remove();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('structure', () => {
    beforeEach(async () => {
      await render();
    });

    it('aside#fx-panel étiqueté par le titre h2 « Effets »', () => {
      expect(aside().id).toBe('fx-panel');
      const id = aside().getAttribute('aria-labelledby')!;
      expect(id).toBeTruthy();
      const h2 = el.querySelector(`#${id}`) as HTMLElement;
      expect(h2.tagName).toBe('H2');
      expect(h2.textContent!.trim()).toBe('Effets');
    });

    it('le titre reçoit le focus à l’ouverture', () => {
      expect(document.activeElement).toBe(el.querySelector('h2'));
    });

    it('bouton « Fermer le panneau d’effets » : ferme et rend le focus à #fx-toggle', async () => {
      const close = el.querySelector('button[aria-label="Fermer le panneau d\'effets"]') as HTMLButtonElement;
      expect(close).not.toBeNull();
      expect(close.type).toBe('button');
      close.click();
      expect(panel.open()).toBe(false);
      expect(document.activeElement).toBe(toggle);
    });

    it('Échap dans le panneau : ferme et rend le focus à #fx-toggle', () => {
      eqCheckbox().focus();
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      eqCheckbox().dispatchEvent(e);
      expect(panel.open()).toBe(false);
      expect(document.activeElement).toBe(toggle);
    });

    it('« Ouvrir le Studio » : href /effects, ferme le panneau et navigue', async () => {
      const a = linkByText('Ouvrir le Studio')!;
      expect(a.getAttribute('href')).toBe('/effects');
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      await fixture.whenStable();
      expect(panel.open()).toBe(false);
      expect(router.url).toBe('/effects');
    });

    it('lien d’ajout d’effet vers /effects qui ferme aussi le panneau', async () => {
      const a = linkByText('Ajouter un effet')!;
      expect(a).toBeDefined();
      expect(a.getAttribute('href')).toBe('/effects');
      a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
      await fixture.whenStable();
      expect(panel.open()).toBe(false);
    });
  });

  describe('carte égaliseur', () => {
    it('affiche le nom du preset ou « Personnalisé »', async () => {
      await render();
      expect(el.querySelector('.card')!.textContent).toContain('Plat');
      equalizer.preset.set('bass');
      await render();
      expect(el.querySelector('.card')!.textContent).toContain('Basses +');
      equalizer.preset.set('custom');
      await render();
      expect(el.querySelector('.card')!.textContent).toContain('Personnalisé');
    });

    it('case « Activer l’égaliseur » reflète enabled et appelle setEnabled', async () => {
      await render();
      const cb = eqCheckbox();
      expect(cb.checked).toBe(true);
      cb.checked = false;
      cb.dispatchEvent(new Event('change'));
      expect(equalizer.setEnabled).toHaveBeenCalledWith(false);
      await render();
      expect(cb.checked).toBe(false);
      cb.checked = true;
      cb.dispatchEvent(new Event('change'));
      expect(equalizer.setEnabled).toHaveBeenLastCalledWith(true);
    });

    it('mini-courbe role="img" étiquetée, tracé = eqCurvePath(gains)', async () => {
      equalizer.gains.set([6, 5, 4, 2, 0, 0, 0, 0, 0, 0]);
      await render();
      const svg = el.querySelector('svg[role="img"]') as SVGElement;
      expect(svg).not.toBeNull();
      expect(svg.getAttribute('aria-label')).toBeTruthy();
      const path = svg.querySelector('path.line')!;
      expect(path.getAttribute('d')).toBe(eqCurvePath([6, 5, 4, 2, 0, 0, 0, 0, 0, 0], 280, 56));
    });
  });

  describe('chaîne', () => {
    it('vide : « Chaîne · 0 / 8 » et « Aucun effet. »', async () => {
      await render();
      expect(el.querySelector('.chain h3')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Chaîne · 0 / 8');
      expect(el.textContent).toContain('Aucun effet.');
      expect(rows().length).toBe(0);
    });

    it('un élément par slot dans l’ordre, avec nom et « Contourné » / « mix NN % »', async () => {
      rack.slots.set([
        { uid: 'u1', kind: 'reverb', enabled: true, mix: 0.35, params: {} },
        { uid: 'u2', kind: 'delay', enabled: false, mix: 0.5, params: {} },
        { uid: 'u3', kind: 'chorus', enabled: true, mix: 1, params: {} },
      ]);
      await render();
      expect(el.querySelector('.chain h3')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Chaîne · 3 / 8');
      expect(el.textContent).not.toContain('Aucun effet.');
      const r = rows();
      expect(r.map((li) => li.querySelector('b')!.textContent!.trim())).toEqual(['Réverbération', 'Écho', 'Chorus']);
      expect(r.map((li) => li.querySelector('small')!.textContent!.trim())).toEqual(['mix 35 %', 'Contourné', 'mix 100 %']);
    });

    it('case « Activer <nom> » → rack.setEnabled(uid, coché)', async () => {
      rack.slots.set([
        { uid: 'u1', kind: 'reverb', enabled: true, mix: 0.35, params: {} },
        { uid: 'u2', kind: 'delay', enabled: false, mix: 0.5, params: {} },
      ]);
      await render();
      const cb = (name: string) => el.querySelector(`input[aria-label="Activer ${name}"]`) as HTMLInputElement;
      expect(cb('Réverbération').checked).toBe(true);
      expect(cb('Écho').checked).toBe(false);
      cb('Écho').checked = true;
      cb('Écho').dispatchEvent(new Event('change'));
      expect(rack.setEnabled).toHaveBeenCalledWith('u2', true);
      cb('Réverbération').checked = false;
      cb('Réverbération').dispatchEvent(new Event('change'));
      expect(rack.setEnabled).toHaveBeenCalledWith('u1', false);
      await render();
      expect(rows()[0].querySelector('small')!.textContent!.trim()).toBe('Contourné');
      expect(rows()[1].querySelector('small')!.textContent!.trim()).toBe('mix 50 %');
    });
  });

  describe('UX2 : retour du focus au bouton FX visible', () => {
    let mobile: HTMLButtonElement;
    const visible = (b: HTMLElement, v: boolean) =>
      Object.defineProperty(b, 'getClientRects', { value: () => (v ? [{ width: 40, height: 40 }] : []), configurable: true });
    const escape = () =>
      eqCheckbox().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

    beforeEach(async () => {
      toggle.setAttribute('aria-controls', 'fx-panel');
      mobile = document.createElement('button');
      mobile.id = 'fx-toggle-mobile';
      mobile.setAttribute('aria-controls', 'fx-panel');
      document.body.appendChild(mobile);
      await render();
    });
    afterEach(() => mobile.remove());

    it('bureau (barre visible, bouton mobile absent de la mise en page) : focus sur #fx-toggle', () => {
      visible(toggle, true);
      visible(mobile, false);
      escape();
      expect(panel.open()).toBe(false);
      expect(document.activeElement).toBe(toggle);
    });

    it('mobile (barre masquée) : focus sur #fx-toggle-mobile', () => {
      visible(toggle, false);
      visible(mobile, true);
      escape();
      expect(panel.open()).toBe(false);
      expect(document.activeElement).toBe(mobile);
    });

    it('bouton Fermer : même règle (mobile → #fx-toggle-mobile)', () => {
      visible(toggle, false);
      visible(mobile, true);
      (el.querySelector('button[aria-label="Fermer le panneau d\'effets"]') as HTMLButtonElement).click();
      expect(document.activeElement).toBe(mobile);
    });

    it('mobile sans barre de lecture dans le DOM : focus sur #fx-toggle-mobile', () => {
      toggle.remove();
      visible(mobile, true);
      escape();
      expect(document.activeElement).toBe(mobile);
    });

    it('aucun bouton visible : repli sur #fx-toggle sans erreur', () => {
      visible(toggle, false);
      visible(mobile, false);
      expect(() => escape()).not.toThrow();
      expect(document.activeElement).toBe(toggle);
    });

    it('aucun bouton FX du tout : pas d’erreur', () => {
      toggle.remove();
      mobile.remove();
      expect(() => escape()).not.toThrow();
      expect(panel.open()).toBe(false);
    });

    it('l’aside lui-même (id fx-panel) n’est pas pris pour un bouton', () => {
      visible(toggle, true);
      escape();
      expect(document.activeElement).not.toBe(aside());
    });
  });
});
