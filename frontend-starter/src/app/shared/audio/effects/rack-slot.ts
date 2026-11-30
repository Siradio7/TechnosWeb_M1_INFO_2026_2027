import { RackEffectKind } from './rack-effect';

/** Emplacement du pédalier (état sérialisable). */
export interface RackSlot {
  uid: string;
  kind: RackEffectKind;
  enabled: boolean;
  mix: number;
  params: Record<string, number>;
}
