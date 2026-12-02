import { effect, inject, Injectable, OnDestroy, signal, untracked } from '@angular/core';
import { AudioEngineService } from './audio-engine.service';
import { EqualizerService } from './equalizer.service';
import { AudioEffect } from './effects/effect';
import { clampParam } from './effects/effect-param';
import { EFFECT_REGISTRY } from './effects/effect-registry';
import { RackEffect, RackEffectKind } from './effects/rack-effect';
import { RackSlot } from './effects/rack-slot';

const STORAGE_KEY = 'gpc_effects_rack';
/** Nombre maximal d'effets dans le pédalier. */
export const MAX_SLOTS = 8;

let uidCounter = 0;

function makeUid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  uidCounter += 1;
  return `slot-${Date.now()}-${uidCounter}`;
}

function clampMix(mix: number, fallback: number): number {
  if (typeof mix !== 'number' || Number.isNaN(mix)) {
    return fallback;
  }
  return Math.min(1, Math.max(0, mix));
}

/** Pédalier d'effets : état persisté des emplacements et assemblage de la chaîne (égaliseur en tête). */
@Injectable({ providedIn: 'root' })
export class EffectsRackService implements OnDestroy {
  private readonly engine = inject(AudioEngineService);
  private readonly equalizer = inject(EqualizerService);

  private readonly _slots = signal<readonly RackSlot[]>([]);
  /** Emplacements dans l'ordre du signal. */
  readonly slots = this._slots.asReadonly();

  private readonly instances = new Map<string, RackEffect>();
  private instancesContext: BaseAudioContext | null = null;
  private lastChain: readonly AudioEffect[] = [];

  constructor() {
    this.load();
    effect(() => {
      const state = this.engine.state();
      this.engine.generation();
      const slots = this._slots();
      const eq = this.equalizer.effect();
      const ctx = this.engine.context;
      if (state !== 'running' || !ctx) {
        return;
      }
      untracked(() => this.sync(ctx, slots, eq));
    });
  }

  /** Ajoute un effet en fin de chaîne (ignoré au-delà de MAX_SLOTS). */
  add(kind: RackEffectKind): void {
    if (!Object.hasOwn(EFFECT_REGISTRY, kind) || this._slots().length >= MAX_SLOTS) {
      return;
    }
    const entry = EFFECT_REGISTRY[kind];
    const params: Record<string, number> = {};
    for (const def of entry.paramDefs) {
      params[def.key] = def.defaultValue;
    }
    this.update([...this._slots(), { uid: makeUid(), kind, enabled: true, mix: entry.defaultMix, params }]);
  }

  /** Retire un effet. */
  remove(uid: string): void {
    this.update(this._slots().filter((s) => s.uid !== uid));
  }

  /** Déplace un effet d'une position à une autre. */
  move(fromIndex: number, toIndex: number): void {
    const slots = [...this._slots()];
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < slots.length;
    if (!valid(fromIndex) || !valid(toIndex) || fromIndex === toIndex) {
      return;
    }
    const [item] = slots.splice(fromIndex, 1);
    slots.splice(toIndex, 0, item);
    this.update(slots);
  }

  /** Active ou met en bypass un effet. */
  setEnabled(uid: string, b: boolean): void {
    this.patch(uid, (s) => ({ ...s, enabled: b }));
    this.instances.get(uid)?.setBypassed(!b);
  }

  /** Règle le mélange dry/wet d'un effet. */
  setMix(uid: string, m: number): void {
    const slot = this.patch(uid, (s) => ({ ...s, mix: clampMix(m, s.mix) }));
    if (slot) {
      this.instances.get(uid)?.setMix(slot.mix);
    }
  }

  /** Règle un paramètre d'un effet (clé inconnue ignorée). */
  setParam(uid: string, key: string, v: number): void {
    const current = this._slots().find((s) => s.uid === uid);
    const def = current && EFFECT_REGISTRY[current.kind].paramDefs.find((d) => d.key === key);
    if (!def) {
      return;
    }
    const value = clampParam(def, v);
    this.patch(uid, (s) => ({ ...s, params: { ...s.params, [key]: value } }));
    this.instances.get(uid)?.setParam(key, value);
  }

  /** Applique un préréglage du registre à un effet (slot ou préréglage inconnu ignoré). */
  applyPreset(uid: string, presetName: string): void {
    const current = this._slots().find((s) => s.uid === uid);
    const preset = current && EFFECT_REGISTRY[current.kind].presets?.find((p) => p.name === presetName);
    if (!current || !preset) {
      return;
    }
    const defs = EFFECT_REGISTRY[current.kind].paramDefs;
    const values: Record<string, number> = {};
    for (const [key, v] of Object.entries(preset.params)) {
      const def = defs.find((d) => d.key === key);
      if (def) {
        values[key] = clampParam(def, v);
      }
    }
    this.patch(uid, (s) => ({ ...s, params: { ...s.params, ...values } }));
    const inst = this.instances.get(uid);
    for (const [key, value] of Object.entries(values)) {
      inst?.setParam(key, value);
    }
  }

