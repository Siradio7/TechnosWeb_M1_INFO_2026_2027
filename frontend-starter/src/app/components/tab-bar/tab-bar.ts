import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IconComponent } from '../../shared/components/icon/icon';

/** Barre d'onglets fixe en bas de l'écran (navigation principale sur mobile). */
@Component({
  selector: 'app-tab-bar',
  imports: [RouterLink, RouterLinkActive, IconComponent],
  templateUrl: './tab-bar.html',
  styleUrl: './tab-bar.css',
})
export class TabBarComponent {
  /** Onglets affichés : route, icône et libellé. */
  readonly tabs = [
    { path: '/tracks', icon: 'library', label: 'Bibliothèque' },
    { path: '/playlists', icon: 'playlist', label: 'Playlists' },
    { path: '/effects', icon: 'studio', label: 'Studio' },
    { path: '/profile', icon: 'user', label: 'Profil' },
  ] as const;
}
