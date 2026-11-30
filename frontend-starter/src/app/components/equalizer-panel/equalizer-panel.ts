import { Component, inject } from '@angular/core';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import {
  EQ_BANDS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  EqPresetName,
} from '../../shared/audio/effects/equalizer-bands';

/** Panneau de réglage de l'égaliseur 10 bandes. */
@Component({
  selector: 'app-equalizer-panel',
  templateUrl: './equalizer-panel.html',
  styleUrl: './equalizer-panel.css',
})
export class EqualizerPanelComponent {
  readonly eq = inject(EqualizerService);
  readonly bands = EQ_BANDS;
  readonly min = EQ_MIN_DB;
  readonly max = EQ_MAX_DB;
  readonly presets = (Object.keys(EQ_PRESETS) as EqPresetName[]).map((name) => ({
    name,
    label: EQ_PRESETS[name].label,
  }));

  /** Libellé accessible d'une bande (« 31 Hz », « 1 kHz »). */
  bandLabel(label: string): string {
    return label.endsWith('k') ? `${label.slice(0, -1)} kHz` : `${label} Hz`;
  }

  /** Valeur en dB avec signe (« +3 dB », « 0 dB », « −6 dB »). */
  formatDb(db: number): string {
    if (db > 0) {
      return `+${db} dB`;
    }
    if (db < 0) {
      return `−${Math.abs(db)} dB`;
    }
    return '0 dB';
  }

  onGain(index: number, event: Event): void {
    this.eq.setGain(index, (event.target as HTMLInputElement).valueAsNumber);
  }

  onPreset(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    if (Object.hasOwn(EQ_PRESETS, value)) {
      this.eq.applyPreset(value as EqPresetName);
    }
  }

  onEnabled(event: Event): void {
    this.eq.setEnabled((event.target as HTMLInputElement).checked);
  }
}
