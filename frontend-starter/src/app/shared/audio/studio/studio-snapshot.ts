import { EFFECT_REGISTRY } from '../effects/effect-registry';
import { RackSlot } from '../effects/rack-slot';

/** État restaurable du Studio (vitesse, égaliseur, pédalier). */
export interface StudioSnapshot {
  playbackRate: number;
  preservePitch: boolean;
  eqGains: readonly number[];
  eqEnabled: boolean;
  slots: readonly RackSlot[];
}

/** Égalité structurelle de deux instantanés. */
export function sameSnapshot(a: StudioSnapshot, b: StudioSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function labelOf(slot: RackSlot): string {
  return EFFECT_REGISTRY[slot.kind]?.label ?? slot.kind;
}

/** Décrit en français le changement entre deux instantanés (sert d'annonce et de clé de regroupement). */
export function describeChange(a: StudioSnapshot, b: StudioSnapshot): string {
  const parts: string[] = [];
  if (a.playbackRate !== b.playbackRate) parts.push('vitesse');
  if (a.preservePitch !== b.preservePitch) parts.push('hauteur');
  if (a.eqEnabled !== b.eqEnabled) parts.push("activation de l'égaliseur");
  else if (JSON.stringify(a.eqGains) !== JSON.stringify(b.eqGains)) parts.push('égaliseur');
  const rack = describeRack(a.slots, b.slots);
  if (rack) parts.push(rack);
  if (parts.length > 1) return 'application de réglages';
  return parts[0] ?? 'réglage';
}

function describeRack(a: readonly RackSlot[], b: readonly RackSlot[]): string | null {
  if (JSON.stringify(a) === JSON.stringify(b)) return null;
  const ua = a.map((s) => s.uid);
  const ub = b.map((s) => s.uid);
  const added = b.filter((s) => !ua.includes(s.uid));
  const removed = a.filter((s) => !ub.includes(s.uid));
  if (added.length === 1 && removed.length === 0) return `ajout de ${labelOf(added[0])}`;
  if (removed.length === 1 && added.length === 0) return `retrait de ${labelOf(removed[0])}`;
  if (added.length > 0 || removed.length > 0) return 'changement de pédalier';
  if (ua.join() !== ub.join()) return 'réordonnancement des pédales';
  const changed = b.filter((s) => JSON.stringify(s) !== JSON.stringify(a.find((x) => x.uid === s.uid)));
  if (changed.length === 1) {
    const before = a.find((x) => x.uid === changed[0].uid)!;
    if (before.enabled !== changed[0].enabled) return `${changed[0].enabled ? 'activation' : 'contournement'} de ${labelOf(changed[0])}`;
    return `réglage de ${labelOf(changed[0])}`;
  }
  return 'réglage des pédales';
}

/**
 * Clé de regroupement d'un changement : précise le potard (pédale + paramètre) ou la bande d'égaliseur touchés,
 * pour que deux réglages différents faits coup sur coup restent deux pas distincts.
 */
export function changeKey(a: StudioSnapshot, b: StudioSnapshot): string {
  const label = describeChange(a, b);
  if (label === 'égaliseur') {
    const bands = b.eqGains.map((g, i) => (g !== a.eqGains[i] ? i : -1)).filter((i) => i >= 0);
    return `eq:${bands.join(',')}`;
  }
  if (label.startsWith('réglage de ')) {
    const slot = b.slots.find((s) => JSON.stringify(s) !== JSON.stringify(a.slots.find((x) => x.uid === s.uid)));
    const before = slot && a.slots.find((x) => x.uid === slot.uid);
    if (slot && before) {
      const names = Object.keys({ ...before.params, ...slot.params }).filter((k) => before.params[k] !== slot.params[k]);
      if (before.mix !== slot.mix) names.push('mix');
      return `slot:${slot.uid}:${names.sort().join(',')}`;
    }
  }
  return label;
}
