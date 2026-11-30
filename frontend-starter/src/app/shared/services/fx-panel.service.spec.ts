import { describe, it, expect, beforeEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { FxPanelService } from './fx-panel.service';

describe('FxPanelService', () => {
  let svc: FxPanelService;

  beforeEach(() => {
    TestBed.resetTestingModule();
    svc = TestBed.inject(FxPanelService);
  });

  it('est fermé au départ', () => {
    expect(svc.open()).toBe(false);
  });

  it('open est en lecture seule (pas de set)', () => {
    expect((svc.open as unknown as { set?: unknown }).set).toBeUndefined();
  });

  it('toggle alterne ouvert / fermé', () => {
    svc.toggle();
    expect(svc.open()).toBe(true);
    svc.toggle();
    expect(svc.open()).toBe(false);
  });

  it('openPanel ouvre (idempotent) et close ferme (idempotent)', () => {
    svc.openPanel();
    svc.openPanel();
    expect(svc.open()).toBe(true);
    svc.close();
    expect(svc.open()).toBe(false);
    svc.close();
    expect(svc.open()).toBe(false);
  });

  it('est un singleton racine', () => {
    expect(TestBed.inject(FxPanelService)).toBe(svc);
  });
});
