import { Component } from '@angular/core';
import { EqualizerPanelComponent } from '../equalizer-panel/equalizer-panel';
import { EffectsRackComponent } from '../effects-rack/effects-rack';
import { VisualizerComponent } from '../visualizer/visualizer';

/** Page « Effets » regroupant les réglages d'effets audio. */
@Component({
  imports: [VisualizerComponent, EqualizerPanelComponent, EffectsRackComponent],
  templateUrl: './effects-page.html',
  styleUrl: './effects-page.css',
})
export class EffectsPageComponent {}
