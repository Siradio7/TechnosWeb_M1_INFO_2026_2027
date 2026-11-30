import { Component } from '@angular/core';
import { EqualizerPanelComponent } from '../equalizer-panel/equalizer-panel';

/** Page « Effets » regroupant les réglages d'effets audio. */
@Component({
  imports: [EqualizerPanelComponent],
  templateUrl: './effects-page.html',
  styleUrl: './effects-page.css',
})
export class EffectsPageComponent {}
