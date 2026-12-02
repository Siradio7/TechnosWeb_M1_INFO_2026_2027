import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList } from '@angular/cdk/drag-drop';
import { Component, ElementRef, Injector, afterNextRender, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IconComponent } from '../../shared/components/icon/icon';
import { CoverComponent } from '../../shared/components/cover/cover';
import { Track } from '../../shared/models/track.model';
import { LibraryIndexService } from '../../shared/playlists/library-index.service';
import { PLAYLIST_NAME_MAX, Playlist, PlaylistTrack } from '../../shared/playlists/playlist';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { PlayerService } from '../../shared/services/player.service';

function errorText(e: unknown, fallback: string): string {
  return e instanceof Error && e.message ? e.message : fallback;
}

/** Page « Playlists » : créer, renommer, supprimer, ordonner et lire des playlists. */
@Component({
  imports: [IconComponent, CoverComponent, RouterLink, CdkDropList, CdkDrag, CdkDragHandle],
  templateUrl: './playlists-page.html',
  styleUrl: './playlists-page.css',
})
export class PlaylistsPageComponent {
  readonly service = inject(PlaylistService);
  readonly library = inject(LibraryIndexService);
  readonly player = inject(PlayerService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly maxLength = PLAYLIST_NAME_MAX;
  readonly newName = signal('');
  readonly creating = signal(false);
  readonly success = signal('');
  readonly failure = signal('');
  readonly announcement = signal('');
  readonly editing = signal(false);
  readonly editName = signal('');

  private readonly selectedId = signal<string | null>(null);
  /** Playlist affichée : la sélection, sinon la première. */
  readonly selected = computed<Playlist | null>(() => {
    const list = this.service.playlists();
    return list.find((p) => p.id === this.selectedId()) ?? list[0] ?? null;
  });

  /** Pistes de la bibliothèque complète par id. */
  private readonly libraryById = computed(() => new Map(this.library.tracks().map((t) => [t.id, t])));

  /** Pistes jouables de la playlist sélectionnée (présentes dans la bibliothèque). */
  readonly playable = computed<Track[]>(() => {
    const p = this.selected();
    if (!p) return [];
    const map = this.libraryById();
    return p.tracks.map((t) => map.get(t.id)).filter((t): t is Track => !!t);
  });

  constructor() {
    void this.library.refresh().then((tracks) => {
      if (tracks) void this.service.refreshSnapshots(tracks).catch(() => undefined);
    });
  }

  /** Vrai si la piste est absente de la bibliothèque complète (seulement une fois l'index chargé). */
  isUnavailable(t: PlaylistTrack): boolean {
    return this.library.loaded() && !this.library.ids().has(t.id);
  }

  countLabel(n: number): string {
    return `${n} morceau${n > 1 ? 'x' : ''}`;
  }

  select(p: Playlist): void {
    this.cancelEditSilently();
    this.selectedId.set(p.id);
  }

  onNewName(event: Event): void {
    this.newName.set((event.target as HTMLInputElement).value);
  }

  async create(event: Event): Promise<void> {
    event.preventDefault();
    if (this.creating() || !this.service.available || !this.newName().trim()) return;
    this.clearMessages();
    this.creating.set(true);
    try {
      const p = await this.service.create(this.newName());
      this.cancelEditSilently();
      this.selectedId.set(p.id);
      this.newName.set('');
      this.success.set(`Playlist « ${p.name} » créée.`);
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de créer la playlist.'));
    } finally {
      this.creating.set(false);
    }
  }

  playAll(): void {
    const list = this.playable();
    if (list.length) this.player.playQueue(list, 0);
  }

  playFrom(t: PlaylistTrack): void {
    const list = this.playable();
    const index = list.findIndex((x) => x.id === t.id);
    if (index >= 0) this.player.playQueue(list, index);
  }

  startRename(): void {
    const p = this.selected();
    if (!p) return;
    this.clearMessages();
    this.editName.set(p.name);
    this.editing.set(true);
    this.focusLater('#playlist-rename-input', true);
  }

  onEditName(event: Event): void {
    this.editName.set((event.target as HTMLInputElement).value);
  }

  cancelRename(): void {
    this.clearMessages();
    this.editing.set(false);
    this.focusLater('button[data-action="rename"]');
  }

  onRenameKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancelRename();
    }
  }

  async confirmRename(event: Event): Promise<void> {
    event.preventDefault();
    const p = this.selected();
    if (!p) return;
    this.clearMessages();
    try {
      await this.service.rename(p.id, this.editName());
      this.editing.set(false);
      this.success.set(`Playlist renommée en « ${this.editName().trim()} ».`);
      this.focusLater('button[data-action="rename"]');
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de renommer la playlist.'));
    }
  }

  async removePlaylist(): Promise<void> {
    const p = this.selected();
    if (!p || !window.confirm(`Supprimer définitivement la playlist « ${p.name} » ?`)) return;
    this.clearMessages();
    const list = this.service.playlists();
    const index = list.findIndex((x) => x.id === p.id);
    const neighbour = list[index + 1] ?? list[index - 1] ?? null;
    try {
      await this.service.remove(p.id);
      this.cancelEditSilently();
      this.selectedId.set(neighbour?.id ?? null);
      this.success.set(`Playlist « ${p.name} » supprimée.`);
      this.focusLater(neighbour ? `button[data-playlist-id="${neighbour.id}"]` : '#new-playlist-name');
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de supprimer la playlist.'));
    }
  }

  async removeTrack(t: PlaylistTrack, index: number): Promise<void> {
    const p = this.selected();
    if (!p) return;
    this.clearMessages();
    const neighbour = p.tracks[index + 1] ?? p.tracks[index - 1] ?? null;
    try {
      await this.service.removeTrack(p.id, t.id);
      this.announcement.set(`« ${t.title} » retiré de la playlist.`);
      this.focusLater(neighbour ? `li[data-track-id="${neighbour.id}"] button[data-action="remove"]` : 'button[data-action="rename"]');
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de retirer le morceau.'));
    }
  }

  /**
   * Monte ou descend un morceau. Le focus reste sur le morceau déplacé : si le bouton utilisé
   * devient désactivé (première ou dernière position), il passe sur le bouton opposé.
   */
  async move(t: PlaylistTrack, index: number, delta: -1 | 1): Promise<void> {
    const p = this.selected();
    if (!p) return;
    const target = index + delta;
    if (target < 0 || target >= p.tracks.length) return;
    this.clearMessages();
    try {
      await this.service.moveTrackTo(p.id, t.id, target);
      this.announcement.set(`« ${t.title} » déplacé en position ${target + 1} sur ${p.tracks.length}.`);
      const direction = delta < 0 ? 'up' : 'down';
      const opposite = delta < 0 ? 'down' : 'up';
      afterNextRender(
        () => {
          const item = this.host.nativeElement.querySelector(`li[data-track-id="${t.id}"]`);
          const same = item?.querySelector<HTMLButtonElement>(`button[data-move="${direction}"]`);
          const other = item?.querySelector<HTMLButtonElement>(`button[data-move="${opposite}"]`);
          (same && !same.disabled ? same : other)?.focus();
        },
        { injector: this.injector },
      );
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de déplacer le morceau.'));
    }
  }

  async drop(event: CdkDragDrop<PlaylistTrack[]>): Promise<void> {
    const p = this.selected();
    if (!p || event.previousIndex === event.currentIndex) return;
    const t = p.tracks[event.previousIndex];
    this.clearMessages();
    try {
      await this.service.moveTrackTo(p.id, t.id, event.currentIndex);
      this.announcement.set(`« ${t.title} » déplacé en position ${event.currentIndex + 1} sur ${p.tracks.length}.`);
    } catch (e) {
      this.failure.set(errorText(e, 'Impossible de déplacer le morceau.'));
    }
  }

  private cancelEditSilently(): void {
    this.editing.set(false);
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
