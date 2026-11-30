import { Component, computed, inject } from '@angular/core';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { formatTime } from './format-time';

/** Barre de lecture fixe en bas de l'écran (contrôles du lecteur global). */
@Component({
  selector: 'app-player-bar',
  templateUrl: './player-bar.html',
  styleUrl: './player-bar.css',
})
export class PlayerBarComponent {
  readonly player = inject(PlayerService);
  readonly engine = inject(AudioEngineService);
  readonly formatTime = formatTime;

  /** Libellé du mode de répétition. */
  readonly repeatLabel = computed(() => {
    const r = this.player.repeat();
    return r === 'off' ? 'Répétition : off' : r === 'all' ? 'Répétition : all' : 'Répétition : one';
  });

  onSeek(event: Event): void {
    this.player.seek(Number((event.target as HTMLInputElement).value));
  }

  onVolume(event: Event): void {
    this.engine.setVolume(Number((event.target as HTMLInputElement).value));
  }
}
