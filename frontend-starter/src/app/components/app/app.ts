import { PlayHistoryService } from '../../shared/library/play-history.service';
import { TrackDurationService } from '../../shared/library/track-duration.service';
import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { KeyboardShortcutsService } from '../../shared/services/keyboard-shortcuts.service';
import { MediaSessionService } from '../../shared/services/media-session.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { PlayerBarComponent } from '../player-bar/player-bar';
import { FxPanelComponent } from '../fx-panel/fx-panel';
import { AmbientBackgroundComponent } from '../ambient-background/ambient-background';
import { ToastHostComponent } from '../toast-host/toast-host';
import { FxPanelService } from '../../shared/services/fx-panel.service';
import { IconComponent } from '../../shared/components/icon/icon';
import { TabBarComponent } from '../tab-bar/tab-bar';
import { MiniPlayerComponent } from '../mini-player/mini-player';
import { BreakpointService } from '../../shared/services/breakpoint.service';
import { SessionService } from '../../shared/services/session.service';
import { ProfilePreferencesService } from '../../shared/profile/profile-preferences.service';
import { APP_NAME } from '../../shared/app-config';

/**
 * Composant racine de l'application.
 * Affiche le menu latéral (connecté) ou un en-tête simple (non connecté) et le conteneur des routes enfants.
 */
@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PlayerBarComponent, FxPanelComponent, IconComponent, AmbientBackgroundComponent, ToastHostComponent, TabBarComponent, MiniPlayerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  /** Nom de l'application affiché dans le menu. */
  readonly appName = APP_NAME;
  readonly auth = inject(AuthService);
  /** État d'ouverture du panneau d'effets. */
  readonly fxPanel = inject(FxPanelService);
  /** Affichage mobile (≤ 720 px) : barre d'onglets et mini-lecteur. */
  readonly breakpoint = inject(BreakpointService);
  private readonly session = inject(SessionService);
  private readonly player = inject(PlayerService);
  /** UX3 : historique d'écoute et durées connues, alimentés dès le démarrage (quelle que soit la page). */
  private readonly playHistory = inject(PlayHistoryService);
  private readonly trackDurations = inject(TrackDurationService);
  private readonly shortcuts = inject(KeyboardShortcutsService);
  private readonly mediaSession = inject(MediaSessionService);
  /** Injecté au démarrage pour appliquer l'égaliseur et le pédalier persistés sans ouvrir la page Effets. */
  private readonly effectsRack = inject(EffectsRackService);
  /** Instancié au démarrage pour l'application automatique des réglages liés à un morceau. */
  private readonly userPresets = inject(UserPresetService);
  /** Applique dès le démarrage la préférence « Réduire les animations ». */
  private readonly profilePrefs = inject(ProfilePreferencesService);

  /** Vrai sous 1100 px : le panneau d'effets devient une surcouche qui rend le reste de la page inerte. */
  readonly narrow = signal(false);

  constructor() {
    const query = typeof matchMedia === 'function' ? matchMedia('(max-width: 1100px)') : null;
    if (query) {
      this.narrow.set(query.matches);
      const onChange = (e: MediaQueryListEvent) => this.narrow.set(e.matches);
      query.addEventListener?.('change', onChange);
      inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', onChange));
    }
    // Sans piste, la barre (et son bouton FX) disparaît : le panneau qu'elle contrôle se ferme aussi.
    effect(() => {
      if (!this.player.currentTrack() && this.fxPanel.open()) {
        this.fxPanel.close();
      }
    });
  }

  /** Surcouche ouverte sur écran étroit : menu et contenu deviennent inertes (pas de focus caché derrière). */
  overlayOpen(): boolean {
    return this.fxPanel.open() && this.narrow();
  }

  /** Déconnecte l'utilisateur, nettoie l'état local et redirige vers /login. */
  logout(): void {
    this.session.logout();
  }
}

