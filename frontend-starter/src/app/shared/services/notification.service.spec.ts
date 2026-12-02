import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let svc: NotificationService;

  beforeEach(() => {
    vi.useFakeTimers();
    svc = TestBed.inject(NotificationService);
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  const ids = () => svc.notifications().map((n) => n.id);

  it('show renvoie un identifiant unique et ajoute la notification (ordre ancienne → récente)', () => {
    const a = svc.show({ message: 'A', kind: 'success' });
    const b = svc.show({ message: 'B', kind: 'info' });
    expect(typeof a).toBe('number');
    expect(a).not.toBe(b);
    expect(svc.notifications().map((n) => n.message)).toEqual(['A', 'B']);
    expect(svc.notifications()[0]).toMatchObject({ id: a, kind: 'success' });
  });

  it('au plus 3 visibles : les plus anciennes sont retirées', () => {
    const created = [1, 2, 3, 4, 5].map((i) => svc.show({ message: `N${i}`, kind: 'info' }));
    expect(ids()).toEqual(created.slice(2));
    expect(vi.getTimerCount()).toBe(3);
  });

  it('les notifications évincées n’ont plus de minuterie et ne ferment pas les autres', () => {
    const first = svc.show({ message: 'old', kind: 'info', durationMs: 1000 });
    svc.show({ message: 'b', kind: 'info', durationMs: 10000 });
    svc.show({ message: 'c', kind: 'info', durationMs: 10000 });
    svc.show({ message: 'd', kind: 'info', durationMs: 10000 });
    expect(ids()).not.toContain(first);
    vi.advanceTimersByTime(1500);
    expect(ids()).toHaveLength(3);
  });

  it('durée par défaut 4 s (succès / info)', () => {
    svc.show({ message: 's', kind: 'success' });
    svc.show({ message: 'i', kind: 'info' });
    vi.advanceTimersByTime(3999);
    expect(ids()).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(ids()).toHaveLength(0);
  });

  it('durée 7 s pour les erreurs', () => {
    svc.show({ message: 'e', kind: 'error' });
    vi.advanceTimersByTime(6999);
    expect(ids()).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(ids()).toHaveLength(0);
  });

  it('durée personnalisable (y compris pour une erreur)', () => {
    svc.show({ message: 'x', kind: 'success', durationMs: 1000 });
    svc.show({ message: 'y', kind: 'error', durationMs: 10000 });
    vi.advanceTimersByTime(1000);
    expect(svc.notifications().map((n) => n.message)).toEqual(['y']);
    vi.advanceTimersByTime(9000);
    expect(ids()).toEqual([]);
  });

  it('chaque minuterie ferme sa propre notification', () => {
    const a = svc.show({ message: 'a', kind: 'info', durationMs: 1000 });
    const b = svc.show({ message: 'b', kind: 'info', durationMs: 3000 });
    vi.advanceTimersByTime(1000);
    expect(ids()).toEqual([b]);
    expect(ids()).not.toContain(a);
  });

  it('dismiss retire la notification et annule sa minuterie (aucune minuterie orpheline)', () => {
    const a = svc.show({ message: 'a', kind: 'info' });
    const b = svc.show({ message: 'b', kind: 'info', durationMs: 8000 });
    expect(vi.getTimerCount()).toBe(2);
    svc.dismiss(a);
    expect(ids()).toEqual([b]);
    expect(vi.getTimerCount()).toBe(1);
    svc.dismiss(b);
    expect(vi.getTimerCount()).toBe(0);
    svc.dismiss(999); // identifiant inconnu : sans effet
    expect(ids()).toEqual([]);
  });

  it('pause conserve le temps restant ; resume repart de ce reste (ni remis à zéro, ni perdu)', () => {
    const id = svc.show({ message: 'p', kind: 'info', durationMs: 4000 });
    vi.advanceTimersByTime(3000);
    svc.pause(id);
    expect(vi.getTimerCount()).toBe(0);
    vi.advanceTimersByTime(60_000);
    expect(ids()).toEqual([id]);
    svc.resume(id);
    vi.advanceTimersByTime(999);
    expect(ids()).toEqual([id]);
    vi.advanceTimersByTime(1);
    expect(ids()).toEqual([]);
  });

  it('pauses successives : le reste diminue cumulativement', () => {
    const id = svc.show({ message: 'p', kind: 'info', durationMs: 4000 });
    vi.advanceTimersByTime(1000);
    svc.pause(id);
    svc.resume(id);
    vi.advanceTimersByTime(1000);
    svc.pause(id);
    vi.advanceTimersByTime(5000);
    svc.resume(id);
    vi.advanceTimersByTime(1999);
    expect(ids()).toEqual([id]);
    vi.advanceTimersByTime(1);
    expect(ids()).toEqual([]);
  });

  it('pause / resume répétés sont idempotents (pas de double minuterie)', () => {
    const id = svc.show({ message: 'p', kind: 'info', durationMs: 2000 });
    svc.pause(id);
    svc.pause(id);
    svc.resume(id);
    svc.resume(id);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(2000);
    expect(ids()).toEqual([]);
  });

  it('pause / resume sur une notification fermée ou inconnue : sans effet ni minuterie', () => {
    const id = svc.show({ message: 'p', kind: 'info' });
    svc.dismiss(id);
    svc.resume(id);
    svc.pause(42);
    svc.resume(42);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('dismiss pendant une pause : rien ne réapparaît ni ne se ferme plus tard', () => {
    const a = svc.show({ message: 'a', kind: 'info' });
    svc.pause(a);
    svc.dismiss(a);
    svc.resume(a);
    expect(vi.getTimerCount()).toBe(0);
    expect(ids()).toEqual([]);
  });

  it('conserve l’action fournie', () => {
    const run = vi.fn();
    svc.show({ message: 'a', kind: 'success', action: { label: 'Lire', run } });
    const n = svc.notifications()[0];
    expect(n.action?.label).toBe('Lire');
    n.action!.run();
    expect(run).toHaveBeenCalledTimes(1);
  });
});
