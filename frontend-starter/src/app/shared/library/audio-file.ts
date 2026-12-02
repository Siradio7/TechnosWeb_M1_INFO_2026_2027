/** Types MIME audio autorisés par le backend. */
export const ALLOWED_MIME_TYPES = new Set(['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/x-m4a']);
/** Extensions de secours si le navigateur rapporte un type MIME générique. */
export const ALLOWED_EXTENSIONS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.mp4']);
/** Taille maximale autorisée : 25 Mo. */
export const MAX_FILE_SIZE = 25 * 1024 * 1024;

/** Vérifie un fichier audio avant envoi : message d'erreur en français, ou null s'il est valide. */
export function validateAudioFile(file: File): string | null {
  if (file.size > MAX_FILE_SIZE) {
    const sizeMo = (file.size / (1024 * 1024)).toFixed(1);
    return `Fichier trop volumineux (${sizeMo} Mo). La taille maximale autorisée est de 25 Mo.`;
  }
  const dot = file.name.lastIndexOf('.');
  const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
  if (!ALLOWED_MIME_TYPES.has(file.type) && !ALLOWED_EXTENSIONS.has(ext)) {
    return 'Format de fichier non accepté. Veuillez choisir un fichier MP3, WAV, OGG ou M4A.';
  }
  return null;
}
