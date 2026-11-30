import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { computed, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { AppComponent } from './app';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { User } from '../../shared/models/user.model';
import { KeyboardShortcutsService } from '../../shared/services/keyboard-shortcuts.service';
import { MediaSessionService } from '../../shared/services/media-session.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';

describe('AppComponent (F2)', () => {
  let fixture: ComponentFixture<AppComponent>;
  let token: ReturnType<typeof signal<string | null>>;
  let auth: { token: typeof token; currentUser: ReturnType<typeof signal<User | null>>; isLoggedIn: () => boolean; logout: ReturnType<typeof vi.fn> };
  let player: Record<string, unknown> & { reset: ReturnType<typeof vi.fn> };
  const calls: string[] = [];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(() => {
    calls.length = 0;
    token = signal<string | null>(null);
    auth = {
      token,
      currentUser: signal<User | null>(null),
      isLoggedIn: computed(() => !!token()),
      logout: vi.fn(() => {
        calls.push('auth.logout');
        token.set(null);
      }),
    };
    player = {
      currentTrack: signal(null),
      isPlaying: signal(false),
      loading: signal(false),
      error: signal(null),
      currentTime: signal(0),
      duration: signal(0),
      shuffle: signal(false),
      repeat: signal('off'),
      hasNext: signal(false),
      hasPrevious: signal(false),
      reset: vi.fn(() => calls.push('player.reset')),
    };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
      ],
    });
    fixture = TestBed.createComponent(AppComponent);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it("n'affiche pas la barre de lecture si l'utilisateur n'est pas connecté", async () => {
    await render();
    expect(fixture.nativeElement.querySelector('app-player-bar')).toBeNull();
  });

  it("affiche la barre de lecture quand l'utilisateur est connecté", async () => {
    token.set('jwt');
    await render();
    expect(fixture.nativeElement.querySelector('app-player-bar')).not.toBeNull();
    token.set(null);
    await render();
    expect(fixture.nativeElement.querySelector('app-player-bar')).toBeNull();
  });

  it('logout() réinitialise le lecteur, déconnecte et redirige vers /login', async () => {
    const router = TestBed.inject(Router);
    const nav = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    token.set('jwt');
    await render();
    (fixture.nativeElement.querySelector('.btn-logout') as HTMLButtonElement).click();
    expect(player.reset).toHaveBeenCalledTimes(1);
    expect(auth.logout).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(['player.reset', 'auth.logout']);
    expect(nav).toHaveBeenCalledWith('/login');
  });
  it('instancie KeyboardShortcutsService et MediaSessionService au démarrage', () => {
    TestBed.resetTestingModule();
    const kb = vi.fn();
    const ms = vi.fn();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
        { provide: KeyboardShortcutsService, useFactory: () => (kb(), {}) },
        { provide: MediaSessionService, useFactory: () => (ms(), {}) },
      ],
    });
    TestBed.createComponent(AppComponent);
    expect(kb).toHaveBeenCalledTimes(1);
    expect(ms).toHaveBeenCalledTimes(1);
  });

  it("l'écouteur clavier est actif après création du composant", () => {
    const togglePlay = vi.fn();
    Object.assign(player, { queue: signal([{ id: 'a' }]), togglePlay });
    // fixture déjà créée dans beforeEach : le service réel est instancié
    expect(TestBed.inject(KeyboardShortcutsService)).toBeInstanceOf(KeyboardShortcutsService);
    const e = new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true });
    document.body.dispatchEvent(e);
    expect(togglePlay).toHaveBeenCalledTimes(1);
    expect(e.defaultPrevented).toBe(true);
  });
  it("affiche le lien « Effets » vers /effects uniquement si connecté", async () => {
    const link = () =>
      Array.from(fixture.nativeElement.querySelectorAll('nav a') as NodeListOf<HTMLAnchorElement>).find(
        (a) => a.textContent!.trim() === 'Effets',
      );
    await render();
    expect(link()).toBeUndefined();
    token.set('jwt');
    await render();
    expect(link()).toBeDefined();
    expect(link()!.getAttribute('href')).toBe('/effects');
  });

  it('instancie EffectsRackService au démarrage (pédalier et égaliseur persistés appliqués sans ouvrir la page Effets)', () => {
    TestBed.resetTestingModule();
    const rack = vi.fn();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
        { provide: EffectsRackService, useFactory: () => (rack(), {}) },
      ],
    });
    TestBed.createComponent(AppComponent);
    expect(rack).toHaveBeenCalledTimes(1);
  });
});
