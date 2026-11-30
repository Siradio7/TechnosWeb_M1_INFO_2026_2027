import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { KeyboardShortcutsService } from '../../shared/services/keyboard-shortcuts.service';
import { MediaSessionService } from '../../shared/services/media-session.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { PlayerBarComponent } from '../player-bar/player-bar';
import { IconComponent } from '../../shared/components/icon/icon';
import { APP_NAME } from '../../shared/app-config';

/**
 * Composant racine de l'application.
 * Affiche le menu latéral (connecté) ou un en-tête simple (non connecté) et le conteneur des routes enfants.
 */
@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, PlayerBarComponent, IconComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
  /** Nom de l'application affiché dans le menu. */
  readonly appName = APP_NAME;
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly player = inject(PlayerService);
  private readonly shortcuts = inject(KeyboardShortcutsService);
  private readonly mediaSession = inject(MediaSessionService);
  /** Injecté au démarrage pour appliquer l'égaliseur et le pédalier persistés sans ouvrir la page Effets. */
  private readonly effectsRack = inject(EffectsRackService);

  /** Déconnecte l'utilisateur, nettoie l'état local et redirige vers /login. */
  logout(): void {
    console.debug('[AppComponent] Déconnexion effectuée');
    this.player.reset();
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}

