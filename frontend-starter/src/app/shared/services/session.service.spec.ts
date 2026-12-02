import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SessionService } from './session.service';
import { AuthService } from './auth.service';
import { PlayerService } from './player.service';
import { FxPanelService } from './fx-panel.service';

describe('SessionService (UX2)', () => {
  const calls: string[] = [];
  let auth: { logout: ReturnType<typeof vi.fn> };
  let player: { reset: ReturnType<typeof vi.fn> };
  let fx: FxPanelService;
  let nav: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    calls.length = 0;
    auth = { logout: vi.fn(() => calls.push('auth.logout')) };
    player = { reset: vi.fn(() => calls.push('player.reset')) };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
      ],
    });
    fx = TestBed.inject(FxPanelService);
    vi.spyOn(fx, 'close').mockImplementation(() => {
      calls.push('fx.close');
    });
    nav = vi.fn((u: string) => {
      calls.push(`navigate:${u}`);
      return Promise.resolve(true);
    });
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockImplementation(nav as never);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('logout : ferme le panneau FX, réinitialise le lecteur, déconnecte puis navigue vers /login (dans cet ordre)', () => {
    TestBed.inject(SessionService).logout();
    expect(calls).toEqual(['fx.close', 'player.reset', 'auth.logout', 'navigate:/login']);
  });

  it('chaque opération est appelée exactement une fois', () => {
    TestBed.inject(SessionService).logout();
    expect(fx.close).toHaveBeenCalledTimes(1);
    expect(player.reset).toHaveBeenCalledTimes(1);
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(nav).toHaveBeenCalledTimes(1);
  });

  it('panneau FX réellement fermé (service réel)', () => {
    vi.mocked(fx.close).mockRestore();
    fx.openPanel();
    TestBed.inject(SessionService).logout();
    expect(fx.open()).toBe(false);
  });

  it('service singleton (providedIn root)', () => {
    expect(TestBed.inject(SessionService)).toBe(TestBed.inject(SessionService));
  });
});
