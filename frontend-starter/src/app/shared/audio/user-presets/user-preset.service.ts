import { effect, inject, Injectable, signal, untracked } from '@angular/core';
import { AuthService } from '../../services/auth.service';
import { PlayerService } from '../../services/player.service';
import { IndexedDbService } from '../../storage/indexed-db.service';
import { RECORD_STORE } from '../../storage/record-store';
import { EffectsRackService } from '../effects-rack.service';
import { EqualizerService } from '../equalizer.service';
import { PresetSettings, UserPreset } from './user-preset';
import { validatePresetSettings } from './validate-preset-settings';
import { Track } from '../../models/track.model';

const AUTO_KEY = 'gpc_preset_auto';
const STORE = 'presets';
/** Longueur maximale d'un nom de preset. */
export const PRESET_NAME_MAX = 60;

/** Format d'export d'un preset. */
interface PresetExport {
  format: 'sillon-preset';
  version: 1;
  name: string;
  settings: PresetSettings;
}

/** Clé de tri insensible à la casse et aux accents. */
function sortKey(name: string): string {
  return name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr');
}

function sortPresets(list: readonly UserPreset[]): UserPreset[] {
  return [...list].sort((a, b) => sortKey(a.name).localeCompare(sortKey(b.name), 'fr'));
}

