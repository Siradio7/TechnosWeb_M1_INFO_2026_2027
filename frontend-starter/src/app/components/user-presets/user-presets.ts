import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, signal, untracked } from '@angular/core';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { UserPreset } from '../../shared/audio/user-presets/user-preset';
import { PRESET_NAME_MAX, UserPresetService } from '../../shared/audio/user-presets/user-preset.service';
import { PlayerService } from '../../shared/services/player.service';

/** Taille maximale acceptée pour un fichier importé (un réglage exporté pèse quelques Ko). */
const MAX_IMPORT_BYTES = 256 * 1024;

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Section « Mes réglages » du Studio : enregistrer, appliquer, renommer, exporter et importer des presets. */
@Component({
  selector: 'app-user-presets',
  templateUrl: './user-presets.html',
  styleUrl: './user-presets.css',
})
export class UserPresetsComponent {
  readonly service = inject(UserPresetService);
  private readonly player = inject(PlayerService);
  private readonly rack = inject(EffectsRackService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly maxLength = PRESET_NAME_MAX;
  readonly currentTrack = this.player.currentTrack;
  readonly name = signal('');
  readonly link = signal(false);
  readonly success = signal('');
  readonly failure = signal('');
  readonly announcement = signal('');
  readonly editingId = signal<string | null>(null);
  readonly editName = signal('');
  /** Enregistrement en cours : le bouton est désactivé (pas de double clic). */
  readonly saving = signal(false);
  readonly canSave = computed(() => this.service.available && !this.saving() && this.name().trim().length > 0);

  constructor() {
    effect(() => {
      const name = this.service.lastAutoApplied();
      if (name) untracked(() => this.announcement.set(`Réglages « ${name} » appliqués pour ce morceau`));
    });
  }

  formatDate(iso: string): string {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : DATE_FORMAT.format(d);
  }

  onName(event: Event): void {
    this.name.set((event.target as HTMLInputElement).value);
  }

  onLink(event: Event): void {
    this.link.set((event.target as HTMLInputElement).checked);
  }

  onAuto(event: Event): void {
    this.service.setAutoApply((event.target as HTMLInputElement).checked);
  }

  async save(event: Event): Promise<void> {
    event.preventDefault();
    if (!this.canSave()) return;
    this.clearMessages();
    this.saving.set(true);
    try {
      const p = await this.service.save(this.name(), this.link() && !!this.currentTrack());
      this.success.set(`Réglages « ${p.name} » enregistrés.`);
      this.name.set('');
      this.link.set(false);
    } catch (e) {
      this.failure.set(errorText(e, "Impossible d'enregistrer le réglage."));
    } finally {
      this.saving.set(false);
    }
  }

  apply(p: UserPreset): void {
    const count = this.rack.slots().length;
    if (count > 0) {
      const what = count > 1 ? `les ${count} pédales actuelles` : 'la pédale actuelle';
      if (!window.confirm(`Remplacer ${what} par les réglages « ${p.name} » ?`)) return;
    }
    if (this.service.apply(p.id)) this.announcement.set(`Réglages « ${p.name} » appliqués`);
  }

  startRename(p: UserPreset): void {
    this.clearMessages();
    this.editingId.set(p.id);
    this.editName.set(p.name);
    this.focusLater(`li[data-preset-id="${p.id}"] input[type="text"]`, true);
  }

  onEditName(event: Event): void {
    this.editName.set((event.target as HTMLInputElement).value);
  }

  cancelRename(): void {
    const id = this.editingId();
    this.clearMessages();
    this.editingId.set(null);
    if (id) this.focusLater(`li[data-preset-id="${id}"] button[data-action="rename"]`);
  }

  async confirmRename(event: Event, p: UserPreset): Promise<void> {
    event.preventDefault();
    this.clearMessages();
    try {
      await this.service.rename(p.id, this.editName());
      this.editingId.set(null);
      this.success.set(`Réglage renommé en « ${this.editName().trim()} ».`);
      this.focusLater(`li[data-preset-id="${p.id}"] button[data-action="rename"]`);
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de renommer le réglage.'));
    }
  }

  exportPreset(p: UserPreset): void {
    this.clearMessages();
    try {
      const blob = new Blob([this.service.exportToJson(p.id)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${p.name.replace(/[\\/:*?"<>|]+/g, '_')}.sillon.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (e) {
      this.failure.set(errorText(e, "Impossible d'exporter le réglage."));
    }
  }

  async remove(p: UserPreset): Promise<void> {
    if (!window.confirm(`Supprimer définitivement les réglages « ${p.name} » ?`)) return;
    this.clearMessages();
    // Après suppression, le focus va sur le preset suivant (ou précédent), sinon sur le champ « Nom ».
    const list = this.service.presets();
    const index = list.findIndex((x) => x.id === p.id);
    const neighbour = list[index + 1] ?? list[index - 1];
    try {
      await this.service.remove(p.id);
      this.success.set(`Réglages « ${p.name} » supprimés.`);
      this.focusLater(neighbour ? `li[data-preset-id="${neighbour.id}"] button[data-action="apply"]` : 'form.save input[name="name"]');
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de supprimer le réglage.'));
    }
  }

  async importFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.clearMessages();
    // Un réglage exporté pèse quelques Ko : on refuse les fichiers anormalement gros avant de les lire.
    if (file.size > MAX_IMPORT_BYTES) {
      this.failure.set('Fichier trop volumineux pour être un réglage Sillon.');
      input.value = '';
      return;
    }
    try {
      const p = await this.service.importFromJson(await file.text());
      this.success.set(`Réglages « ${p.name} » importés.`);
    } catch (e) {
      this.failure.set(errorText(e, "Impossible d'importer le fichier."));
    } finally {
      input.value = '';
    }
  }

  private clearMessages(): void {
    this.success.set('');
    this.failure.set('');
    this.service.clearError();
  }

  /** Place le focus sur un élément après le prochain rendu (le DOM visé n'existe pas encore). */
  private focusLater(selector: string, select = false): void {
    afterNextRender(
      () => {
        const el = this.host.nativeElement.querySelector<HTMLElement>(selector);
        el?.focus();
        if (select && el instanceof HTMLInputElement) el.select();
      },
      { injector: this.injector },
    );
  }
}
