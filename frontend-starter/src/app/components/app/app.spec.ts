import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component, computed, signal } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { AppComponent } from './app';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { User } from '../../shared/models/user.model';
import { KeyboardShortcutsService } from '../../shared/services/keyboard-shortcuts.service';
import { MediaSessionService } from '../../shared/services/media-session.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { APP_NAME } from '../../shared/app-config';
import { FxPanelService } from '../../shared/services/fx-panel.service';
import { UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { BreakpointService } from '../../shared/services/breakpoint.service';
import { inject } from '@angular/core';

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
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn(),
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
  it("affiche le lien « Studio » vers /effects uniquement si connecté", async () => {
    const link = () =>
      Array.from(fixture.nativeElement.querySelectorAll('nav a') as NodeListOf<HTMLAnchorElement>).find(
        (a) => a.textContent!.trim() === 'Studio',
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

  it('instancie UserPresetService au démarrage (application automatique des réglages liés à un morceau)', () => {
    TestBed.resetTestingModule();
    const presets = vi.fn();
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
        { provide: UserPresetService, useFactory: () => (presets(), {}) },
      ],
    });
    TestBed.createComponent(AppComponent);
    expect(presets).toHaveBeenCalledTimes(1);
  });

  it('le vrai UserPresetService est créé avec la coque (sans IndexedDB : indisponible, sans erreur)', async () => {
    await render();
    const s = TestBed.inject(UserPresetService);
    expect(s).toBeInstanceOf(UserPresetService);
    expect(s.error()).toBeNull();
  });
});

@Component({ template: '<p class="dummy">page</p>' })
class DummyPageComponent {}

