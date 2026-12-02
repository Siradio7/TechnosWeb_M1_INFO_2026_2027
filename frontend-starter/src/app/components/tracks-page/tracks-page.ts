import { Component, DestroyRef, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { HttpEvent, HttpEventType } from '@angular/common/http';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Track } from '../../shared/models/track.model';
import { TrackService } from '../../shared/services/track.service';
import { PlayerService } from '../../shared/services/player.service';
import { IconComponent } from '../../shared/components/icon/icon';
import { PlaylistService } from '../../shared/playlists/playlist.service';
import { PLAYLIST_NAME_MAX, Playlist } from '../../shared/playlists/playlist';

// Nombre de pistes demandées par page (maximum accepté par le backend)
const PAGE_SIZE = 20;

/** Normalise un texte pour une recherche insensible à la casse et aux accents. */
function normalize(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

// Types MIME audio autorisés par le backend
const ALLOWED_MIME_TYPES = new Set([
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/mp4',
  'audio/x-m4a',
]);

// Extensions de secours si le navigateur rapporte un type MIME générique
const ALLOWED_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.mp4']);

// Taille maximale autorisée : 25 Mo (25 * 1024 * 1024 octets)
const MAX_FILE_SIZE = 25 * 1024 * 1024;

/**
 * Composant de gestion de la bibliothèque audio :
 * - Pagination serveur avec contrôles aux bornes
 * - Téléversement multipart avec progression (0-100%) et validation locale (taille <= 25 Mo et format audio)
 * - Lecture et mise en file via le lecteur global (PlayerService)
 * - Suppression de pistes avec confirmation, protection anti-rebond et notifications SnackBar
 */
@Component({
  imports: [ReactiveFormsModule, IconComponent],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.css',
})
export class TracksPageComponent {
  private readonly service = inject(TrackService);
  private readonly snackBar = inject(MatSnackBar);
  readonly player = inject(PlayerService);
  readonly playlists = inject(PlaylistService);
  /** Les requêtes en cours sont annulées si l'on quitte la page : aucun effet sur un composant détruit. */
  private readonly destroyRef = inject(DestroyRef);

  // État de la liste paginée
  readonly tracks = signal<Track[]>([]);
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly deletingTrackId = signal<string | null>(null);
  /** Nombre total de pistes renvoyé par l'API. */
  readonly total = signal(0);
  /** Taille de page utilisée pour la numérotation des lignes. */
  readonly pageSize = PAGE_SIZE;

  /** Texte de recherche locale (filtre la page courante). */
  readonly query = signal('');
  /** Pistes de la page courante filtrées par titre ou nom de fichier. */
  readonly filteredTracks = computed(() => {
    const q = normalize(this.query().trim());
    if (!q) return this.tracks();
    return this.tracks().filter(
      (t) => normalize(t.title).includes(q) || normalize(t.originalName).includes(q),
    );
  });

  // Fenêtre d'import et bouton qui l'ouvre (pour restituer le focus)
  private readonly uploadDialog = viewChild<ElementRef<HTMLDialogElement>>('uploadDialog');
  private readonly importButton = viewChild<ElementRef<HTMLButtonElement>>('importButton');
  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  // Fenêtre « Ajouter à une playlist »
  private readonly playlistDialog = viewChild<ElementRef<HTMLDialogElement>>('playlistDialog');
  /** Piste en cours d'ajout et bouton d'origine (pour restituer le focus). */
  readonly playlistTarget = signal<Track | null>(null);
  private playlistOrigin: HTMLElement | null = null;
  readonly playlistNameMax = PLAYLIST_NAME_MAX;
  readonly newPlaylistName = signal('');
  readonly playlistBusy = signal(false);
  readonly playlistResult = signal('');
  readonly playlistError = signal('');

  // État du formulaire d'upload et progression
  readonly title = new FormControl('', { nonNullable: true });
  file?: File;
  readonly uploading = signal(false);
  readonly uploadProgress = signal<number | null>(null);
  readonly uploadError = signal('');
  readonly uploadSuccess = signal('');

  constructor() {
    this.load();
    this.destroyRef.onDestroy(() => this.clearPlaylistCloseTimer());
  }

  /**
   * Valide localement le fichier sélectionné avant tout envoi HTTP.
   * Vérifie la taille maximale (25 Mo) et les formats audio supportés.
   */
  choose(event: Event): void {
    const input = event.target as HTMLInputElement;
    const selected = input.files?.[0];
    this.uploadError.set('');
    this.uploadSuccess.set('');

    if (!selected) {
      this.file = undefined;
      return;
    }

    // Contrôle de la taille
    if (selected.size > MAX_FILE_SIZE) {
      const sizeMo = (selected.size / (1024 * 1024)).toFixed(1);
      this.uploadError.set(
        `Fichier trop volumineux (${sizeMo} Mo). La taille maximale autorisée est de 25 Mo.`,
      );
      this.file = undefined;
      input.value = '';
      return;
    }

    // Contrôle du format
    const ext = selected.name.slice(selected.name.lastIndexOf('.')).toLowerCase();
    const isMimeValid = ALLOWED_MIME_TYPES.has(selected.type);
    const isExtValid = ALLOWED_EXTENSIONS.has(ext);

    if (!isMimeValid && !isExtValid) {
      this.uploadError.set(
        'Format de fichier non accepté. Veuillez choisir un fichier MP3, WAV, OGG ou M4A.',
      );
      this.file = undefined;
      input.value = '';
      return;
    }

    this.file = selected;
    console.debug('[TracksPage] Fichier valide sélectionné', this.file.name);
  }

  /** Charge la liste des pistes auprès du backend pour la page courante. */
  load(): void {
    this.loading.set(true);
    this.error.set('');

    this.service.list(this.page(), PAGE_SIZE).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        console.debug('[TracksPage] Pistes chargées', response.items.length);
        this.tracks.set(response.items);
        this.pages.set(response.pages);
        this.total.set(response.total);
        this.loading.set(false);
      },
      error: (error: { error?: { message?: string } }) => {
        console.error('[TracksPage] Chargement impossible', error);
        this.error.set(error.error?.message ?? 'Impossible de charger les pistes');
        this.loading.set(false);
      },
    });
  }

  /** Navigation de page avec contrôle strict des bornes [1, pages]. */
  go(targetPage: number): void {
    if (targetPage < 1 || targetPage > this.pages() || targetPage === this.page()) {
      return;
    }
    this.page.set(targetPage);
    this.load();
  }

  /**
   * Envoie le fichier audio et son titre sous forme de FormData multipart
   * avec suivi temps réel de la progression de téléversement (0-100%).
   */
  upload(fileInput: HTMLInputElement): void {
    if (!this.file || this.uploading()) return;

    this.uploading.set(true);
    this.uploadProgress.set(0);
    this.uploadError.set('');
    this.uploadSuccess.set('');

    const trackTitle = this.title.value.trim() || this.file.name;

    this.service.upload(this.file, trackTitle).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (event: HttpEvent<Track>) => {
        if (event.type === HttpEventType.UploadProgress) {
          const percent = event.total ? Math.round((100 * event.loaded) / event.total) : 0;
          this.uploadProgress.set(percent);
          console.debug(`[TracksPage] Progression upload: ${percent}%`);
        } else if (event.type === HttpEventType.Response) {
          const track = event.body!;
          console.debug('[TracksPage] Piste téléversée avec succès', track.id);
          this.uploadSuccess.set(`Piste "${track.title}" importée avec succès !`);
          this.snackBar.open(`Piste "${track.title}" ajoutée avec succès`, 'Fermer', {
            duration: 3500,
            panelClass: ['snackbar-success'],
          });
          this.uploading.set(false);
          this.uploadProgress.set(null);
          this.title.setValue('');
          this.file = undefined;
          fileInput.value = '';
          // Retour sur la première page pour visualiser la nouvelle piste
          this.page.set(1);
          this.load();
          this.closeUpload();
        }
      },
      error: (err: { error?: { message?: string } }) => {
        console.error('[TracksPage] Échec du téléversement', err);
        const message = err.error?.message ?? 'Échec lors du téléversement du fichier';
        this.uploadError.set(message);
        this.snackBar.open(message, 'Fermer', {
          duration: 5000,
          panelClass: ['snackbar-error'],
        });
        this.uploading.set(false);
        this.uploadProgress.set(null);
      },
    });
  }

  /**
   * Supprime la piste sélectionnée avec confirmation préalable,
   * protection anti-rebond (désactivation double-clic),
   * notification SnackBar et gestion spécifique du cas 404.
   */
  deleteTrack(track: Track): void {
    if (this.deletingTrackId()) {
      return; // Empêche un double clic ou suppression simultanée
    }

    if (!confirm(`Supprimer définitivement "${track.title}" ?`)) {
      return;
    }

    this.deletingTrackId.set(track.id);

    this.service.delete(track.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        console.debug('[TracksPage] Piste supprimée', track.id);
        this.deletingTrackId.set(null);

        // Retire la piste de la file du lecteur (arrête la lecture si elle était en cours)
        this.player.removeFromQueue(track.id);
        this.removeFromPlaylists(track.id);

        // Notification de succès via MatSnackBar
        this.snackBar.open(`Piste "${track.title}" supprimée avec succès`, 'Fermer', {
          duration: 3500,
          panelClass: ['snackbar-success'],
        });

        // Si on supprime le dernier élément d'une page > 1, revenir à la page précédente
        if (this.tracks().length === 1 && this.page() > 1) {
          this.page.set(this.page() - 1);
        }
        this.load();
      },
      error: (err: { status?: number; error?: { message?: string } }) => {
        console.error('[TracksPage] Échec de la suppression', err);
        this.deletingTrackId.set(null);

        if (err.status === 404) {
          this.snackBar.open(
            `Cette piste n'existe plus ou a déjà été supprimée.`,
            'Fermer',
            { duration: 5000, panelClass: ['snackbar-error'] }
          );
          this.player.removeFromQueue(track.id);
          this.removeFromPlaylists(track.id);
          // Actualise la liste pour retirer la piste orpheline de l'affichage
          this.load();
        } else {
          const message = err.error?.message ?? 'Impossible de supprimer cette piste';
          this.snackBar.open(message, 'Fermer', {
            duration: 5000,
            panelClass: ['snackbar-error'],
          });
        }
      },
    });
  }

  /** Met à jour le texte de recherche. */
  onSearch(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
  }

  /** Lit toutes les pistes affichées (filtrées) depuis la première. */
  playAll(): void {
    const list = this.filteredTracks();
    if (list.length) this.player.playQueue(list, 0);
  }

  /** Active l'aléatoire si besoin puis lance la lecture depuis une piste au hasard. */
  playShuffled(): void {
    const list = this.filteredTracks();
    if (!list.length) return;
    if (!this.player.shuffle()) this.player.toggleShuffle();
    this.player.playQueue(list, Math.floor(Math.random() * list.length));
  }

  /** Ouvre la fenêtre modale d'import (repli sur l'attribut open si showModal est absent). */
  /** Vide la recherche et rend le focus au champ (le bouton « Effacer » disparaît après le clic). */
  clearSearch(): void {
    this.query.set('');
    this.searchInput()?.nativeElement.focus();
  }

  /** Position d'une piste dans la page (et non dans la liste filtrée), pour une numérotation stable. */
  rowNumber(track: Track): number {
    return (this.page() - 1) * PAGE_SIZE + this.tracks().indexOf(track) + 1;
  }

  openUpload(): void {
    const dialog = this.uploadDialog()?.nativeElement;
    if (!dialog || dialog.open) return;
    // Un message d'un envoi précédent ne doit pas réapparaître à la réouverture.
    this.uploadSuccess.set('');
    this.uploadError.set('');
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  /** Ferme la fenêtre d'import (bloqué pendant un envoi) et rend le focus au bouton Importer. */
  closeUpload(): void {
    if (this.uploading()) return;
    const dialog = this.uploadDialog()?.nativeElement;
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
    this.importButton()?.nativeElement.focus();
  }

  /** Touche Échap : empêche la fermeture native et passe par closeUpload. */
  onDialogCancel(event: Event): void {
    event.preventDefault();
    this.closeUpload();
  }

  /** Retire une piste supprimée de toutes les playlists (échec signalé en console, sans bloquer). */
  private removeFromPlaylists(trackId: string): void {
    this.playlists.removeTrackEverywhere(trackId).catch((e: unknown) =>
      console.error('[TracksPage] Mise à jour des playlists impossible', e),
    );
  }

  /** Vrai si la piste est déjà dans la playlist. */
  inPlaylist(p: Playlist, track: Track): boolean {
    return p.tracks.some((t) => t.id === track.id);
  }

  /** Ouvre la fenêtre « Ajouter à une playlist » pour une piste (focus rendu au bouton d'origine). */
  openAddToPlaylist(track: Track, event: Event): void {
    const dialog = this.playlistDialog()?.nativeElement;
    if (!dialog || dialog.open) return;
    this.clearPlaylistCloseTimer();
    this.playlistOrigin = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.playlistTarget.set(track);
    this.newPlaylistName.set('');
    this.playlistResult.set('');
    this.playlistError.set('');
    this.playlists.clearError();
    if (typeof dialog.showModal === 'function') {
      dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  /** Ferme la fenêtre « Ajouter à une playlist » et rend le focus au bouton d'origine. */
  closeAddToPlaylist(): void {
    this.clearPlaylistCloseTimer();
    const dialog = this.playlistDialog()?.nativeElement;
    if (!dialog) return;
    if (typeof dialog.close === 'function') {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
    this.playlistTarget.set(null);
    const origin = this.playlistOrigin;
    this.playlistOrigin = null;
    if (origin?.isConnected) origin.focus();
  }

  private playlistCloseTimer: ReturnType<typeof setTimeout> | null = null;

  private clearPlaylistCloseTimer(): void {
    if (this.playlistCloseTimer !== null) {
      clearTimeout(this.playlistCloseTimer);
      this.playlistCloseTimer = null;
    }
  }

  /** Touche Échap : passe par closeAddToPlaylist pour restituer le focus. */
  onPlaylistDialogCancel(event: Event): void {
    event.preventDefault();
    this.closeAddToPlaylist();
  }

  onNewPlaylistName(event: Event): void {
    this.newPlaylistName.set((event.target as HTMLInputElement).value);
  }

  /** Ajoute la piste ciblée à une playlist existante. */
  async addToPlaylist(p: Playlist): Promise<void> {
    const track = this.playlistTarget();
    if (!track || this.playlistBusy()) return;
    await this.runPlaylistAction(async () => {
      const added = await this.playlists.addTrack(p.id, track);
      return added ? `« ${track.title} » ajouté à « ${p.name} ».` : `« ${track.title} » est déjà dans « ${p.name} ».`;
    });
  }

  /** Crée une playlist puis y ajoute directement la piste ciblée. */
  async createPlaylistAndAdd(event: Event): Promise<void> {
    event.preventDefault();
    const track = this.playlistTarget();
    if (!track || this.playlistBusy() || !this.newPlaylistName().trim()) return;
    await this.runPlaylistAction(async () => {
      const p = await this.playlists.create(this.newPlaylistName());
      await this.playlists.addTrack(p.id, track);
      this.newPlaylistName.set('');
      return `Playlist « ${p.name} » créée avec « ${track.title} ».`;
    });
  }

  /** Exécute une action de playlist : message de résultat, puis fermeture après un court délai. */
  private async runPlaylistAction(action: () => Promise<string>): Promise<void> {
    this.playlistBusy.set(true);
    this.playlistResult.set('');
    this.playlistError.set('');
    try {
      this.playlistResult.set(await action());
      // Minuterie mémorisée : annulée à la fermeture, à la réouverture et à la destruction du composant,
      // pour ne jamais fermer un dialog rouvert entre-temps pour un autre morceau.
      this.clearPlaylistCloseTimer();
      this.playlistCloseTimer = setTimeout(() => {
        this.playlistCloseTimer = null;
        if (this.playlistTarget() && !this.playlistBusy()) this.closeAddToPlaylist();
      }, 1200);
    } catch (e) {
      this.playlistError.set(e instanceof Error && e.message ? e.message : "Impossible d'ajouter le morceau.");
    } finally {
      this.playlistBusy.set(false);
    }
  }

  /** Formate une taille en octets en Mo ou Ko lisible. */
  formatSize(bytes: number): string {
    if (bytes >= 1024 * 1024) {
      return (bytes / (1024 * 1024)).toFixed(1).replace('.', ',') + ' Mo';
    }
    return Math.round(bytes / 1024) + ' Ko';
  }

  /** Formate une date ISO en chaîne lisible en français. */
  formatDate(isoString: string): string {
    return new Date(isoString).toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });
  }

  /** Simplifie l'affichage du format audio. */
  formatMime(mime: string, fileName = ''): string {
    const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
    if (mime.includes('mpeg')) return 'MP3';
    if (mime.includes('wav')) return 'WAV';
    if (mime.includes('ogg')) return 'OGG';
    if (mime.includes('mp4') || mime.includes('m4a')) return 'M4A';
    if (['mp3', 'wav', 'ogg', 'm4a'].includes(ext)) return ext.toUpperCase();
    return 'AUDIO';
  }

}

