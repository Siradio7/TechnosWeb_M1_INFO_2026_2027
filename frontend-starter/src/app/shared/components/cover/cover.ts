import { Component, computed, input } from '@angular/core';
import { IconComponent } from '../icon/icon';
import { coverStyle } from './cover-style';

/** Pochette générée (décorative) : dégradé déterministe dérivé de la graine. */
@Component({
  selector: 'app-cover',
  imports: [IconComponent],
  templateUrl: './cover.html',
  styleUrl: './cover.css',
  host: {
    'aria-hidden': 'true',
    '[class.glow]': 'glow()',
    '[class.playing]': 'playing()',
    '[class.large]': 'size() >= 96',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.background]': 'style().background',
    '[style.--cover-accent]': 'style().accent',
  },
})
export class CoverComponent {
  /** Graine (id du morceau). */
  readonly seed = input.required<string>();
  /** Côté en pixels. */
  readonly size = input(48);
  /** Ajoute une lueur colorée. */
  readonly glow = input(false);
  /** Morceau en cours de lecture. */
  readonly playing = input(false);

  protected readonly style = computed(() => coverStyle(this.seed()));
  protected readonly iconSize = computed(() => Math.round(this.size() * 0.3));
}
