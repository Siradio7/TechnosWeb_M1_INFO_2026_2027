import { PLAYLIST_NAME_MAX, PLAYLIST_TRACKS_MAX, Playlist, PlaylistTrack } from './playlist';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function validateTrack(v: unknown): PlaylistTrack | null {
  if (!isRecord(v)) return null;
  const { id, title, originalName, mimeType, size } = v;
  if (typeof id !== 'string' || !id || typeof title !== 'string' || typeof originalName !== 'string') return null;
  if (typeof mimeType !== 'string' || typeof size !== 'number' || !Number.isFinite(size) || size < 0) return null;
  return { id, title, originalName, mimeType, size };
}

/**
 * Valide une playlist relue du stockage (fonction pure).
 * Renvoie null si la structure est invalide ou n'appartient pas à `ownerId` ;
 * les pistes invalides ou en double sont ignorées, au plus 500 sont gardées.
 */
export function validatePlaylist(value: unknown, ownerId: string): Playlist | null {
  if (!isRecord(value)) return null;
  const { id, ownerId: owner, name, createdAt, updatedAt, tracks } = value;
  if (typeof id !== 'string' || !id || owner !== ownerId) return null;
  if (typeof name !== 'string') return null;
  const clean = name.trim();
  if (clean.length < 1 || clean.length > PLAYLIST_NAME_MAX) return null;
  if (typeof createdAt !== 'string' || typeof updatedAt !== 'string' || !Array.isArray(tracks)) return null;
  const seen = new Set<string>();
  const valid: PlaylistTrack[] = [];
  for (const raw of tracks) {
    const t = validateTrack(raw);
    if (!t || seen.has(t.id)) continue;
    seen.add(t.id);
    valid.push(t);
    if (valid.length >= PLAYLIST_TRACKS_MAX) break;
  }
  return { id, ownerId, name: clean, createdAt, updatedAt, tracks: valid };
}
