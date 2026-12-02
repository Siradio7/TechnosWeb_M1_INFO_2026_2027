import { AfterViewInit, Component, ElementRef, computed, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { EFFECT_REGISTRY } from '../../shared/audio/effects/effect-registry';
import { EQ_PRESETS } from '../../shared/audio/effects/equalizer-bands';
import { eqCurvePath } from '../../shared/audio/eq-curve';
import { FxPanelService } from '../../shared/services/fx-panel.service';
import { IconComponent } from '../../shared/components/icon/icon';

/** Nombre maximal de slots affiché dans l'en-tête de la chaîne. */
const MAX_SLOTS = 8;
/** Dimensions de la mini-courbe d'égaliseur. */
const CURVE_W = 280;
const CURVE_H = 56;

/** Panneau latéral « Effets » : résumé de l'égaliseur et du pédalier, activation rapide. */
@Component({
  selector: 'app-fx-panel',
  imports: [RouterLink, IconComponent],
  templateUrl: './fx-panel.html',
  styleUrl: './fx-panel.css',
})
export class FxPanelComponent implements AfterViewInit {
  readonly fxPanel = inject(FxPanelService);
  readonly equalizer = inject(EqualizerService);
  readonly rack = inject(EffectsRackService);

  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');

  readonly maxSlots = MAX_SLOTS;
  readonly curveW = CURVE_W;
  readonly curveH = CURVE_H;

  /** Nom lisible du preset courant. */
  readonly presetLabel = computed(() => {
    const p = this.equalizer.preset();
    return p === 'custom' ? 'Personnalisé' : EQ_PRESETS[p].label;
  });

  /** Tracé SVG de la courbe. */
  readonly curve = computed(() => eqCurvePath(this.equalizer.gains(), CURVE_W, CURVE_H));

  /** Lignes de la chaîne d'effets. */
  readonly rows = computed(() =>
    this.rack.slots().map((s) => ({
      uid: s.uid,
      enabled: s.enabled,
      name: EFFECT_REGISTRY[s.kind].label,
      summary: s.enabled ? `mix ${Math.round(s.mix * 100)} %` : 'Contourné',
    })),
  );

  ngAfterViewInit(): void {
    this.heading().nativeElement.focus();
  }

  onEqToggle(event: Event): void {
    this.equalizer.setEnabled((event.target as HTMLInputElement).checked);
  }

  onSlotToggle(uid: string, event: Event): void {
    this.rack.setEnabled(uid, (event.target as HTMLInputElement).checked);
  }

  /** Échap : ferme le panneau et rend le focus au bouton FX. */
  onEscape(): void {
    this.fxPanel.close();
    // Le bouton FX mobile est dans <main>, encore inerte jusqu'au prochain rendu de la coque, et un focus()
    // sur un élément inerte est ignoré. Le panneau étant fermé, la coque retirera « inert » : on le fait dès
    // maintenant pour pouvoir rendre le focus tout de suite.
    for (const el of Array.from(document.querySelectorAll('[inert]'))) el.removeAttribute('inert');
    // Bouton FX visible : celui de la barre de lecture (bureau) ou de la vue « En cours » (mobile).
    const toggles = Array.from(document.querySelectorAll<HTMLElement>('[aria-controls="fx-panel"]'));
    (toggles.find((el) => el.getClientRects().length > 0) ?? document.getElementById('fx-toggle'))?.focus();
  }
}
