import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { EqCurveEditorComponent } from './eq-curve-editor';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { eqCurvePath } from '../../shared/audio/eq-curve';
import { EQ_PRESETS } from '../../shared/audio/effects/equalizer-bands';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';

const MINUS = '−';
const LABELS = ['31', '62', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'];

describe('EqCurveEditorComponent', () => {
  let fixture: ComponentFixture<EqCurveEditorComponent>;
  let el: HTMLElement;
  let eq: EqualizerService;
  let restore: () => void;
  let captured: Set<number>;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const handles = () => Array.from(el.querySelectorAll<HTMLElement>('.handle[role="slider"]'));
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === text) as HTMLButtonElement;
  const checkbox = () => el.querySelector('input[type="checkbox"]') as HTMLInputElement;
  const key = async (h: HTMLElement, k: string) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
    h.dispatchEvent(e);
    await render();
    return e;
  };
  const pointer = async (h: HTMLElement, type: string, clientY: number, init: PointerEventInit = {}) => {
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, button: 0, clientY, ...init });
    h.dispatchEvent(e);
    await render();
    return e;
  };
  /** La scène mesure 220 px de haut à partir de y = 100. */
  const mockStage = () =>
    vi.spyOn(el.querySelector('.stage') as HTMLElement, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      left: 0,
      width: 480,
      height: 220,
      bottom: 320,
      right: 480,
      x: 0,
      y: 100,
      toJSON: () => ({}),
    } as DOMRect);

  beforeEach(async () => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    captured = new Set();
    vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation((id: number) => void captured.add(id));
    vi.spyOn(HTMLElement.prototype, 'releasePointerCapture').mockImplementation((id: number) => void captured.delete(id));
    vi.spyOn(HTMLElement.prototype, 'hasPointerCapture').mockImplementation((id: number) => captured.has(id));
    TestBed.configureTestingModule({ imports: [EqCurveEditorComponent] });
    eq = TestBed.inject(EqualizerService);
    fixture = TestBed.createComponent(EqCurveEditorComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('titre h2 « Égaliseur 10 bandes » qui nomme la section', () => {
    const h2 = el.querySelector('h2')!;
    expect(h2.textContent!.trim()).toBe('Égaliseur 10 bandes');
    expect(el.querySelector('section')!.getAttribute('aria-labelledby')).toBe(h2.id);
  });

  describe('presets', () => {
    const group = () => el.querySelector('[role="group"][aria-label="Presets d\'égalisation"]') as HTMLElement;
    const presetButtons = () => Array.from(group().querySelectorAll('button'));

    it('un bouton par preset avec aria-pressed, « Plat » enfoncé au départ', () => {
      expect(group()).not.toBeNull();
      expect(presetButtons().map((b) => b.textContent!.trim())).toEqual(
        Object.values(EQ_PRESETS).map((p) => p.label),
      );
      expect(presetButtons().map((b) => b.getAttribute('aria-pressed'))).toEqual(
        Object.keys(EQ_PRESETS).map((n) => String(n === 'flat')),
      );
      expect(presetButtons().every((b) => b.type === 'button')).toBe(true);
    });

    it('cliquer un preset → applyPreset, bouton enfoncé et courbe mise à jour', async () => {
      const spy = vi.spyOn(eq, 'applyPreset');
      button('Rock').click();
      await render();
      expect(spy).toHaveBeenCalledWith('rock');
      expect(button('Rock').getAttribute('aria-pressed')).toBe('true');
      expect(button('Plat').getAttribute('aria-pressed')).toBe('false');
      expect(handles().map((h) => Number(h.getAttribute('aria-valuenow')))).toEqual([...EQ_PRESETS.rock.gains]);
      expect(el.querySelector('path.curve')!.getAttribute('d')).toBe(eqCurvePath(EQ_PRESETS.rock.gains, 1000, 220));
    });

    it('« Personnalisé » affiché seulement après un réglage manuel, aucun preset enfoncé', async () => {
      expect(el.textContent).not.toContain('Personnalisé');
      await key(handles()[3], 'ArrowUp');
      expect(eq.preset()).toBe('custom');
      expect(el.querySelector('.custom')!.textContent!.trim()).toBe('Personnalisé');
      expect(presetButtons().some((b) => b.getAttribute('aria-pressed') === 'true')).toBe(false);
    });
  });

  it('case « Activer l\'égaliseur » → setEnabled', async () => {
    const spy = vi.spyOn(eq, 'setEnabled');
    expect(checkbox().checked).toBe(true);
    expect(checkbox().closest('label')!.textContent).toContain("Activer l'égaliseur");
    checkbox().checked = false;
    checkbox().dispatchEvent(new Event('change'));
    await render();
    expect(spy).toHaveBeenCalledWith(false);
    expect(eq.enabled()).toBe(false);
  });

  it('« Réinitialiser » → reset', async () => {
    eq.applyPreset('bass');
    await render();
    const spy = vi.spyOn(eq, 'reset');
    button('Réinitialiser').click();
    await render();
    expect(spy).toHaveBeenCalled();
    expect(eq.gains().every((g) => g === 0)).toBe(true);
  });

  it('courbe = eqCurvePath des gains, aire fermée en bas', async () => {
    eq.setGain(0, 6);
    eq.setGain(9, -6);
    await render();
    const d = eqCurvePath(eq.gains(), 1000, 220);
    expect(el.querySelector('path.curve')!.getAttribute('d')).toBe(d);
    expect(el.querySelector('path.area')!.getAttribute('d')).toBe(`${d} L 1000 220 L 0 220 Z`);
    expect(el.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  describe('poignées', () => {
    it('10 sliders nommés « Bande <label> Hz », −12…12, focusables', () => {
      expect(handles()).toHaveLength(10);
      expect(handles().map((h) => h.getAttribute('aria-label'))).toEqual(LABELS.map((l) => `Bande ${l} Hz`));
      for (const h of handles()) {
        expect(h.getAttribute('aria-valuemin')).toBe('-12');
        expect(h.getAttribute('aria-valuemax')).toBe('12');
        expect(h.getAttribute('aria-valuenow')).toBe('0');
        expect(h.getAttribute('aria-valuetext')).toBe('0 dB');
        expect(h.getAttribute('tabindex')).toBe('0');
        expect(h.getAttribute('aria-orientation')).toBe('vertical');
      }
    });

    it('aria-valuetext « +3 dB » / « −6 dB » (U+2212) et échelle visible', async () => {
      eq.setGain(1, 3);
      eq.setGain(2, -6);
      eq.setGain(3, -2.5);
      await render();
      expect(handles()[1].getAttribute('aria-valuetext')).toBe('+3 dB');
      expect(handles()[2].getAttribute('aria-valuetext')).toBe(`${MINUS}6 dB`);
      expect(handles()[3].getAttribute('aria-valuetext')).toBe(`${MINUS}2.5 dB`);
      expect(handles()[2].getAttribute('aria-valuenow')).toBe('-6');
      const vals = Array.from(el.querySelectorAll('.scale .val')).map((v) => v.textContent!.trim());
      expect(vals.slice(0, 4)).toEqual(['0 dB', '+3 dB', `${MINUS}6 dB`, `${MINUS}2.5 dB`]);
    });

    it('position : centre de colonne en x, gain en y (0 dB au milieu, +12 en haut)', async () => {
      eq.setGain(0, 12);
      eq.setGain(1, -12);
      await render();
      expect(handles()[0].style.left).toBe('5%');
      expect(handles()[9].style.left).toBe('95%');
      expect(handles()[0].style.top).toBe('0%');
      expect(handles()[1].style.top).toBe('100%');
      expect(handles()[2].style.top).toBe('50%');
    });

    it('poignées sans chevauchement à la largeur minimale (480 px, cibles de 44 px)', () => {
      const c = fixture.componentInstance;
      const gap = ((c.leftPercent(1) - c.leftPercent(0)) / 100) * 480;
      expect(gap).toBeGreaterThanOrEqual(44);
    });

    it.each([
      ['ArrowUp', 0.5],
      ['ArrowRight', 0.5],
      ['ArrowDown', -0.5],
      ['ArrowLeft', -0.5],
      ['PageUp', 3],
      ['PageDown', -3],
      ['Home', -12],
      ['End', 12],
    ])('clavier %s → %d dB, preventDefault', async (k, expected) => {
      const spy = vi.spyOn(eq, 'setGain');
      const e = await key(handles()[4], k);
      expect(spy).toHaveBeenCalledWith(4, expected);
      expect(e.defaultPrevented).toBe(true);
      expect(handles()[4].getAttribute('aria-valuenow')).toBe(String(expected));
    });

    it('clavier : bornes ±12 et touches non gérées laissées au navigateur', async () => {
      eq.setGain(0, 11);
      await render();
      const spy = vi.spyOn(eq, 'setGain');
      await key(handles()[0], 'PageUp');
      expect(eq.gains()[0]).toBe(12);
      await key(handles()[0], 'ArrowUp');
      expect(spy).toHaveBeenCalledTimes(1);
      const tab = await key(handles()[0], 'Tab');
      expect(tab.defaultPrevented).toBe(false);
    });

    it('double-clic → 0 dB', async () => {
      eq.setGain(5, 7);
      await render();
      handles()[5].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await render();
      expect(eq.gains()[5]).toBe(0);
    });

    it('glisser vertical : position du pointeur → gain arrondi au demi-dB, borné', async () => {
      mockStage();
      const h = handles()[2];
      const down = await pointer(h, 'pointerdown', 210);
      expect(down.defaultPrevented).toBe(true);
      expect(captured.has(7)).toBe(true);
      expect(document.activeElement).toBe(h);
      await pointer(h, 'pointermove', 100); // haut de la scène
      expect(eq.gains()[2]).toBe(12);
      await pointer(h, 'pointermove', 155); // quart supérieur → +6
      expect(eq.gains()[2]).toBe(6);
      await pointer(h, 'pointermove', 266.5); // ≈ −5.9 → −6
      expect(eq.gains()[2]).toBe(-6);
      await pointer(h, 'pointermove', 1000); // sous la scène
      expect(eq.gains()[2]).toBe(-12);
      await pointer(h, 'pointerup', 1000);
      expect(captured.size).toBe(0);
      await pointer(h, 'pointermove', 100);
      expect(eq.gains()[2]).toBe(-12);
      // Les autres bandes ne bougent pas.
      expect(eq.gains().filter((_, i) => i !== 2).every((g) => g === 0)).toBe(true);
    });

    it("glisser : pas d'appel à setGain tant que le demi-dB ne change pas", async () => {
      mockStage();
      const h = handles()[0];
      await pointer(h, 'pointerdown', 210);
      const spy = vi.spyOn(eq, 'setGain');
      for (let y = 210; y >= 205; y -= 0.5) await pointer(h, 'pointermove', y);
      // 5 px ≈ 0,55 dB : au plus 2 changements.
      expect(spy.mock.calls.length).toBeLessThanOrEqual(2);
    });

    it('glisser : saisir la poignée hors de son centre ne fait pas sauter la valeur', async () => {
      mockStage();
      const h = handles()[0]; // 0 dB → centre à y = 210
      await pointer(h, 'pointerdown', 220); // 10 px sous le centre, dans la cible de 44 px
      await pointer(h, 'pointermove', 220); // aucun déplacement
      expect(eq.gains()[0]).toBe(0);
    });

    it('pointercancel termine le glisser', async () => {
      mockStage();
      const h = handles()[1];
      await pointer(h, 'pointerdown', 210);
      await pointer(h, 'pointercancel', 210);
      expect(captured.size).toBe(0);
      await pointer(h, 'pointermove', 100);
      expect(eq.gains()[1]).toBe(0);
    });

    it('lostpointercapture termine le glisser', async () => {
      mockStage();
      const h = handles()[1];
      await pointer(h, 'pointerdown', 210);
      captured.clear();
      h.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 7 }));
      await pointer(h, 'pointermove', 100, { buttons: 0 });
      expect(eq.gains()[1]).toBe(0);
    });

    it('pointermove sur une autre poignée que celle saisie : ignoré', async () => {
      mockStage();
      await pointer(handles()[0], 'pointerdown', 210);
      await pointer(handles()[1], 'pointermove', 100);
      expect(eq.gains()[1]).toBe(0);
    });

    it('égaliseur désactivé : grisé mais toujours réglable', async () => {
      eq.setEnabled(false);
      await render();
      expect(el.querySelector('section')!.classList).toContain('off');
      expect(handles()[0].getAttribute('tabindex')).toBe('0');
      expect(handles()[0].hasAttribute('aria-disabled')).toBe(false);
      await key(handles()[0], 'ArrowUp');
      expect(eq.gains()[0]).toBe(0.5);
    });
  });
});