  /**
   * Remplace toute la chaîne d'un coup (au plus MAX_SLOTS, kinds inconnus ignorés, valeurs bornées).
   * Une seule écriture et une seule reconstruction ; les anciennes instances sont libérées par sync().
   */
  replaceAll(
    defs: readonly {
      kind: RackEffectKind;
      mix?: number;
      enabled?: boolean;
      params?: Readonly<Record<string, number>>;
    }[],
  ): void {
    const slots: RackSlot[] = [];
    for (const d of defs) {
      if (slots.length >= MAX_SLOTS) {
        break;
      }
      if (!Object.hasOwn(EFFECT_REGISTRY, d.kind)) {
        continue;
      }
      const entry = EFFECT_REGISTRY[d.kind];
      const params: Record<string, number> = {};
      for (const def of entry.paramDefs) {
        const v = d.params && Object.hasOwn(d.params, def.key) ? d.params[def.key] : undefined;
        params[def.key] = typeof v === 'number' && Number.isFinite(v) ? clampParam(def, v) : def.defaultValue;
      }
      slots.push({
        uid: makeUid(),
        kind: d.kind,
        enabled: typeof d.enabled === 'boolean' ? d.enabled : true,
        mix: d.mix === undefined ? entry.defaultMix : clampMix(d.mix, entry.defaultMix),
        params,
      });
    }
    this.update(slots);
  }

  /**
   * Restaure exactement des emplacements (uids compris), par exemple pour Annuler/Rétablir.
   * Les instances déjà construites reçoivent les valeurs restaurées ; les autres sont créées par sync().
   */
  restore(slots: readonly RackSlot[]): void {
    const valid = slots
      .filter((s) => Object.hasOwn(EFFECT_REGISTRY, s.kind))
      .slice(0, MAX_SLOTS)
      .map((s) => ({ ...s, params: { ...s.params } }));
    this.update(valid);
    for (const slot of valid) {
      const inst = this.instances.get(slot.uid);
      if (!inst) {
        continue;
      }
      for (const [key, value] of Object.entries(slot.params)) {
        inst.setParam(key, value);
      }
      inst.setMix(slot.mix);
      inst.setBypassed(!slot.enabled);
    }
  }

  /** Retire tous les effets. */
  clear(): void {
    this.update([]);
  }

  ngOnDestroy(): void {
    for (const inst of this.instances.values()) {
      inst.dispose();
    }
    this.instances.clear();
    this.instancesContext = null;
    this.lastChain = [];
  }

  /** Synchronise les instances vivantes avec les emplacements et recâble si l'ordre a changé. */
  private sync(ctx: BaseAudioContext, slots: readonly RackSlot[], eq: AudioEffect | null): void {
    if (ctx !== this.instancesContext) {
      for (const inst of this.instances.values()) {
        inst.dispose();
      }
      this.instances.clear();
      this.instancesContext = ctx;
      this.lastChain = [];
    }
    const uids = new Set(slots.map((s) => s.uid));
    for (const [uid, inst] of this.instances) {
      if (!uids.has(uid)) {
        inst.dispose();
        this.instances.delete(uid);
      }
    }
    for (const slot of slots) {
      if (!this.instances.has(slot.uid)) {
        const inst = EFFECT_REGISTRY[slot.kind].create(ctx, slot.params);
        for (const [key, value] of Object.entries(slot.params)) {
          inst.setParam(key, value);
        }
        inst.setMix(slot.mix);
        inst.setBypassed(!slot.enabled);
        this.instances.set(slot.uid, inst);
      }
    }
    const chain: AudioEffect[] = [];
    if (eq) {
      chain.push(eq);
    }
    for (const slot of slots) {
      const inst = this.instances.get(slot.uid);
      if (inst) {
        chain.push(inst);
      }
    }
    const same = chain.length === this.lastChain.length && chain.every((e, i) => e === this.lastChain[i]);
    if (!same) {
      this.lastChain = chain;
      this.engine.setEffects(chain);
    }
  }

  private patch(uid: string, fn: (s: RackSlot) => RackSlot): RackSlot | null {
    let result: RackSlot | null = null;
    const next = this._slots().map((s) => {
      if (s.uid !== uid) {
        return s;
      }
      result = fn(s);
      return result;
    });
    if (result) {
      this.update(next);
    }
    return result;
  }

  private update(slots: readonly RackSlot[]): void {
    this._slots.set(slots);
    this.save();
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        return;
      }
      const data: unknown = JSON.parse(raw);
      if (!Array.isArray(data)) {
        return;
      }
      const slots: RackSlot[] = [];
      for (const item of data) {
        if (slots.length >= MAX_SLOTS) {
          break;
        }
        const slot = this.parseSlot(item);
        if (slot && !slots.some((s) => s.uid === slot.uid)) {
          slots.push(slot);
        }
      }
      this._slots.set(slots);
    } catch {
      // JSON invalide ou stockage indisponible : pédalier vide.
    }
  }

  private parseSlot(item: unknown): RackSlot | null {
    if (typeof item !== 'object' || item === null) {
      return null;
    }
    const { uid, kind, enabled, mix, params } = item as Partial<Record<keyof RackSlot, unknown>>;
    if (typeof kind !== 'string' || !Object.hasOwn(EFFECT_REGISTRY, kind)) {
      return null;
    }
    const entry = EFFECT_REGISTRY[kind as RackEffectKind];
    const rawParams = typeof params === 'object' && params !== null ? (params as Record<string, unknown>) : {};
    const parsed: Record<string, number> = {};
    for (const def of entry.paramDefs) {
      const v = Object.hasOwn(rawParams, def.key) ? rawParams[def.key] : undefined;
      parsed[def.key] = typeof v === 'number' && Number.isFinite(v) ? clampParam(def, v) : def.defaultValue;
    }
    return {
      uid: typeof uid === 'string' && uid.length > 0 ? uid : makeUid(),
      kind: kind as RackEffectKind,
      enabled: typeof enabled === 'boolean' ? enabled : true,
      mix: typeof mix === 'number' && Number.isFinite(mix) ? clampMix(mix, entry.defaultMix) : entry.defaultMix,
      params: parsed,
    };
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this._slots()));
    } catch {
      // Stockage indisponible : on ignore.
    }
  }
}
