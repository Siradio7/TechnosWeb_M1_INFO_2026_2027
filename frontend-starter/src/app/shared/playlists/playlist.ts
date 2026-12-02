/** Instantané d'affichage d'une piste dans une playlist (l'id fait foi). */
export interface PlaylistTrack {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  size: number;
}

/** Playlist d'un utilisateur, stockée dans IndexedDB. */
export interface Playlist {
  id: string;
  ownerId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  tracks: PlaylistTrack[];
}

/** Longueur maximale d'un nom de playlist. */
export const PLAYLIST_NAME_MAX = 60;
/** Nombre maximal de morceaux dans une playlist. */
export const PLAYLIST_TRACKS_MAX = 500;