function newId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `preset-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function message(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Presets « Mes réglages » de l'utilisateur connecté, stockés dans IndexedDB. */
@Injectable({ providedIn: 'root' })
export class UserPresetService {
  private readonly auth = inject(AuthService);
  private readonly player = inject(PlayerService);
  private readonly equalizer = inject(EqualizerService);
  private readonly rack = inject(EffectsRackService);
  private readonly db = inject(IndexedDbService);
  private readonly store = inject(RECORD_STORE);

  private readonly _presets = signal<readonly UserPreset[]>([]);
  /** Presets triés par nom. */
  readonly presets = this._presets.asReadonly();
  private readonly _loading = signal(false);
  readonly loading = this._loading.asReadonly();
  private readonly _error = signal<string | null>(null);
  /** Dernière erreur de stockage (message en français). */
  readonly error = this._error.asReadonly();
  private readonly _autoApply = signal(localStorage.getItem(AUTO_KEY) !== 'false');
  /** Application automatique des presets liés à une piste. */
  readonly autoApply = this._autoApply.asReadonly();
  private readonly _lastAutoApplied = signal<string | null>(null);
  /** Nom du dernier preset appliqué automatiquement. */
  readonly lastAutoApplied = this._lastAutoApplied.asReadonly();
  /** Faux si le stockage persistant est indisponible (IndexedDB absent et dépôt par défaut). */
  readonly available = this.store !== this.db || this.db.available;

  private loadToken = 0;
  /** Dernière piste vue par l'application automatique, et si un preset a déjà été appliqué pour elle. */
  private lastSeenTrackId: string | null = null;
  private appliedForTrack = false;
  /** Enregistrements sérialisés : deux « Enregistrer » rapprochés ne créent pas deux presets homonymes. */
  private writeQueue: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(() => {
      const userId = this.auth.currentUser()?.id ?? null;
      untracked(() => void this.reload(userId));
    });
    effect(() => {
      const track = this.player.currentTrack();
      const list = this._presets();
      const auto = this._autoApply();
      untracked(() => {
        if (!track) {
          this.lastSeenTrackId = null;
          return;
        }
        // Nouvelle piste (y compris un retour A → B → A) : l'application automatique est de nouveau possible.
        if (track.id !== this.lastSeenTrackId) {
          this.lastSeenTrackId = track.id;
          this.appliedForTrack = false;
        }
        if (!auto || this.appliedForTrack) return;
        const linked = list.find((p) => p.trackId === track.id);
        if (!linked) return;
        this.appliedForTrack = true;
        this.applySettings(linked.settings);
        this._lastAutoApplied.set(linked.name);
      });
    });
  }

  /** Active ou désactive l'application automatique (persistée). */
  setAutoApply(b: boolean): void {
    this._autoApply.set(b);
    localStorage.setItem(AUTO_KEY, String(b));
  }

  /** Configuration audio actuelle. */
  captureCurrent(): PresetSettings {
    return {
      playbackRate: this.player.playbackRate(),
      preservePitch: this.player.preservePitch(),
      eqEnabled: this.equalizer.enabled(),
      eqGains: [...this.equalizer.gains()],
      rack: this.rack.slots().map((s) => ({ kind: s.kind, enabled: s.enabled, mix: s.mix, params: { ...s.params } })),
    };
  }

  /**
   * Enregistre la configuration actuelle (remplace un preset de même nom).
   * Le propriétaire, la piste et les réglages sont capturés tout de suite ; seule l'écriture est mise en file,
   * pour que deux « Enregistrer » rapprochés ne créent pas deux presets homonymes.
   */
  save(name: string, linkToCurrentTrack: boolean): Promise<UserPreset> {
    let captured: { clean: string; ownerId: string; token: number; track: Track | null; settings: PresetSettings };
    try {
      captured = {
        clean: this.checkName(name),
        ownerId: this.requireOwner(),
        token: this.loadToken,
        track: linkToCurrentTrack ? this.player.currentTrack() : null,
        settings: this.captureCurrent(),
      };
    } catch (e) {
      return Promise.reject(e);
    }
    // Lier la piste en cours ne doit pas déclencher l'application automatique : ces réglages sont déjà actifs.
    if (captured.track && captured.track.id === this.player.currentTrack()?.id) this.appliedForTrack = true;
    const run = this.writeQueue.then(() => this.doSave(captured));
    this.writeQueue = run.catch(() => undefined);
    return run;
  }

  private async doSave(c: { clean: string; ownerId: string; token: number; track: Track | null; settings: PresetSettings }): Promise<UserPreset> {
    // Recherche du même nom seulement si la liste affichée est toujours celle du propriétaire.
    const existing = c.token === this.loadToken ? this.findByName(c.clean) : undefined;
    const now = new Date().toISOString();
    const preset: UserPreset = {
      id: existing?.id ?? newId(),
      ownerId: c.ownerId,
      name: c.clean,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      trackId: c.track?.id ?? null,
      trackTitle: c.track?.title ?? null,
      settings: c.settings,
    };
    await this.persist(preset, c.token);
    return preset;
  }

  /** Efface le message d'erreur (nouvelle action de l'utilisateur). */
  clearError(): void {
    this._error.set(null);
  }

  /** Applique un preset (vitesse, hauteur, égaliseur, pédalier). */
  apply(id: string): UserPreset | null {
    const p = this._presets().find((x) => x.id === id) ?? null;
    if (p) this.applySettings(p.settings);
    return p;
  }

  /** Renomme un preset. */
  async rename(id: string, name: string): Promise<void> {
    const clean = this.checkName(name);
    const p = this._presets().find((x) => x.id === id);
    if (!p) throw new Error('Preset introuvable.');
    const other = this.findByName(clean);
    if (other && other.id !== id) {
      const err = new Error(`Un réglage nommé « ${clean} » existe déjà.`);
      this._error.set(err.message);
      throw err;
    }
    await this.persist({ ...p, name: clean, updatedAt: new Date().toISOString() });
  }

  /** Supprime un preset. */
  async remove(id: string): Promise<void> {
    // Seuls les presets de l'utilisateur connecté (chargés dans la liste) peuvent être supprimés.
    if (!this._presets().some((p) => p.id === id)) {
      const err = new Error('Preset introuvable.');
      this._error.set(err.message);
      throw err;
    }
    try {
      await this.store.delete(STORE, id);
      this._presets.update((l) => l.filter((p) => p.id !== id));
      this._error.set(null);
    } catch (e) {
      this._error.set(message(e, 'Impossible de supprimer le réglage.'));
      throw e;
    }
  }

  /** Sérialise un preset pour l'export (sans id ni propriétaire). */
  exportToJson(id: string): string {
    const p = this._presets().find((x) => x.id === id);
    if (!p) throw new Error('Preset introuvable.');
    const data: PresetExport = { format: 'sillon-preset', version: 1, name: p.name, settings: p.settings };
    return JSON.stringify(data, null, 2);
  }

  /** Importe un preset depuis un texte JSON exporté. */
  async importFromJson(text: string): Promise<UserPreset> {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("Le fichier n'est pas un JSON valide.");
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
      throw new Error("Le fichier n'est pas un réglage Sillon.");
    }
    const obj = data as Record<string, unknown>;
    if (obj['format'] !== 'sillon-preset') throw new Error("Le fichier n'est pas un réglage Sillon.");
    if (obj['version'] !== 1) throw new Error('Version de réglage non prise en charge.');
    const settings = validatePresetSettings(obj['settings']);
    if (!settings) throw new Error('Les réglages du fichier sont invalides.');
    // Troncature par caractère (pas par unité UTF-16, pour ne pas couper un emoji) puis trim.
    const rawName = typeof obj['name'] === 'string' ? Array.from(obj['name'].trim()).slice(0, PRESET_NAME_MAX).join('').trim() : '';
    const name = rawName || 'Preset importé';
    const existing = this.findByName(name);
    const now = new Date().toISOString();
    const preset: UserPreset = {
      id: existing?.id ?? newId(),
      ownerId: this.requireOwner(),
      name,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      trackId: existing?.trackId ?? null,
      trackTitle: existing?.trackTitle ?? null,
      settings,
    };
    await this.persist(preset);
    return preset;
  }

  private applySettings(s: PresetSettings): void {
    this.player.setPlaybackRate(s.playbackRate);
    this.player.setPreservePitch(s.preservePitch);
    this.equalizer.setGains(s.eqGains);
    this.equalizer.setEnabled(s.eqEnabled);
    this.rack.replaceAll(s.rack);
  }

  private async reload(userId: string | null): Promise<void> {
    const token = ++this.loadToken;
    this._presets.set([]);
    this._error.set(null);
    this.lastSeenTrackId = null;
    this.appliedForTrack = false;
    if (!userId || !this.available) {
      this._loading.set(false);
      return;
    }
    this._loading.set(true);
    try {
      const raw = await this.store.getAllByOwner<UserPreset>(STORE, userId);
      if (token !== this.loadToken) return;
      const valid: UserPreset[] = [];
      for (const p of raw) {
        const settings = validatePresetSettings(p.settings);
        if (settings && typeof p.id === 'string' && typeof p.name === 'string') valid.push({ ...p, settings });
      }
      this._presets.set(sortPresets(valid));
    } catch (e) {
      if (token === this.loadToken) this._error.set(message(e, 'Impossible de charger vos réglages.'));
    } finally {
      if (token === this.loadToken) this._loading.set(false);
    }
  }

  private async persist(preset: UserPreset, token = this.loadToken): Promise<void> {
    try {
      await this.store.put(STORE, preset);
      // L'utilisateur a changé pendant l'écriture : ce preset n'appartient pas à la liste affichée.
      if (token !== this.loadToken || preset.ownerId !== this.auth.currentUser()?.id) return;
      this._presets.update((l) => sortPresets([...l.filter((p) => p.id !== preset.id), preset]));
      this._error.set(null);
    } catch (e) {
      this._error.set(message(e, "Impossible d'enregistrer le réglage."));
      throw e;
    }
  }

  private checkName(name: string): string {
    const clean = name.trim();
    if (clean.length < 1 || clean.length > PRESET_NAME_MAX) {
      const err = new Error(`Le nom doit contenir entre 1 et ${PRESET_NAME_MAX} caractères.`);
      this._error.set(err.message);
      throw err;
    }
    return clean;
  }

  private requireOwner(): string {
    const id = this.auth.currentUser()?.id;
    if (!id) {
      const err = new Error('Connectez-vous pour enregistrer vos réglages.');
      this._error.set(err.message);
      throw err;
    }
    return id;
  }

  private findByName(name: string): UserPreset | undefined {
    const key = sortKey(name);
    return this._presets().find((p) => sortKey(p.name) === key);
  }
}
