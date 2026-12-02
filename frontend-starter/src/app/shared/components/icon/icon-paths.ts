/** Noms des icônes disponibles. */
export type IconName =
  | 'library' | 'studio' | 'playlist' | 'user' | 'logout'
  | 'play' | 'pause' | 'previous' | 'next' | 'shuffle' | 'repeat' | 'repeat-one'
  | 'volume' | 'volume-mute' | 'plus' | 'more' | 'close' | 'search' | 'trash'
  | 'queue-add' | 'chevron-down' | 'chevron-up' | 'upload' | 'wave' | 'grip'
  | 'arrow-up' | 'arrow-down' | 'keyboard' | 'edit';

/** Tracés SVG (viewBox 24×24) ; `filled` indique une icône pleine. */
export const ICON_PATHS: Record<IconName, { d: string; filled?: boolean }> = {
  library: { d: 'M4 4v16M9 4v16M14 4l6 16' },
  studio: { d: 'M6 4v16M12 4v16M18 4v16M4 14h4M10 8h4M16 16h4' },
  playlist: { d: 'M4 6h12M4 12h12M4 18h8M17 18a2 2 0 1 0 4 0V10' },
  user: { d: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0' },
  logout: { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9' },
  play: { d: 'M7 4.5v15a1 1 0 0 0 1.5.86l12-7.5a1 1 0 0 0 0-1.72l-12-7.5A1 1 0 0 0 7 4.5Z', filled: true },
  pause: { d: 'M6 4h4v16H6ZM14 4h4v16h-4Z', filled: true },
  previous: { d: 'M5 4h2v16H5ZM20 4.5v15a.8.8 0 0 1-1.2.7L8.5 12.7a.8.8 0 0 1 0-1.4L18.8 3.8a.8.8 0 0 1 1.2.7Z', filled: true },
  next: { d: 'M17 4h2v16h-2ZM4 4.5v15a.8.8 0 0 0 1.2.7l10.3-7.5a.8.8 0 0 0 0-1.4L5.2 3.8a.8.8 0 0 0-1.2.7Z', filled: true },
  shuffle: { d: 'M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5' },
  repeat: { d: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3' },
  'repeat-one': { d: 'M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3M11 10l1-1v6' },
  volume: { d: 'M11 5 6 9H2v6h4l5 4V5ZM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14' },
  'volume-mute': { d: 'M11 5 6 9H2v6h4l5 4V5ZM22 9l-6 6M16 9l6 6' },
  plus: { d: 'M12 5v14M5 12h14' },
  more: { d: 'M12 6h.01M12 12h.01M12 18h.01' },
  close: { d: 'M18 6 6 18M6 6l12 12' },
  search: { d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM21 21l-5-5' },
  trash: { d: 'M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6' },
  'queue-add': { d: 'M3 6h12M3 12h12M3 18h8M18 14v8M14 18h8' },
  'chevron-down': { d: 'm6 9 6 6 6-6' },
  'chevron-up': { d: 'm18 15-6-6-6 6' },
  upload: { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12' },
  wave: { d: 'M3 10v4M7 6v12M11 3v18M15 8v8M19 5v14' },
  grip: { d: 'M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01' },
  'arrow-up': { d: 'M12 19V5M5 12l7-7 7 7' },
  'arrow-down': { d: 'M12 5v14M19 12l-7 7-7-7' },
  keyboard: { d: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM6 9h.01M10 9h.01M14 9h.01M18 9h.01M8 13h.01M12 13h.01M16 13h.01M7 16h10' },
  edit: { d: 'M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4' },
};
