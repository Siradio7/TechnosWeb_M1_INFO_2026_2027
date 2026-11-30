import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { ICON_PATHS, IconName } from './icon-paths';

/**
 * Icône SVG inline (24×24) qui hérite de la couleur du texte.
 * Décorative par défaut (aria-hidden) ; porte un nom accessible si `label` est fourni.
 */
@Component({
  selector: 'app-icon',
  templateUrl: './icon.html',
  styleUrl: './icon.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconComponent {
  /** Nom de l'icône à afficher. */
  readonly name = input.required<IconName>();
  /** Taille en pixels (largeur et hauteur). */
  readonly size = input(20);
  /** Libellé accessible ; null pour une icône décorative. */
  readonly label = input<string | null>(null);

  /** Définition du tracé correspondant au nom. */
  protected readonly path = computed(() => ICON_PATHS[this.name()]);
}
