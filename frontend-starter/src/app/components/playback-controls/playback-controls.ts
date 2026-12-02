import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { AMBIENCE_PRESETS, AmbiencePreset } from '../../shared/audio/ambience-presets';
import { AmbienceService } from '../../shared/audio/ambience.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { formatRate } from '../../shared/audio/format-rate';
import { KnobComponent } from '../../shared/components/knob/knob';
import {
  CROSSFADE_STEP,
  MAX_CROSSFADE,
  MAX_PLAYBACK_RATE,
  MIN_PLAYBACK_RATE,
  PLAYBACK_RATE_STEP,
  PlayerService,
} from '../../shared/services/player.service';

/** Section « Vitesse et ambiances » du Studio : vitesse, hauteur et ambiances prédéfinies. */
@Component({
  selector: 'app-playback-controls',
  imports: [KnobComponent],
  templateUrl: './playback-controls.html',
  styleUrl: './playback-controls.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlaybackControlsComponent {
  readonly player = inject(PlayerService);
  private readonly ambience = inject(AmbienceService);
  private readonly rack = inject(EffectsRackService);

  readonly min = MIN_PLAYBACK_RATE;
  readonly max = MAX_PLAYBACK_RATE;
  readonly step = PLAYBACK_RATE_STEP;
  readonly presets = AMBIENCE_PRESETS;
  readonly rateText = computed(() => formatRate(this.player.playbackRate()));
  readonly maxCrossfade = MAX_CROSSFADE;
  readonly crossfadeStep = CROSSFADE_STEP;
  /** Texte du potentiomètre de fondu (« Désactivé », « 4 s », « 4,5 s »). */
  readonly crossfadeText = computed(() => {
    const s = this.player.crossfade();
    return s === 0 ? 'Désactivé' : `${String(s).replace('.', ',')} s`;
  });
  /** Message annoncé aux lecteurs d'écran. */
  readonly announcement = signal('');

  onPreservePitch(event: Event): void {
    this.player.setPreservePitch((event.target as HTMLInputElement).checked);
  }

  /** Applique une ambiance, avec confirmation si des pédales seraient remplacées. */
  applyAmbience(preset: AmbiencePreset): void {
    const count = this.rack.slots().length;
    if (count > 0) {
      const what = count > 1 ? `les ${count} pédales actuelles` : 'la pédale actuelle';
      if (!window.confirm(`Remplacer ${what} par l'ambiance « ${preset.label} » ?`)) return;
    }
    this.ambience.apply(preset.name);
    this.announcement.set(`Ambiance « ${preset.label} » appliquée`);
  }
}