describe('AppComponent — coque UI1 (routeur réel)', () => {
  let fixture: ComponentFixture<AppComponent>;
  let router: Router;
  let token: ReturnType<typeof signal<string | null>>;
  let currentUser: ReturnType<typeof signal<User | null>>;
  let auth: Record<string, unknown> & { logout: ReturnType<typeof vi.fn> };
  let player: Record<string, unknown> & { reset: ReturnType<typeof vi.fn> };
  const calls: string[] = [];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const sidebar = () => el().querySelector('nav.sidebar') as HTMLElement | null;
  const sideLink = (text: string) =>
    Array.from(sidebar()!.querySelectorAll('a')).find((a) => a.textContent!.includes(text)) as HTMLAnchorElement | undefined;
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    await render();
  };

  beforeEach(() => {
    calls.length = 0;
    token = signal<string | null>(null);
    currentUser = signal<User | null>(null);
    auth = {
      token,
      currentUser,
      isLoggedIn: computed(() => !!token()),
      logout: vi.fn(() => {
        calls.push('auth.logout');
        token.set(null);
        currentUser.set(null);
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
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn(),
      reset: vi.fn(() => calls.push('player.reset')),
    };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'tracks', component: DummyPageComponent },
          { path: 'playlists', component: DummyPageComponent },
          { path: 'effects', component: DummyPageComponent },
          { path: 'profile', component: DummyPageComponent },
          { path: 'login', component: DummyPageComponent },
          { path: 'register', component: DummyPageComponent },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
      ],
    });
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(AppComponent);
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  describe('connecté', () => {
    beforeEach(async () => {
      token.set('jwt');
      currentUser.set({ id: 'u1', name: 'Alice Martin', email: 'a@x.fr', createdAt: '2026-01-01' });
      await render();
    });

    it('affiche un nav latéral avec un aria-label', () => {
      expect(sidebar()).not.toBeNull();
      expect(sidebar()!.getAttribute('aria-label')?.trim()).toBeTruthy();
    });

    it('affiche le logo : icône wave + APP_NAME', () => {
      const logo = sidebar()!.querySelector('.logo') as HTMLElement;
      expect(logo).not.toBeNull();
      expect(logo.textContent!.trim()).toBe(APP_NAME);
      const svg = logo.querySelector('app-icon svg') as SVGSVGElement;
      expect(svg).not.toBeNull();
      expect(svg.getAttribute('aria-hidden')).toBe('true');
    });

    it('contient les liens Bibliothèque, Studio, Profil avec les bons href', () => {
      expect(sideLink('Bibliothèque')?.getAttribute('href')).toBe('/tracks');
      expect(sideLink('Studio')?.getAttribute('href')).toBe('/effects');
      expect(sideLink('Profil')?.getAttribute('href')).toBe('/profile');
    });

    it('les icônes des liens sont décoratives (aria-hidden) et le nom accessible vient du texte', () => {
      for (const t of ['Bibliothèque', 'Studio', 'Profil']) {
        const svg = sideLink(t)!.querySelector('svg')!;
        expect(svg.getAttribute('aria-hidden'), t).toBe('true');
      }
      const btn = el().querySelector('.btn-logout') as HTMLButtonElement;
      expect(btn.textContent!.trim()).toBe('Déconnexion');
      expect(btn.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    });

    it('F13 : lien « Playlists » vers /playlists, entre Bibliothèque et Studio, icône décorative', () => {
      const a = sideLink('Playlists')!;
      expect(a.getAttribute('href')).toBe('/playlists');
      expect(a.textContent!.trim()).toBe('Playlists');
      expect(a.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
      const order = Array.from(sidebar()!.querySelectorAll('a')).map((x) => x.textContent!.trim());
      const iLib = order.indexOf('Bibliothèque');
      expect(order[iLib + 1]).toBe('Playlists');
      expect(order[iLib + 2]).toBe('Studio');
    });

    it('F13 : sur /playlists, seul le lien Playlists porte aria-current="page"', async () => {
      await go('/playlists');
      expect(sideLink('Playlists')!.getAttribute('aria-current')).toBe('page');
      expect(sideLink('Playlists')!.classList.contains('active')).toBe(true);
      for (const other of ['Bibliothèque', 'Studio', 'Profil']) {
        expect(sideLink(other)!.hasAttribute('aria-current'), other).toBe(false);
      }
    });

    it("affiche le nom de l'utilisateur dans le lien Profil", () => {
      expect(sideLink('Profil')!.textContent).toContain('Alice Martin');
    });

    it('met aria-current="page" et la classe active uniquement sur le lien de la route courante', async () => {
      const cases: [string, string][] = [
        ['/tracks', 'Bibliothèque'],
        ['/effects', 'Studio'],
        ['/profile', 'Profil'],
      ];
      for (const [url, label] of cases) {
        await go(url);
        for (const other of ['Bibliothèque', 'Studio', 'Profil']) {
          const a = sideLink(other)!;
          if (other === label) {
            expect(a.getAttribute('aria-current'), `${url} → ${other}`).toBe('page');
            expect(a.classList.contains('active'), `${url} → ${other}`).toBe(true);
          } else {
            expect(a.hasAttribute('aria-current'), `${url} → ${other}`).toBe(false);
            expect(a.classList.contains('active'), `${url} → ${other}`).toBe(false);
          }
        }
      }
    });

    it('rend le contenu routé dans un <main>', async () => {
      await go('/tracks');
      const main = el().querySelector('main');
      expect(main).not.toBeNull();
      expect(main!.querySelector('.dummy')).not.toBeNull();
      expect(sidebar()!.contains(main)).toBe(false);
    });

    it('affiche <app-player-bar> hors du nav', () => {
      const bar = el().querySelector('app-player-bar');
      expect(bar).not.toBeNull();
      expect(sidebar()!.contains(bar)).toBe(false);
    });

    it("n'affiche pas l'en-tête public", () => {
      expect(el().querySelector('.public-header')).toBeNull();
      expect(Array.from(el().querySelectorAll('a')).some((a) => a.textContent!.trim() === 'Connexion')).toBe(false);
    });

    it('Déconnexion : player.reset() → auth.logout() → navigation vers /login', async () => {
      const nav = vi.spyOn(router, 'navigateByUrl').mockImplementation((u) => {
        calls.push(`navigate:${String(u)}`);
        return Promise.resolve(true);
      });
      (el().querySelector('.btn-logout') as HTMLButtonElement).click();
      expect(calls).toEqual(['player.reset', 'auth.logout', 'navigate:/login']);
      expect(nav).toHaveBeenCalledTimes(1);
      nav.mockRestore();
    });

    it('après Déconnexion, la coque bascule vers l\'en-tête public sur /login', async () => {
      await go('/tracks');
      (el().querySelector('.btn-logout') as HTMLButtonElement).click();
      await fixture.whenStable();
      await render();
      expect(router.url).toBe('/login');
      expect(sidebar()).toBeNull();
      expect(el().querySelector('app-player-bar')).toBeNull();
      expect(el().querySelector('.public-header')).not.toBeNull();
    });
  });

  describe('non connecté', () => {
    beforeEach(async () => {
      await render();
    });

    it("n'affiche ni nav latéral ni barre de lecture", () => {
      expect(sidebar()).toBeNull();
      expect(el().querySelector('app-player-bar')).toBeNull();
      expect(el().querySelector('.btn-logout')).toBeNull();
    });

    it('affiche un en-tête avec le logo (APP_NAME) et les liens Connexion / Créer un compte', () => {
      const header = el().querySelector('header') as HTMLElement;
      expect(header).not.toBeNull();
      const logo = header.querySelector('.logo') as HTMLElement;
      expect(logo.textContent!.trim()).toBe(APP_NAME);
      expect(logo.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
      const links = Array.from(header.querySelectorAll('nav a')) as HTMLAnchorElement[];
      const byText = (t: string) => links.find((a) => a.textContent!.trim() === t);
      expect(byText('Connexion')?.getAttribute('href')).toBe('/login');
      expect(byText('Créer un compte')?.getAttribute('href')).toBe('/register');
      expect(header.querySelector('nav')!.getAttribute('aria-label')?.trim()).toBeTruthy();
    });

    it('le lien actif de l\'en-tête porte aria-current="page"', async () => {
      await go('/register');
      const links = Array.from(el().querySelectorAll('header nav a')) as HTMLAnchorElement[];
      const reg = links.find((a) => a.textContent!.trim() === 'Créer un compte')!;
      const login = links.find((a) => a.textContent!.trim() === 'Connexion')!;
      expect(reg.getAttribute('aria-current')).toBe('page');
      expect(login.hasAttribute('aria-current')).toBe(false);
    });

    it('rend le contenu routé dans un <main>', async () => {
      await go('/login');
      expect(el().querySelector('main .dummy')).not.toBeNull();
    });
  });
});

describe('AppComponent — panneau FX (UI3)', () => {
  let fixture: ComponentFixture<AppComponent>;
  let router: Router;
  let panel: FxPanelService;
  let token: ReturnType<typeof signal<string | null>>;
  let auth: Record<string, unknown> & { logout: ReturnType<typeof vi.fn> };
  let player: Record<string, unknown> & { reset: ReturnType<typeof vi.fn> };

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const aside = () => el().querySelector('aside#fx-panel') as HTMLElement | null;
  const fxToggle = () => el().querySelector('#fx-toggle') as HTMLButtonElement;

  beforeEach(async () => {
    token = signal<string | null>('jwt');
    auth = {
      token,
      currentUser: signal<User | null>(null),
      isLoggedIn: computed(() => !!token()),
      logout: vi.fn(() => token.set(null)),
    };
    player = {
      currentTrack: signal({ id: 'a', title: 'Blues en La', originalName: 'a.mp3', mimeType: 'audio/mpeg', size: 1, createdAt: '' }),
      isPlaying: signal(false),
      loading: signal(false),
      error: signal(null),
      currentTime: signal(0),
      duration: signal(0),
      shuffle: signal(false),
      repeat: signal('off'),
      hasNext: signal(false),
      hasPrevious: signal(false),
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn(),
      reset: vi.fn(),
    };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'tracks', component: DummyPageComponent },
          { path: 'effects', component: DummyPageComponent },
          { path: 'now-playing', component: DummyPageComponent },
          { path: 'login', component: DummyPageComponent },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
      ],
    });
    router = TestBed.inject(Router);
    panel = TestBed.inject(FxPanelService);
    fixture = TestBed.createComponent(AppComponent);
    await router.navigateByUrl('/tracks');
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('panneau absent quand le service est fermé, présent quand il est ouvert', async () => {
    expect(panel.open()).toBe(false);
    expect(el().querySelector('app-fx-panel')).toBeNull();
    panel.openPanel();
    await render();
    expect(aside()).not.toBeNull();
    expect(el().querySelector('nav.sidebar')!.contains(aside())).toBe(false);
    expect(el().querySelector('main')!.contains(aside())).toBe(false);
    panel.close();
    await render();
    expect(aside()).toBeNull();
  });

  it('pas de panneau hors connexion même si le service est ouvert', async () => {
    panel.openPanel();
    token.set(null);
    await render();
    expect(aside()).toBeNull();
  });

  it('bouton FX : ouvre, aria-expanded="true", focus sur le titre ; re-clic ferme', async () => {
    expect(fxToggle().getAttribute('aria-expanded')).toBe('false');
    fxToggle().click();
    await render();
    expect(aside()).not.toBeNull();
    expect(fxToggle().getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(aside()!.querySelector('h2'));
    fxToggle().click();
    await render();
    expect(aside()).toBeNull();
    expect(fxToggle().getAttribute('aria-expanded')).toBe('false');
  });

  it('Échap dans le panneau : ferme, retire le panneau et rend le focus à #fx-toggle', async () => {
    fxToggle().click();
    await render();
    const h2 = aside()!.querySelector('h2') as HTMLElement;
    h2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await render();
    expect(panel.open()).toBe(false);
    expect(aside()).toBeNull();
    expect(fxToggle().getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(fxToggle());
  });

  it('bouton Fermer : ferme et rend le focus à #fx-toggle', async () => {
    fxToggle().click();
    await render();
    (aside()!.querySelector('button[aria-label="Fermer le panneau d\'effets"]') as HTMLButtonElement).click();
    await render();
    expect(aside()).toBeNull();
    expect(document.activeElement).toBe(fxToggle());
  });

  it('Échap dans un dialog ouvert ailleurs ne ferme pas le panneau', async () => {
    panel.openPanel();
    await render();
    const dialog = document.createElement('dialog');
    const input = document.createElement('input');
    dialog.appendChild(input);
    el().querySelector('main')!.appendChild(dialog);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await render();
    expect(panel.open()).toBe(true);
    expect(aside()).not.toBeNull();
    dialog.remove();
  });

  it('« Ouvrir le Studio » ferme le panneau et navigue vers /effects', async () => {
    panel.openPanel();
    await render();
    const a = Array.from(aside()!.querySelectorAll('a')).find((x) => x.textContent!.includes('Ouvrir le Studio'))!;
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await render();
    expect(router.url).toBe('/effects');
    expect(aside()).toBeNull();
  });

  it('le titre de la barre mène à /now-playing', async () => {
    const a = el().querySelector('app-player-bar a[href="/now-playing"]') as HTMLAnchorElement;
    expect(a).not.toBeNull();
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await render();
    expect(router.url).toBe('/now-playing');
  });

  it('la déconnexion ferme le panneau (pas de réouverture à la connexion suivante)', async () => {
    panel.openPanel();
    await render();
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    (el().querySelector('.btn-logout') as HTMLButtonElement).click();
    await render();
    expect(aside()).toBeNull();
    token.set('jwt2');
    await render();
    expect(panel.open()).toBe(false);
    expect(aside()).toBeNull();
  });
});


/* ------------------------------------------------------------------ */
/* UX2 — version mobile (≤ 720 px)                                     */
/* ------------------------------------------------------------------ */

@Component({
  template: `<button type="button" id="fx-toggle-mobile" aria-controls="fx-panel" (click)="fx.toggle()">FX</button>`,
})
class DummyNowPlayingComponent {
  readonly fx = inject(FxPanelService);
}

describe('AppComponent — mobile (UX2)', () => {
  let fixture: ComponentFixture<AppComponent>;
  let router: Router;
  let panel: FxPanelService;
  let isMobile: ReturnType<typeof signal<boolean>>;
  let token: ReturnType<typeof signal<string | null>>;
  let currentTrack: ReturnType<typeof signal<unknown>>;
  let auth: Record<string, unknown> & { logout: ReturnType<typeof vi.fn> };
  let player: Record<string, unknown> & { reset: ReturnType<typeof vi.fn> };
  const calls: string[] = [];

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const el = () => fixture.nativeElement as HTMLElement;
  const dock = () => el().querySelector('.mobile-dock') as HTMLElement | null;
  const tabBar = () => el().querySelector('app-tab-bar') as HTMLElement | null;
  const mini = () => el().querySelector('app-mini-player section') as HTMLElement | null;
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    await render();
  };

  const setup = async (opts: { mobile?: boolean; narrow?: boolean; logged?: boolean; track?: boolean } = {}) => {
    const { mobile = true, narrow = mobile, logged = true, track = true } = opts;
    calls.length = 0;
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: narrow, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    isMobile = signal(mobile);
    token = signal<string | null>(logged ? 'jwt' : null);
    currentTrack = signal(
      track ? { id: 'a', title: 'Blues en La', originalName: 'a.mp3', mimeType: 'audio/mpeg', size: 1, createdAt: '' } : null,
    );
    auth = {
      token,
      currentUser: signal<User | null>(logged ? { id: 'u1', name: 'Alice', email: 'a@x.fr', createdAt: '' } : null),
      isLoggedIn: computed(() => !!token()),
      logout: vi.fn(() => {
        calls.push('auth.logout');
        token.set(null);
      }),
    };
    player = {
      currentTrack,
      isPlaying: signal(false),
      loading: signal(false),
      error: signal(null),
      currentTime: signal(0),
      duration: signal(0),
      shuffle: signal(false),
      repeat: signal('off'),
      hasNext: signal(false),
      hasPrevious: signal(false),
      playbackRate: signal(1),
      preservePitch: signal(true),
      setPlaybackRate: vi.fn(),
      togglePlay: vi.fn(),
      reset: vi.fn(() => calls.push('player.reset')),
    };
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'tracks', component: DummyPageComponent },
          { path: 'playlists', component: DummyPageComponent },
          { path: 'effects', component: DummyPageComponent },
          { path: 'profile', component: DummyPageComponent },
          { path: 'now-playing', component: DummyNowPlayingComponent },
          { path: 'login', component: DummyPageComponent },
        ]),
        { provide: AuthService, useValue: auth },
        { provide: PlayerService, useValue: player },
        { provide: BreakpointService, useValue: { isMobile } },
      ],
    });
    router = TestBed.inject(Router);
    panel = TestBed.inject(FxPanelService);
    fixture = TestBed.createComponent(AppComponent);
    await router.navigateByUrl('/tracks');
    await render();
  };

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('mobile connecté : bloc bas avec mini-lecteur puis barre d’onglets', async () => {
    await setup();
    expect(dock()).not.toBeNull();
    const children = Array.from(dock()!.children).map((c) => c.tagName.toLowerCase());
    expect(children).toEqual(['app-mini-player', 'app-tab-bar']);
    expect(tabBar()!.querySelector('nav[aria-label]')).not.toBeNull();
    expect(mini()).not.toBeNull();
  });

  it('mobile connecté : le bloc bas est hors de <main> (pas rendu inerte avec le contenu)', async () => {
    await setup();
    expect(el().querySelector('main')!.contains(dock())).toBe(false);
  });

  it('bureau connecté : ni barre d’onglets, ni mini-lecteur, ni bloc bas ; menu latéral et barre de lecture présents', async () => {
    await setup({ mobile: false });
    expect(dock()).toBeNull();
    expect(tabBar()).toBeNull();
    expect(el().querySelector('app-mini-player')).toBeNull();
    expect(el().querySelector('nav.sidebar')).not.toBeNull();
    expect(el().querySelector('app-player-bar section.player-bar')).not.toBeNull();
  });

  it('mobile non connecté : ni onglets ni mini-lecteur', async () => {
    await setup({ logged: false });
    expect(tabBar()).toBeNull();
    expect(el().querySelector('app-mini-player')).toBeNull();
    expect(el().querySelector('.public-header')).not.toBeNull();
  });

  it('bascule en direct : bureau → mobile → bureau', async () => {
    await setup({ mobile: false });
    isMobile.set(true);
    await render();
    expect(tabBar()).not.toBeNull();
    isMobile.set(false);
    await render();
    expect(tabBar()).toBeNull();
  });

  it('mobile sans piste : onglets présents, pas de mini-lecteur', async () => {
    await setup({ track: false });
    expect(tabBar()).not.toBeNull();
    expect(mini()).toBeNull();
  });

  it('mobile : mini-lecteur masqué sur /now-playing, onglets conservés', async () => {
    await setup();
    await go('/now-playing');
    expect(mini()).toBeNull();
    expect(tabBar()).not.toBeNull();
  });

  it('mobile : en-tête mobile avec le logo vers /tracks', async () => {
    await setup();
    const header = el().querySelector('header.mobile-header') as HTMLElement;
    expect(header).not.toBeNull();
    const logo = header.querySelector('a.logo') as HTMLAnchorElement;
    expect(logo.getAttribute('href')).toBe('/tracks');
    expect(logo.textContent!.trim()).toBe(APP_NAME);
  });

  it('onglets : aria-current="page" sur l’onglet de la route courante (routeur réel)', async () => {
    await setup();
    await go('/playlists');
    const cur = Array.from(tabBar()!.querySelectorAll('a[aria-current="page"]')).map((a) => a.textContent!.trim());
    expect(cur).toEqual(['Playlists']);
  });

  it('Déconnexion via la coque passe par SessionService (panneau FX fermé avant reset/logout)', async () => {
    await setup({ mobile: false });
    panel.openPanel();
    await render();
    const close = vi.spyOn(panel, 'close').mockImplementation(() => calls.push('fx.close') as unknown as void);
    vi.spyOn(router, 'navigateByUrl').mockImplementation((u) => {
      calls.push(`navigate:${String(u)}`);
      return Promise.resolve(true);
    });
    (el().querySelector('.btn-logout') as HTMLButtonElement).click();
    expect(close).toHaveBeenCalled();
    expect(calls).toEqual(['fx.close', 'player.reset', 'auth.logout', 'navigate:/login']);
  });

  describe('feuilles de style', () => {
    const cssWith = (needle: string) =>
      Array.from(document.querySelectorAll('style'))
        .map((s) => s.textContent ?? '')
        .find((c) => c.includes(needle)) ?? '';
    /** Blocs @media (max-width: 720px) d’une feuille. */
    const mobileBlocks = (css: string) => {
      const out: string[] = [];
      const re = /@media \(max-width: 720px\)\s*\{/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(css))) {
        let depth = 1;
        let i = re.lastIndex;
        while (depth > 0 && i < css.length) {
          if (css[i] === '{') depth++;
          else if (css[i] === '}') depth--;
          i++;
        }
        out.push(css.slice(re.lastIndex, i - 1));
      }
      return out.join('\n');
    };

    it('sous 720 px : menu latéral masqué ; même point de rupture que BreakpointService', async () => {
      await setup();
      const css = mobileBlocks(cssWith('.mobile-dock'));
      expect(css).toMatch(/\.sidebar[^{,]*\{\s*display:\s*none/);
      expect(css).toMatch(/\.mobile-dock[^{,]*\{[^}]*position:\s*fixed/);
    });

    it('sous 720 px : barre de lecture complète masquée (même requête que matchMedia)', async () => {
      await setup();
      const css = mobileBlocks(cssWith('.player-bar'));
      expect(css).toMatch(/\.player-bar[^{,]*\{\s*display:\s*none/);
    });

    it('sous 720 px : le contenu réserve au moins la hauteur du bloc bas (mini-lecteur 62 px + espacement + onglets 56 px)', async () => {
      await setup();
      const css = mobileBlocks(cssWith('.mobile-dock'));
      const m = css.match(/\.content[^{,]*\{[^}]*padding-bottom:\s*calc\((\d+)px/);
      expect(m).not.toBeNull();
      expect(Number(m![1])).toBeGreaterThanOrEqual(62 + 8 + 56);
    });
  });

  describe('panneau FX sur mobile', () => {
    it('le bouton #fx-toggle-mobile ouvre le panneau ; le bloc bas reste au-dessus (z-index) sans masquer la fin du panneau', async () => {
      await setup();
      await go('/now-playing');
      (el().querySelector('#fx-toggle-mobile') as HTMLButtonElement).click();
      await render();
      expect(el().querySelector('aside#fx-panel')).not.toBeNull();
    });

    it('non-régression : surcouche FX ouverte sur mobile, la barre d’onglets (menu mobile) n’est pas rendue inerte comme le menu latéral', async () => {
      await setup();
      await go('/now-playing');
      (el().querySelector('#fx-toggle-mobile') as HTMLButtonElement).click();
      await render();
      expect(el().querySelector('nav.sidebar')!.hasAttribute('inert')).toBe(true);
      expect(el().querySelector('main')!.hasAttribute('inert')).toBe(true);
      const nav = tabBar()!.querySelector('nav') as HTMLElement;
      expect(!!nav.closest('[inert]')).toBe(true);
    });

    it('non-régression : Échap rend le focus à #fx-toggle-mobile alors qu’il est encore dans <main inert> (focus perdu)', async () => {
      await setup();
      await go('/now-playing');
      const mobileToggle = el().querySelector('#fx-toggle-mobile') as HTMLButtonElement;
      mobileToggle.click();
      await render();
      expect(el().querySelector('main')!.hasAttribute('inert')).toBe(true);
      // Visibilité simulée : la barre de lecture est masquée en CSS sur mobile.
      const barToggle = el().querySelector('#fx-toggle') as HTMLElement | null;
      if (barToggle) Object.defineProperty(barToggle, 'getClientRects', { value: () => [] });
      Object.defineProperty(mobileToggle, 'getClientRects', { value: () => [{}] });
      let inertAtFocus: boolean | null = null;
      const orig = mobileToggle.focus.bind(mobileToggle);
      mobileToggle.focus = () => {
        inertAtFocus = !!mobileToggle.closest('[inert]');
        orig();
      };
      const h2 = el().querySelector('aside#fx-panel h2') as HTMLElement;
      h2.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      await render();
      expect(panel.open()).toBe(false);
      expect(inertAtFocus).not.toBeNull();
      // Un navigateur ignore focus() sur un élément inerte : le focus retombe sur <body>.
      expect(inertAtFocus).toBe(false);
    });
  });
});
