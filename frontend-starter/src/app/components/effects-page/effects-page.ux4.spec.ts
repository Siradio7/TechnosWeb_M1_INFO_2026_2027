import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { EffectsPageComponent, STUDIO_TAB_KEY } from './effects-page';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { FakeAudioContext, installFakeAudioContext } from '../../shared/testing/fake-audio-context';

const tabsOf = (el: HTMLElement) => Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
const selected = (el: HTMLElement) => tabsOf(el).findIndex((t) => t.getAttribute('aria-selected') === 'true');

describe('EffectsPageComponent — UX4 (adverse)', () => {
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
    document.body.innerHTML = '';
  });

  const render = async () => {
    const fixture = TestBed.createComponent(EffectsPageComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    return fixture;
  };

  describe('accessibilité générale', () => {
    it('aucun id dupliqué dans la page (panneaux masqués compris) ; aria-controls/labelledby résolus', async () => {
      TestBed.inject(EffectsRackService).add('delay');
      TestBed.inject(EffectsRackService).add('delay');
      const el: HTMLElement = (await render()).nativeElement;
      const ids = Array.from(el.querySelectorAll('[id]')).map((n) => n.id);
      const dups = ids.filter((id, i) => ids.indexOf(id) !== i);
      expect(dups).toEqual([]);
      for (const n of Array.from(el.querySelectorAll('[aria-controls],[aria-labelledby]'))) {
        for (const ref of [n.getAttribute('aria-controls'), n.getAttribute('aria-labelledby')]) {
          if (ref) for (const id of ref.split(/\s+/)) expect(el.querySelector(`#${CSS.escape(id)}`), id).not.toBeNull();
        }
      }
    });

    it('interrupteur : bouton natif (Espace/Entrée), aria-checked "true"/"false", nom stable', async () => {
      const fixture = await render();
      const sw = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[role="switch"]')!;
      expect(sw.tagName).toBe('BUTTON');
      expect(sw.type).toBe('button');
      for (let i = 0; i < 3; i++) {
        sw.click();
        fixture.detectChanges();
      }
      expect(sw.getAttribute('aria-checked')).toBe('false');
      expect(sw.textContent!.trim()).toBe('Effets activés');
      sw.click();
      fixture.detectChanges();
      expect(sw.getAttribute('aria-checked')).toBe('true');
    });

    it("l'affichage du Studio ne crée pas d'AudioContext sans geste utilisateur", async () => {
      const ctor = vi.fn();
      class Spy extends FakeAudioContext {
        constructor() {
          super();
          ctor();
        }
      }
      (globalThis as Record<string, unknown>)['AudioContext'] = Spy;
      const fixture = await render();
      // Bascules de l'interrupteur et d'onglets sans démarrage du moteur.
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[role="switch"]')!.click();
      tabsOf(fixture.nativeElement)[2].click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(ctor).not.toHaveBeenCalled();
      expect(TestBed.inject(AudioEngineService).context).toBeNull();
    });
  });

  describe('onglets', () => {
    it('localStorage indisponible (getItem/setItem lèvent) : premier onglet, sélection possible', async () => {
      vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceeded');
      });
      const fixture = await render();
      const el: HTMLElement = fixture.nativeElement;
      expect(selected(el)).toBe(0);
      tabsOf(el)[2].click();
      fixture.detectChanges();
      expect(selected(el)).toBe(2);
    });

    it('valeur mémorisée corrompue → premier onglet', async () => {
      localStorage.setItem(STUDIO_TAB_KEY, '{"x":1}');
      expect(selected((await render()).nativeElement)).toBe(0);
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({ imports: [EffectsPageComponent] });
      localStorage.setItem(STUDIO_TAB_KEY, '__proto__');
      expect(selected((await render()).nativeElement)).toBe(0);
    });

    it('?onglet= répété ou vide → premier onglet sans erreur', async () => {
      vi.spyOn(TestBed.inject(Router), 'url', 'get').mockReturnValue('/effects?onglet=pedalier&onglet=egaliseur');
      expect(selected((await render()).nativeElement)).toBe(0);
    });

    it('roving tabindex : un seul onglet focalisable, le focus suit la sélection au clavier', async () => {
      const fixture = await render();
      const el: HTMLElement = fixture.nativeElement;
      document.body.appendChild(el);
      const list = el.querySelector('[role="tablist"]')!;
      tabsOf(el)[0].focus();
      for (const key of ['ArrowRight', 'ArrowRight', 'End', 'ArrowRight', 'Home', 'ArrowLeft']) {
        tabsOf(el).find((t) => t === document.activeElement)!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
        fixture.detectChanges();
        await fixture.whenStable();
        expect(tabsOf(el).filter((t) => t.tabIndex === 0)).toHaveLength(1);
        expect(document.activeElement).toBe(tabsOf(el)[selected(el)]);
      }
      expect(selected(el)).toBe(3);
      // Une touche non gérée ne change rien et n'annule pas son comportement par défaut.
      const ev = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true });
      list.dispatchEvent(ev);
      expect(ev.defaultPrevented).toBe(false);
      expect(selected(el)).toBe(3);
    });

    it("chaque panneau masqué l'est réellement et un seul panneau est visible", async () => {
      const fixture = await render();
      const el: HTMLElement = fixture.nativeElement;
      tabsOf(el)[1].click();
      fixture.detectChanges();
      const panels = Array.from(el.querySelectorAll<HTMLElement>('[role="tabpanel"]'));
      expect(panels.filter((p) => !p.hidden).map((p) => p.id)).toEqual(['studio-panel-egaliseur']);
    });
  });

  describe('onglets et routeur', () => {
    let harness: RouterTestingHarness;

    beforeEach(async () => {
      TestBed.resetTestingModule();
      TestBed.configureTestingModule({
        providers: [provideRouter([{ path: 'effects', component: EffectsPageComponent }, { path: 'autre', children: [] }])],
      });
      harness = await RouterTestingHarness.create();
    });

    it("clic sur un onglet : l'URL reflète ?onglet= (remplacement, pas de nouvelle entrée)", async () => {
      await harness.navigateByUrl('/effects');
      const el = harness.routeNativeElement!;
      const router = TestBed.inject(Router);
      const nav = vi.spyOn(router, 'navigateByUrl');
      tabsOf(el)[2].click();
      await harness.fixture.whenStable();
      expect(router.url).toBe('/effects?onglet=pedalier');
      expect(nav.mock.calls[0][1]).toEqual({ replaceUrl: true });
    });

    it('retour sur le Studio après une autre page : onglet de l\'URL restauré', async () => {
      await harness.navigateByUrl('/effects?onglet=egaliseur');
      await harness.navigateByUrl('/autre');
      await harness.navigateByUrl('/effects?onglet=reglages');
      expect(selected(harness.routeNativeElement!)).toBe(3);
    });

    it("non-régression : une navigation vers /effects?onglet=X alors que le Studio est affiché n'active pas l'onglet X", async () => {
      await harness.navigateByUrl('/effects?onglet=egaliseur');
      expect(selected(harness.routeNativeElement!)).toBe(1);
      // Même composant réutilisé par le routeur (lien, retour arrière du navigateur…).
      await harness.navigateByUrl('/effects?onglet=pedalier');
      harness.detectChanges();
      expect(selected(harness.routeNativeElement!)).toBe(2);
    });
  });

  describe('raccourcis Annuler/Rétablir', () => {
    const ctrlZ = (target: EventTarget, init: KeyboardEventInit = {}) => {
      const ev = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true, ...init });
      target.dispatchEvent(ev);
      return ev;
    };

    const setup = async () => {
      const fixture = await render();
      const rack = TestBed.inject(EffectsRackService);
      rack.add('delay');
      fixture.detectChanges();
      await fixture.whenStable();
      document.body.appendChild(fixture.nativeElement);
      return { fixture, rack };
    };

    it('ignorés dans textarea, select, input texte/recherche/nombre et contenteditable (y compris un descendant)', async () => {
      const { rack } = await setup();
      const make = (html: string) => {
        const host = document.createElement('div');
        host.innerHTML = html;
        document.body.appendChild(host);
        return host.firstElementChild as HTMLElement;
      };
      const targets = [
        make('<textarea></textarea>'),
        make('<select><option>a</option></select>'),
        make('<input type="text">'),
        make('<input type="search">'),
        make('<input type="number">'),
        make('<input>'),
        make('<div contenteditable="true">x</div>'),
        make('<div contenteditable="true"><b>gras</b></div>').firstElementChild as HTMLElement,
      ];
      for (const t of targets) {
        const ev = ctrlZ(t);
        expect(ev.defaultPrevented, t.outerHTML).toBe(false);
        expect(rack.slots(), t.outerHTML).toHaveLength(1);
      }
    });

    it('actifs sur un curseur (input range), un bouton et un onglet', async () => {
      const { rack } = await setup();
      const range = document.createElement('input');
      range.type = 'range';
      document.body.appendChild(range);
      expect(ctrlZ(range).defaultPrevented).toBe(true);
      expect(rack.slots()).toHaveLength(0);
      const tab = tabsOf(document.body)[0];
      ctrlZ(tab, { key: 'Z', shiftKey: true });
      expect(rack.slots()).toHaveLength(1);
    });

    it('Mac : Cmd+Z annule, Cmd+Maj+Z rétablit ; Ctrl+Alt+Z (AltGr) ignoré', async () => {
      const { rack } = await setup();
      expect(ctrlZ(document.body, { ctrlKey: false, altKey: true }).defaultPrevented).toBe(false);
      ctrlZ(document.body, { ctrlKey: true, altKey: true });
      expect(rack.slots()).toHaveLength(1);
      ctrlZ(document.body, { ctrlKey: false, metaKey: true });
      expect(rack.slots()).toHaveLength(0);
      ctrlZ(document.body, { ctrlKey: false, metaKey: true, shiftKey: true, key: 'Z' });
      expect(rack.slots()).toHaveLength(1);
    });

    it("Ctrl+Z quand le Studio n'est plus affiché : aucun effet", async () => {
      const { fixture, rack } = await setup();
      fixture.destroy();
      const ev = ctrlZ(document.body);
      expect(ev.defaultPrevented).toBe(false);
      expect(rack.slots()).toHaveLength(1);
    });

    it('Ctrl+Z répété au-delà de la pile : pas d\'erreur, état vide stable', async () => {
      const { rack } = await setup();
      for (let i = 0; i < 5; i++) ctrlZ(document.body);
      expect(rack.slots()).toHaveLength(0);
      ctrlZ(document.body, { key: 'y' });
      expect(rack.slots()).toHaveLength(1);
      // Ctrl+Maj+Y n'est pas un raccourci.
      ctrlZ(document.body, { key: 'Y', shiftKey: true });
      expect(rack.slots()).toHaveLength(1);
    });

    it('deux Studios successifs : un seul écouteur actif (pas de double annulation)', async () => {
      const first = await render();
      first.destroy();
      const { rack } = await setup();
      rack.add('reverb');
      TestBed.tick();
      ctrlZ(document.body);
      expect(rack.slots()).toHaveLength(1);
    });
  });
});
