/** Fonctions pures de la page « Mon profil » (avatar, dates, validation, export). */

/** Bornes de longueur du nom affiché. */
export const NAME_MIN = 2;
export const NAME_MAX = 50;

/** Initiales (2 lettres max) d'un nom : « Ada Lovelace » → « AL », « alice » → « AL », vide → « ? ». */
export function initials(name: string | null | undefined): string {
  const text = (name ?? '').normalize('NFC').trim();
  // Mots réduits à leurs lettres, chiffres et emoji (graphèmes entiers, ZWJ compris) :
  // la ponctuation (« ( », « « ») ne devient pas une initiale.
  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{M}\p{N}\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f]/gu, ''))
    .filter(Boolean);
  if (words.length === 0) return '?';
  const letters = words.length === 1 ? graphemes(words[0]).slice(0, 2) : [graphemes(words[0])[0], graphemes(words[words.length - 1])[0]];
  return letters.map(upper).join('');
}

/** Découpe en graphèmes (caractères visibles), avec repli sur les points de code. */
function graphemes(value: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new (l: string, o: { granularity: string }) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
  if (Seg) return Array.from(new Seg('fr', { granularity: 'grapheme' }).segment(value), (s) => s.segment);
  return Array.from(value);
}

/** Majuscule d'un graphème, sans l'allonger (« ß » resterait « SS » : on le garde tel quel). */
function upper(g: string): string {
  const u = g.toLocaleUpperCase('fr-FR');
  return graphemes(u).length > 1 ? g : u;
}

/** Hachage déterministe (FNV-1a 32 bits) d'une chaîne. */
export function hashString(value: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Dégradé déterministe de l'avatar, dérivé de l'identifiant (deux teintes voisines). */
export function avatarGradient(id: string): string {
  const h = hashString(id);
  const hue = h % 360;
  const hue2 = (hue + 40 + ((h >>> 9) % 60)) % 360;
  // Teintes assez sombres pour que les initiales blanches gardent un contraste ≥ 3:1 (grand texte, WCAG 1.4.3).
  return `linear-gradient(135deg, hsl(${hue} 65% 34%) 0%, hsl(${hue2} 70% 24%) 100%)`;
}

function parseDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** « 12 mars 2026 » (ou « — » si la date est invalide). */
export function formatMemberSince(iso: string | null | undefined): string {
  const d = parseDate(iso);
  if (!d) return '—';
  const text = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  // Usage typographique : « 1er mars ».
  return text.replace(/^1 /, '1er ');
}

/** Ancienneté lisible : « depuis aujourd'hui », « depuis 5 jours », « depuis 8 mois », « depuis 2 ans ». */
export function formatSeniority(iso: string | null | undefined, now: Date = new Date()): string {
  const d = parseDate(iso);
  if (!d) return '';
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (days <= 0) return "depuis aujourd'hui";
  if (days < 31) return `depuis ${days} jour${days > 1 ? 's' : ''}`;
  let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth();
  if (now.getDate() < d.getDate()) months--;
  months = Math.max(1, months);
  if (months < 12) return `depuis ${months} mois`;
  const years = Math.floor(months / 12);
  return `depuis ${years} an${years > 1 ? 's' : ''}`;
}

/** Résultat de la validation d'un nouveau nom. */
export type NameCheck = { ok: true; value: string } | { ok: false; error: string | null };

/** Valide un nom (espaces rognés, 2 à 50 caractères) ; `error: null` si inchangé (rien à envoyer). */
export function checkName(raw: string, current: string): NameCheck {
  const value = raw.trim();
  if (value === current.trim()) return { ok: false, error: null };
  if (value.length < NAME_MIN) return { ok: false, error: `Le nom doit comporter au moins ${NAME_MIN} caractères.` };
  if (value.length > NAME_MAX) return { ok: false, error: `Le nom ne doit pas dépasser ${NAME_MAX} caractères.` };
  return { ok: true, value };
}

/** Taille lisible en français : « 1,5 Mo ». */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  const digits = i === 0 || v >= 100 ? 0 : 1;
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(v)} ${units[i]}`;
}

/** Nom de fichier d'export : `sillon-<nom>-<AAAA-MM-JJ>.json` (nom simplifié en ASCII). */
export function exportFileName(name: string, now: Date = new Date()): string {
  const slug =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'profil';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `sillon-${slug}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`;
}

/** Profil public exporté (jamais de jeton). */
export interface PublicProfile {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

/** Construit le document d'export : seules les clés listées sont copiées (aucun jeton). */
export function buildExport(input: {
  profile: PublicProfile;
  playlists: readonly unknown[];
  presets: readonly unknown[];
  history: readonly unknown[];
  preferences: Record<string, unknown>;
  now?: Date;
}): Record<string, unknown> {
  const { id, name, email, createdAt } = input.profile;
  return {
    format: 'sillon-export',
    version: 1,
    exportedAt: (input.now ?? new Date()).toISOString(),
    profile: { id, name, email, createdAt },
    playlists: [...input.playlists],
    presets: [...input.presets],
    history: [...input.history],
    preferences: { ...input.preferences },
  };
}
