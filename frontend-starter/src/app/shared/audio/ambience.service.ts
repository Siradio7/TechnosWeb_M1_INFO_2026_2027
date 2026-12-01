import { inject, Injectable } from '@angular/core';
import { PlayerService } from '../services/player.service';
import { AMBIENCE_PRESETS } from './ambience-presets';
import { EffectsRackService } from './effects-rack.service';
import { EqualizerService } from './equalizer.service';

/** Applique les ambiances prédéfinies (vitesse, hauteur, égaliseur, pédalier). */
@Injectable({ providedIn: 'root' })
export class AmbienceService {
  private readonly player = inject(PlayerService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);

  /** Applique l'ambiance nommée (nom inconnu ignoré). */
  apply(name: string): void {
    const preset = AMBIENCE_PRESETS.find((p) => p.name === name);
    if (!preset) return;
    this.player.setPlaybackRate(preset.playbackRate);
    this.player.setPreservePitch(preset.preservePitch);
    this.equalizer.setGains(preset.eqGains);
    if (preset.eqGains.some((g) => g !== 0)) this.equalizer.setEnabled(true);
    this.rack.replaceAll(preset.rack);
  }
}
