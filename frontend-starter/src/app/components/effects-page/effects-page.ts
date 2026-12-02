import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { EffectsRackComponent } from '../effects-rack/effects-rack';
import { EqCurveEditorComponent } from '../eq-curve-editor/eq-curve-editor';
import { PlaybackControlsComponent } from '../playback-controls/playback-controls';
import { UserPresetsComponent } from '../user-presets/user-presets';

/** Page « Studio » : parcours du signal, vitesse et ambiances, égaliseur en courbe , pédalier et « Mes réglages ». */
@Component({
  imports: [PlaybackControlsComponent, EqCurveEditorComponent, EffectsRackComponent, UserPresetsComponent],
  templateUrl: './effects-page.html',
  styleUrl: './effects-page.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EffectsPageComponent {
  private readonly rack = inject(EffectsRackService);
  /** Nombre de pédales actives (non contournées). */
  readonly activePedals = computed(() => this.rack.slots().filter((s) => s.enabled).length);
}
