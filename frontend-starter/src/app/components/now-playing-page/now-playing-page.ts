import { Component, computed, inject, signal } from '@angular/core';
import { Location } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { formatRate } from '../../shared/audio/format-rate';
import { PlayerService } from '../../shared/services/player.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { EFFECT_REGISTRY } from '../../shared/audio/effects/effect-registry';
import { EQ_PRESETS } from '../../shared/audio/effects/equalizer-bands';
import { IconComponent } from '../../shared/components/icon/icon';
import { CoverComponent } from '../../shared/components/cover/cover';
import { VisualizerComponent } from '../visualizer/visualizer';
import { MilkdropComponent } from '../milkdrop/milkdrop';
import { WaveformComponent } from '../waveform/waveform';
import { Track } from '../../shared/models/track.model';

/** Type de visuel de la vue « En cours de lecture ». */
export type VisualMode = 'milkdrop' | 'classic';
const VISUAL_MODE_KEY = 'gpc_visual_mode';

function readVisualMode(): VisualMode {
  try {
    return localStorage.getItem(VISUAL_MODE_KEY) === 'classic' ? 'classic' : 'milkdrop';
  } catch {
    return 'milkdrop';
  }
}

/** Vue plein écran « En cours de lecture » : piste, effets actifs, visualiseur et file d'attente. */
@Component({
  selector: 'app-now-playing-page',
  imports: [RouterLink, IconComponent, CoverComponent, VisualizerComponent, MilkdropComponent, WaveformComponent],
  templateUrl: './now-playing-page.html',
  styleUrl: './now-playing-page.css',
})
export class NowPlayingPageComponent {
  readonly player = inject(PlayerService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);
  private readonly location = inject(Location);
  private readonly router = inject(Router);

  /** Visuel affiché : MilkDrop (par défaut) ou visualiseur classique ; mémorisé dans le navigateur. */
  readonly visualMode = signal<VisualMode>(readVisualMode());

  setVisualMode(mode: VisualMode): void {
    this.visualMode.set(mode);
    try {
      localStorage.setItem(VISUAL_MODE_KEY, mode);
    } catch {
      // Stockage indisponible (navigation privée) : le choix vaut pour la session seulement.
    }
  }

  /** Étiquettes des effets actifs (preset d'égaliseur puis slots actifs). */
  readonly fxTags = computed(() => {
    const tags: string[] = [];
    const rate = this.player.playbackRate();
    if (rate !== 1) tags.push(`Vitesse ${formatRate(rate)}`);
    if (this.equalizer.enabled() && this.equalizer.gains().some((g) => g !== 0)) {
      const p = this.equalizer.preset();
      tags.push(`EQ ${p === 'custom' ? 'Personnalisé' : EQ_PRESETS[p].label}`);
    }
    for (const s of this.rack.slots()) {
      if (s.enabled) tags.push(EFFECT_REGISTRY[s.kind].label);
    }
    return tags;
  });

  /** Format lisible (extension ou sous-type MIME). */
  format(track: Track): string {
    const ext = track.originalName.split('.').pop();
    if (ext && ext !== track.originalName) return ext.toUpperCase();
    return (track.mimeType.split('/')[1] ?? track.mimeType).toUpperCase();
  }

  /** Revient à la page précédente, ou à la bibliothèque s'il n'y a pas d'historique. */
  collapse(): void {
    const state = this.location.getState() as { navigationId?: number } | null;
    if (state?.navigationId && state.navigationId > 1) this.location.back();
    else void this.router.navigateByUrl('/tracks');
  }
}
