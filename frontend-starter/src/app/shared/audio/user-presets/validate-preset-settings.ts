import { EQ_BANDS, clampDb } from '../effects/equalizer-bands';
import { clampParam } from '../effects/effect-param';
import { EFFECT_REGISTRY } from '../effects/effect-registry';
import { RackEffectKind } from '../effects/rack-effect';
import { MAX_SLOTS } from '../effects-rack.service';
import { MAX_PLAYBACK_RATE, MIN_PLAYBACK_RATE } from '../../services/player.service';
import { PresetRackEntry, PresetSettings } from './user-preset';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Valide et borne des réglages inconnus ; null si la structure est inutilisable. */
export function validatePresetSettings(value: unknown): PresetSettings | null {
  if (!isRecord(value)) return null;
  const { playbackRate, preservePitch, eqEnabled, eqGains, rack } = value;
  if (!Array.isArray(eqGains) || eqGains.length !== EQ_BANDS.length || !Array.isArray(rack)) return null;
  const rate = finite(playbackRate) ? Math.min(MAX_PLAYBACK_RATE, Math.max(MIN_PLAYBACK_RATE, playbackRate)) : 1;
  const entries: PresetRackEntry[] = [];
  for (const raw of rack) {
    if (entries.length >= MAX_SLOTS) break;
    if (!isRecord(raw) || typeof raw['kind'] !== 'string' || !Object.hasOwn(EFFECT_REGISTRY, raw['kind'])) continue;
    const kind = raw['kind'] as RackEffectKind;
    const entry = EFFECT_REGISTRY[kind];
    const rawParams = isRecord(raw['params']) ? raw['params'] : {};
    const params: Record<string, number> = {};
    for (const def of entry.paramDefs) {
      const v = Object.hasOwn(rawParams, def.key) ? rawParams[def.key] : undefined;
      params[def.key] = finite(v) ? clampParam(def, v) : def.defaultValue;
    }
    const mix = raw['mix'];
    entries.push({
      kind,
      enabled: typeof raw['enabled'] === 'boolean' ? raw['enabled'] : true,
      mix: finite(mix) ? Math.min(1, Math.max(0, mix)) : entry.defaultMix,
      params,
    });
  }
  return {
    playbackRate: rate,
    preservePitch: typeof preservePitch === 'boolean' ? preservePitch : true,
    eqEnabled: typeof eqEnabled === 'boolean' ? eqEnabled : true,
    eqGains: eqGains.map((g: unknown) => (finite(g) ? clampDb(g) : 0)),
    rack: entries,
  };
}
