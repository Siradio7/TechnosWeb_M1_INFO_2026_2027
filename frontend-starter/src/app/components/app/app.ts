import { Component, inject } from '@angular/core';
import { Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../shared/services/auth.service';
import { PlayerService } from '../../shared/services/player.service';
import { KeyboardShortcutsService } from '../../shared/services/keyboard-shortcuts.service';
import { MediaSessionService } from '../../shared/services/media-session.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { PlayerBarComponent } from '../player-bar/player-bar';

/**
 * Composant racine de l'application Guitar Practice Cloud.
 * Affiche l'en-tête de navigation réactif et le conteneur des routes enfants.
 */
@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterOutlet, PlayerBarComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class AppComponent {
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

