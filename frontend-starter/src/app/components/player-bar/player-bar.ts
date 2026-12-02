import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { PlayerService } from '../../shared/services/player.service';
import { FxPanelService } from '../../shared/services/fx-panel.service';
import { IconComponent } from '../../shared/components/icon/icon';
import { CoverComponent } from '../../shared/components/cover/cover';
import { formatTime } from './format-time';
import { formatRate } from '../../shared/audio/format-rate';

/** Barre de lecture fixe en bas de l'écran (contrôles du lecteur global). */
@Component({
  selector: 'app-player-bar',
  imports: [IconComponent, RouterLink, CoverComponent],
  templateUrl: './player-bar.html',
  styleUrl: './player-bar.css',
})
export class PlayerBarComponent {
  readonly player = inject(PlayerService);
  readonly engine = inject(AudioEngineService);
  readonly fxPanel = inject(FxPanelService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);
  readonly formatTime = formatTime;

  /** Volume mémorisé avant la coupure du son. */
  private readonly volumeBeforeMute = signal(0.8);

  /** Libellé du mode de répétition. */
  readonly repeatLabel = computed(() => {
    const r = this.player.repeat();
    return r === 'off'
      ? 'Répétition : désactivée'
      : r === 'all'
        ? 'Répétition : toute la file'
        : 'Répétition : ce morceau';
  });

  /** Vitesse formatée (« ×0,85 »). */
  readonly rateText = computed(() => formatRate(this.player.playbackRate()));

  /** Nombre d'effets actifs (slots activés + égaliseur actif et non plat). */
  readonly activeFxCount = computed(() => {
    const slots = this.rack.slots().filter((s) => s.enabled).length;
    const eqOn = this.equalizer.enabled() && this.equalizer.gains().some((g) => g !== 0);
    return slots + (eqOn ? 1 : 0);
  });

  onSeek(event: Event): void {
    this.player.seek(Number((event.target as HTMLInputElement).value));
  }

  onVolume(event: Event): void {
    this.engine.setVolume(Number((event.target as HTMLInputElement).value));
  }

  /** Coupe le son ou rétablit le volume précédent. */
  toggleMute(): void {
    const v = this.engine.volume();
    if (v > 0) {
      this.volumeBeforeMute.set(v);
      this.engine.setVolume(0);
    } else {
      this.engine.setVolume(this.volumeBeforeMute() || 0.8);
    }
  }
}
