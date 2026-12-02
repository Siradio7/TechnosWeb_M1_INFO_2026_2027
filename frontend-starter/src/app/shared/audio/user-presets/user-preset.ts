import { RackEffectKind } from '../effects/rack-effect';

/** Pédale enregistrée dans un preset. */
export interface PresetRackEntry {
  kind: RackEffectKind;
  enabled: boolean;
  mix: number;
  params: Record<string, number>;
}

/** Réglages capturés par un preset. */
export interface PresetSettings {
  playbackRate: number;
  preservePitch: boolean;
  eqEnabled: boolean;
  eqGains: number[];
  rack: PresetRackEntry[];
}

/** Preset utilisateur sauvegardé dans IndexedDB. */
export interface UserPreset {
  id: string;
  ownerId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  trackId: string | null;
  trackTitle: string | null;
  settings: PresetSettings;
}
