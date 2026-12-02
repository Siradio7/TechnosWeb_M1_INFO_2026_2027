/// <reference types="node" />
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component } from '@angular/core';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ToastHostComponent } from './toast-host';
import { NotificationService } from '../../shared/services/notification.service';

describe('ToastHostComponent', () => {
  let fixture: ComponentFixture<ToastHostComponent>;
  let el: HTMLElement;
  let svc: NotificationService;

  const render = () => fixture.detectChanges();
  const toasts = () => Array.from(el.querySelectorAll('.toast')) as HTMLElement[];
  const polite = () => el.querySelector('[aria-live="polite"]') as HTMLElement;
  const alert = () => el.querySelector('[role="alert"]') as HTMLElement;

  beforeEach(() => {
    vi.useFakeTimers();
    fixture = TestBed.createComponent(ToastHostComponent);
    el = fixture.nativeElement;
    svc = TestBed.inject(NotificationService);
    render();
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('régions présentes et vides au départ (pour que l’ajout soit annoncé)', () => {
    expect(polite()).not.toBeNull();
    expect(alert()).not.toBeNull();
    expect(toasts()).toHaveLength(0);
  });

  it('succès et info dans la région aria-live polite ; erreurs dans role="alert"', () => {
    svc.show({ message: 'OK', kind: 'success' });
    svc.show({ message: 'Info', kind: 'info' });
    svc.show({ message: 'Erreur', kind: 'error' });
    render();
    expect(polite().textContent).toContain('OK');
    expect(polite().textContent).toContain('Info');
    expect(polite().textContent).not.toContain('Erreur');
    expect(alert().textContent).toContain('Erreur');
    expect(alert().textContent).not.toContain('OK');
  });

  it('chaque message n’est présent qu’une fois (pas de double annonce par deux régions live)', () => {
    svc.show({ message: 'Unique-succès', kind: 'success' });
    svc.show({ message: 'Unique-erreur', kind: 'error' });
    render();
    const count = (txt: string) => (el.textContent!.match(new RegExp(txt, 'g')) ?? []).length;
    expect(count('Unique-succès')).toBe(1);
    expect(count('Unique-erreur')).toBe(1);
    // Les régions live ne sont pas imbriquées l'une dans l'autre.
    expect(polite().closest('[role="alert"]')).toBeNull();
    expect(alert().closest('[aria-live]')).toBeNull();
    expect(alert().hasAttribute('aria-live') && alert().getAttribute('aria-live') !== 'assertive').toBe(false);
  });

  it('chaque toast a un bouton « Fermer la notification » qui le retire', () => {
    svc.show({ message: 'A', kind: 'success' });
    svc.show({ message: 'B', kind: 'error' });
    render();
    const closes = el.querySelectorAll('button[aria-label="Fermer la notification"]');
    expect(closes).toHaveLength(2);
    (closes[0] as HTMLButtonElement).click();
    render();
    expect(toasts()).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('bouton d’action : exécute l’action puis ferme la notification', () => {
    const run = vi.fn();
    svc.show({ message: 'Importé', kind: 'success', action: { label: 'Lire', run } });
    render();
    const action = Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Lire')!;
    expect(action).toBeTruthy();
    expect(action.getAttribute('type')).toBe('button');
    action.click();
    render();
    expect(run).toHaveBeenCalledTimes(1);
    expect(toasts()).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pas de bouton d’action sans action', () => {
    svc.show({ message: 'Simple', kind: 'info' });
    render();
    expect(toasts()[0].querySelectorAll('button')).toHaveLength(1);
  });

  it('pause au survol (mouseenter), reprise au mouseleave, avec le temps restant', () => {
    svc.show({ message: 'A', kind: 'success' });
    render();
    vi.advanceTimersByTime(3000);
    toasts()[0].dispatchEvent(new MouseEvent('mouseenter'));
    vi.advanceTimersByTime(10_000);
    render();
    expect(toasts()).toHaveLength(1);
    toasts()[0].dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(999);
    render();
    expect(toasts()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    render();
    expect(toasts()).toHaveLength(0);
  });

  it('pause au focus (focusin), reprise au focusout', () => {
    svc.show({ message: 'A', kind: 'error' });
    render();
    const close = el.querySelector('button[aria-label="Fermer la notification"]') as HTMLButtonElement;
    close.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    vi.advanceTimersByTime(20_000);
    render();
    expect(toasts()).toHaveLength(1);
    close.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    vi.advanceTimersByTime(7000);
    render();
    expect(toasts()).toHaveLength(0);
  });

  it('non-régression : la souris qui quitte un toast ne doit pas relancer la minuterie tant que le focus clavier y reste', () => {
    svc.show({ message: 'A', kind: 'success' });
    render();
    const toast = toasts()[0];
    const close = toast.querySelector('button[aria-label="Fermer la notification"]') as HTMLButtonElement;
    close.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    toast.dispatchEvent(new MouseEvent('mouseenter'));
    toast.dispatchEvent(new MouseEvent('mouseleave'));
    vi.advanceTimersByTime(10_000);
    render();
    // Le focus est toujours dans le toast : il ne doit pas disparaître (sinon le focus est perdu).
    expect(toasts()).toHaveLength(1);
  });

  it('au plus 3 toasts affichés', () => {
    for (let i = 0; i < 5; i++) svc.show({ message: `N${i}`, kind: i % 2 ? 'error' : 'success' });
    render();
    expect(toasts()).toHaveLength(3);
  });

  it('le message est interpolé (jamais injecté comme HTML)', () => {
    svc.show({ message: '<img src=x onerror=alert(1)>', kind: 'info' });
    render();
    expect(el.querySelector('img')).toBeNull();
    expect(toasts()[0].textContent).toContain('<img');
  });

  it('les pastilles colorées sont décoratives (aria-hidden)', () => {
    svc.show({ message: 'A', kind: 'success' });
    render();
    expect(toasts()[0].querySelector('.dot')?.getAttribute('aria-hidden')).toBe('true');
  });
});

/* Positionnement : le conteneur doit rester fixe au-dessus de la barre de lecture. */
const toastCss = readFileSync(join(process.cwd(), 'src/app/components/toast-host/toast-host.css'), 'utf8');
const appCss = readFileSync(join(process.cwd(), 'src/app/components/app/app.css'), 'utf8');
/** Règles de app.css qui ciblent l'hôte app-toast-host. */
const appRulesForToastHost = [...appCss.matchAll(/([^{}]*app-toast-host[^{}]*)\{([^}]*)\}/g)].map((m) => m[0].trim());

@Component({
  imports: [ToastHostComponent],
  template: `<app-toast-host />`,
  // Copie littérale de la règle de app.css (les styles de composant doivent être statiques).
  styles: [`app-player-bar, app-toast-host { position: relative; z-index: 2; }`],
})
class AppLikeHostComponent {}

describe('ToastHostComponent — positionnement', () => {
  afterEach(() => TestBed.resetTestingModule());

  it(':host du toast-host : fixe, au-dessus de la barre (z-index > 100), décalé du bas, sans capter les clics hors toasts', () => {
    const host = toastCss.match(/:host\s*\{([^}]*)\}/)![1];
    expect(host).toMatch(/position:\s*fixed/);
    expect(Number(host.match(/z-index:\s*(\d+)/)![1])).toBeGreaterThan(100);
    expect(host).toMatch(/bottom:\s*\d+px/);
    expect(host).toMatch(/pointer-events:\s*none/);
    expect(toastCss).toMatch(/\.toast\s*\{[^}]*pointer-events:\s*auto/);
    expect(toastCss).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[^}]*animation:\s*none/);
    expect(toastCss).toMatch(/@supports not \(backdrop-filter/);
  });

  it('non-régression : app.css ne doit pas écraser le position: fixed de l’hôte (sélecteur app-toast-host plus spécifique que :host)', () => {
    // app.css contient « app-toast-host { position: relative; z-index: 2; } » : en encapsulation émulée,
    // app-toast-host[_ngcontent-x] (0,1,1) l'emporte sur [_nghost-y] (0,1,0) → les toasts ne sont plus fixes.
    const offending = appRulesForToastHost.filter((r) => /position\s*:/.test(r) || /z-index\s*:/.test(r));
    expect(offending).toEqual([]);
  });

  it('non-régression (rendu) : avec les règles de app.css, la position calculée de l’hôte est « fixed »', () => {
    if (!appRulesForToastHost.some((r) => /position:\s*relative/.test(r))) return; // règle retirée : plus de conflit
    const fixture = TestBed.createComponent(AppLikeHostComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement.querySelector('app-toast-host') as HTMLElement;
    expect(getComputedStyle(host).position).toBe('fixed');
  });
});
