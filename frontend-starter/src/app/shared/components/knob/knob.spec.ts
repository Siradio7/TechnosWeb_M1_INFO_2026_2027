import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { KnobComponent } from './knob';

@Component({
  imports: [KnobComponent],
  template: `
    <app-knob
      [value]="value()"
      [min]="min()"
      [max]="max()"
      [step]="step()"
      [defaultValue]="defaultValue()"
      [label]="'Seuil'"
      [valueText]="value() + ' dB'"
      [disabled]="disabled()"
      (valueChange)="onChange($event)"
    />
  `,
})
class HostComponent {
  readonly value = signal(0);
  readonly min = signal(-60);
  readonly max = signal(0);
  readonly step = signal(1);
  readonly defaultValue = signal<number | null>(-24);
  readonly disabled = signal(false);
  /** Si vrai, la valeur émise est réinjectée (composant contrôlé). */
  feedback = true;
  readonly emitted: number[] = [];
  onChange(v: number): void {
    this.emitted.push(v);
    if (this.feedback) this.value.set(v);
  }
}

describe('KnobComponent', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  let dial: HTMLElement;
  let captured: Set<number>;

  const render = () => fixture.detectChanges();
  const key = (k: string, extra: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...extra });
    dial.dispatchEvent(e);
    render();
    return e;
  };
  const pointer = (type: string, clientY: number, init: PointerEventInit = {}) => {
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, button: 0, clientY, ...init });
    dial.dispatchEvent(e);
    render();
    return e;
  };

  beforeEach(() => {
    captured = new Set();
    vi.spyOn(HTMLElement.prototype, 'setPointerCapture').mockImplementation((id: number) => void captured.add(id));
    vi.spyOn(HTMLElement.prototype, 'releasePointerCapture').mockImplementation((id: number) => void captured.delete(id));
    vi.spyOn(HTMLElement.prototype, 'hasPointerCapture').mockImplementation((id: number) => captured.has(id));
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    host.value.set(-24);
    render();
    dial = fixture.nativeElement.querySelector('[role="slider"]');
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('accessibilité', () => {
    it('role slider, tabindex 0, nom et valeurs ARIA', () => {
      expect(dial.getAttribute('tabindex')).toBe('0');
      expect(dial.getAttribute('aria-label')).toBe('Seuil');
      expect(dial.getAttribute('aria-valuemin')).toBe('-60');
      expect(dial.getAttribute('aria-valuemax')).toBe('0');
      expect(dial.getAttribute('aria-valuenow')).toBe('-24');
      expect(dial.getAttribute('aria-valuetext')).toBe('-24 dB');
      expect(dial.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
      // Libellé et valeur visibles, masqués aux lecteurs d'écran (déjà portés par le slider).
      const host = fixture.nativeElement.querySelector('app-knob') as HTMLElement;
      expect(host.querySelector('.label')!.textContent!.trim()).toBe('Seuil');
      expect(host.querySelector('.text')!.textContent!.trim()).toBe('-24 dB');
    });

    it('désactivé : pas de tabindex, aria-disabled', () => {
      host.disabled.set(true);
      render();
      expect(dial.hasAttribute('tabindex')).toBe(false);
      expect(dial.getAttribute('aria-disabled')).toBe('true');
      expect(dial.classList).toContain('disabled');
    });

    it("l'aiguille et l'arc suivent la valeur", () => {
      const before = dial.querySelector('.needle')!.getAttribute('x2');
      host.value.set(0);
      render();
      expect(dial.querySelector('.needle')!.getAttribute('x2')).not.toBe(before);
      host.value.set(-60);
      render();
      expect(dial.querySelector('path.value')).toBeNull();
    });
  });

  describe('clavier', () => {
    it.each([
      ['ArrowLeft', -25],
      ['ArrowDown', -25],
      ['ArrowRight', -23],
      ['ArrowUp', -23],
      ['PageDown', -34],
      ['PageUp', -14],
      ['Home', -60],
      ['End', 0],
    ])('%s → %d (preventDefault)', (k, expected) => {
      const e = key(k);
      expect(host.emitted).toEqual([expected]);
      expect(e.defaultPrevented).toBe(true);
    });

    it('touche non gérée : rien, pas de preventDefault (Tab, lettres…)', () => {
      for (const k of ['Tab', 'a', 'Enter', ' ']) {
        expect(key(k).defaultPrevented).toBe(false);
      }
      expect(host.emitted).toEqual([]);
    });

    it('désactivé : aucune touche traitée', () => {
      host.disabled.set(true);
      render();
      const e = key('ArrowUp');
      expect(host.emitted).toEqual([]);
      expect(e.defaultPrevented).toBe(false);
    });

    it('bornes : pas d\'émission au-delà (valeur inchangée) mais la page ne défile pas', () => {
      host.value.set(0);
      render();
      const e = key('ArrowUp');
      expect(host.emitted).toEqual([]);
      expect(e.defaultPrevented).toBe(true);
      key('PageUp');
      key('End');
      expect(host.emitted).toEqual([]);
    });

    it('PageUp proche du max : borné', () => {
      host.value.set(-5);
      render();
      key('PageUp');
      expect(host.emitted).toEqual([0]);
    });

    it('pas décimal : pas d\'erreur de flottant (0.1 + 0.2)', () => {
      host.min.set(0);
      host.max.set(1);
      host.step.set(0.1);
      host.value.set(0.2);
      render();
      key('ArrowUp');
      expect(host.emitted).toEqual([0.3]);
      for (let i = 0; i < 7; i++) key('ArrowUp');
      expect(host.value()).toBe(1);
      for (let i = 0; i < 10; i++) key('ArrowDown');
      expect(host.value()).toBe(0);
      expect(host.emitted.every((v) => Number(v.toFixed(1)) === v)).toBe(true);
    });

    it('pas de 0.0005 et minimum non multiple du pas : valeur alignée sur la grille min + k·pas', () => {
      host.min.set(0.003);
      host.max.set(0.012);
      host.step.set(0.0005);
      host.value.set(0.005);
      render();
      key('ArrowUp');
      expect(host.emitted).toEqual([0.0055]);
      key('PageDown');
      expect(host.value()).toBe(0.003);
    });

    it('pas de 0.01 sur 100 appuis : aucune dérive', () => {
      host.min.set(0);
      host.max.set(1);
      host.step.set(0.01);
      host.value.set(0);
      render();
      for (let i = 0; i < 100; i++) key('ArrowUp');
      expect(host.value()).toBe(1);
      expect(host.emitted).toHaveLength(100);
      expect(host.emitted[36]).toBe(0.37);
    });
  });

  describe('glisser vertical', () => {
    it('pointerdown capture le pointeur, met le focus et ne change pas la valeur (pas de saut)', () => {
      const e = pointer('pointerdown', 300);
      expect(HTMLElement.prototype.setPointerCapture).toHaveBeenCalledWith(1);
      expect(document.activeElement).toBe(dial);
      expect(e.defaultPrevented).toBe(true);
      expect(host.emitted).toEqual([]);
      // Premier mouvement nul : toujours rien.
      pointer('pointermove', 300);
      expect(host.emitted).toEqual([]);
    });

    it('200 px vers le haut = toute la plage ; vers le bas diminue', () => {
      host.value.set(-60);
      render();
      pointer('pointerdown', 300);
      pointer('pointermove', 200); // +100 px = moitié
      expect(host.value()).toBe(-30);
      pointer('pointermove', 100); // +200 px
      expect(host.value()).toBe(0);
      pointer('pointermove', 0); // au-delà : borné
      expect(host.value()).toBe(0);
      pointer('pointermove', 400); // -100 px depuis le départ
      expect(host.value()).toBe(-60);
      pointer('pointerup', 400);
      expect(captured.size).toBe(0);
    });

    it('Maj : précision ×5 (200 px = 1/5 de la plage)', () => {
      host.value.set(-60);
      render();
      pointer('pointerdown', 300);
      pointer('pointermove', 100, { shiftKey: true });
      expect(host.value()).toBe(-48);
    });

    it('pas de dérive par accumulation : aller-retour au point de départ = valeur initiale', () => {
      host.min.set(0);
      host.max.set(1);
      host.step.set(0.01);
      host.value.set(0.37);
      render();
      pointer('pointerdown', 500);
      for (let y = 499; y >= 420; y--) pointer('pointermove', y + 0.3);
      for (let y = 420; y <= 500; y++) pointer('pointermove', y + 0.3);
      pointer('pointermove', 500);
      expect(host.value()).toBe(0.37);
    });

    it("n'émet pas à chaque pixel quand la valeur arrondie ne change pas", () => {
      host.value.set(-60);
      render();
      pointer('pointerdown', 300);
      // 1 pas = 60/200·... : 200 px / 60 pas ≈ 3,33 px par pas.
      for (let y = 299; y >= 290; y--) pointer('pointermove', y);
      expect(host.emitted.length).toBeLessThanOrEqual(4);
      expect(new Set(host.emitted).size).toBe(host.emitted.length);
    });

    it('pointermove sans pointerdown : ignoré', () => {
      pointer('pointermove', 0);
      expect(host.emitted).toEqual([]);
    });

    it('après pointerup, les mouvements sont ignorés', () => {
      pointer('pointerdown', 300);
      pointer('pointerup', 300);
      pointer('pointermove', 100);
      expect(host.emitted).toEqual([]);
    });

    it('pointercancel termine le glisser et relâche la capture', () => {
      pointer('pointerdown', 300);
      pointer('pointercancel', 300);
      expect(captured.size).toBe(0);
      pointer('pointermove', 100);
      expect(host.emitted).toEqual([]);
    });

    it('lostpointercapture termine le glisser (le survol ne doit plus régler la valeur)', () => {
      pointer('pointerdown', 300);
      captured.clear();
      dial.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }));
      render();
      // Survol sans bouton enfoncé.
      pointer('pointermove', 100, { buttons: 0 });
      expect(host.emitted).toEqual([]);
    });

    it('appuyer sur Maj en cours de glisser ne fait pas sauter la valeur', () => {
      host.value.set(-60);
      render();
      pointer('pointerdown', 300);
      pointer('pointermove', 200); // -30
      expect(host.value()).toBe(-30);
      pointer('pointermove', 199, { shiftKey: true }); // 1 px de plus en mode fin
      // On attend une variation d'au plus un pas, pas un retour vers -48.
      expect(Math.abs(host.value() - -30)).toBeLessThanOrEqual(1);
    });

    it('bouton droit ou désactivé : pas de glisser', () => {
      pointer('pointerdown', 300, { button: 2 });
      pointer('pointermove', 100);
      expect(host.emitted).toEqual([]);
      host.disabled.set(true);
      render();
      pointer('pointerdown', 300);
      pointer('pointermove', 100);
      expect(host.emitted).toEqual([]);
      expect(HTMLElement.prototype.setPointerCapture).not.toHaveBeenCalled();
    });
  });

  describe('double-clic', () => {
    it('rétablit defaultValue', () => {
      host.value.set(-3);
      render();
      dial.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(host.emitted).toEqual([-24]);
    });

    it('sans defaultValue : min', () => {
      host.defaultValue.set(null);
      host.value.set(-3);
      render();
      dial.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(host.emitted).toEqual([-60]);
    });

    it('déjà à la valeur par défaut, ou désactivé : rien', () => {
      dial.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(host.emitted).toEqual([]);
      host.value.set(-3);
      host.disabled.set(true);
      render();
      dial.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      expect(host.emitted).toEqual([]);
    });
  });
});
