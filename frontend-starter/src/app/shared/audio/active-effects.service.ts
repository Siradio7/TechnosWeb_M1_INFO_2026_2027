import { Injectable, computed, inject } from '@angular/core';
import { PlayerService } from '../services/player.service';
import { AudioEngineService } from './audio-engine.service';
import { EqualizerService } from './equalizer.service';
import { EffectsRackService } from './effects-rack.service';
import { EFFECT_REGISTRY } from './effects/effect-registry';
import { EQ_PRESETS } from './effects/equalizer-bands';
import { formatRate } from './format-rate';

/** Résumé des effets actifs, partagé par la barre de lecture, le mini-lecteur et la vue « En cours ». */
@Injectable({ providedIn: 'root' })
export class ActiveEffectsService {
  private readonly player = inject(PlayerService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);
  private readonly engine = inject(AudioEngineService);

  /** Vrai quand toute la chaîne est contournée (interrupteur « Effets activés » du Studio). */
  readonly bypassed = this.engine.bypassed;

  /** Vrai si l'égaliseur est activé et non plat. */
  private readonly eqActive = computed(() => this.equalizer.enabled() && this.equalizer.gains().some((g) => g !== 0));

  /** Nombre d'effets actifs (slots activés + égaliseur actif et non plat). */
  readonly count = computed(() => this.rack.slots().filter((s) => s.enabled).length + (this.eqActive() ? 1 : 0));

  /** Texte du compteur du bouton FX : « off » si la chaîne est contournée, sinon le nombre d'effets actifs. */
  readonly badge = computed(() => (this.bypassed() ? 'off' : String(this.count())));

  /** Libellé accessible du bouton FX. */
  readonly ariaLabel = computed(() => {
    if (this.bypassed()) return 'Effets (contournés)';
    const n = this.count();
    return `Effets (${n}${n > 1 ? ' actifs)' : ' actif)'}`;
  });

  /** Étiquettes des effets actifs (vitesse, preset d'égaliseur puis slots actifs). */
  readonly tags = computed(() => {
    const tags: string[] = [];
    const rate = this.player.playbackRate();
    if (rate !== 1) tags.push(`Vitesse ${formatRate(rate)}`);
    if (this.eqActive()) {
      const p = this.equalizer.preset();
      tags.push(`EQ ${p === 'custom' ? 'Personnalisé' : EQ_PRESETS[p].label}`);
    }
    for (const s of this.rack.slots()) {
      if (s.enabled) tags.push(EFFECT_REGISTRY[s.kind].label);
    }
    return tags;
  });
}
