import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './auth.service';
import { PlayerService } from './player.service';
import { FxPanelService } from './fx-panel.service';

/** Opérations de session partagées entre la coque (menu) et la page profil. */
@Injectable({ providedIn: 'root' })
export class SessionService {
  private readonly auth = inject(AuthService);
  private readonly player = inject(PlayerService);
  private readonly fxPanel = inject(FxPanelService);
  private readonly router = inject(Router);

  /** Déconnecte l'utilisateur, nettoie l'état local (lecteur, panneau FX) et redirige vers /login. */
  logout(): void {
    console.debug('[SessionService] Déconnexion effectuée');
    this.fxPanel.close();
    this.player.reset();
    this.auth.logout();
    void this.router.navigateByUrl('/login');
  }
}
