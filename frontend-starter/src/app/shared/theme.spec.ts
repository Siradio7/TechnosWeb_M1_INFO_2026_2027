/// <reference types="node" />
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * Garde-fou du thème sombre (UI1) : lit le contenu des feuilles de style et templates
 * depuis le disque (Node est disponible dans l'environnement de test Vitest).
 */
const SRC = join(process.cwd(), 'src');
const read = (p: string) => readFileSync(join(SRC, p), 'utf8');

const walk = (dir: string, ext: string[]): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return walk(p, ext);
    return ext.some((e) => p.endsWith(e)) ? [p] : [];
  });

const componentFiles = (ext: string[]) =>
  walk(join(SRC, 'app'), ext)
    .filter((p) => !p.endsWith('.spec.ts'))
    .map((p) => ({ file: relative(SRC, p), content: readFileSync(p, 'utf8') }));

const styles = read('styles.css');

/** Valeur d'une variable CSS déclarée dans :root. */
const cssVar = (name: string): string => {
  const m = styles.match(new RegExp(`--${name}\\s*:\\s*([^;]+);`));
  if (!m) throw new Error(`variable --${name} absente`);
  return m[1].trim();
};

// --- Contraste WCAG 2.x -------------------------------------------------------
const hexToRgb = (hex: string): [number, number, number] => {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};
const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};
export const luminance = (hex: string) => {
  const [r, g, b] = hexToRgb(hex).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a: string, b: string) => {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
};

describe('thème sombre — styles.css', () => {
  it('déclare color-scheme: dark', () => {
    expect(styles).toMatch(/color-scheme\s*:\s*dark/);
  });

  it('déclare les variables principales (couleurs, rayons, espacements, polices)', () => {
    const vars = [
      'color-bg', 'color-surface', 'color-surface-2', 'color-border', 'color-text', 'color-text-muted',
      'color-accent', 'color-accent-hover', 'color-on-accent', 'color-error', 'color-success',
      'radius-sm', 'radius-md', 'radius-pill',
      'space-1', 'space-2', 'space-3', 'space-4', 'space-5', 'space-6',
      'font-body', 'font-display', 'focus-ring',
    ];
    for (const v of vars) expect(styles, v).toMatch(new RegExp(`--${v}\\s*:`));
    expect(cssVar('color-bg').toUpperCase()).toBe('#07080A');
    expect(cssVar('color-surface').toUpperCase()).toBe('#171A1F');
    expect(cssVar('color-surface-2').toUpperCase()).toBe('#1F232A');
    expect(cssVar('color-accent').toUpperCase()).toBe('#F5A524');
    expect(cssVar('font-body')).toContain('Inter');
    expect(cssVar('font-display')).toContain('Space Grotesk');
  });

  it('toute variable var(--x) utilisée dans les CSS est déclarée dans styles.css', () => {
    const used = new Set<string>();
    for (const { content } of [...componentFiles(['.css']), { content: styles }]) {
      for (const m of content.matchAll(/var\(--([a-z0-9-]+)/gi)) used.add(m[1]);
    }
    for (const v of used) {
      if (v.startsWith('mat-') || v.startsWith('mdc-')) continue;
      expect(styles, `--${v}`).toMatch(new RegExp(`--${v}\\s*:`));
    }
  });

  it('a un :focus-visible visible (outline non nul)', () => {
    expect(styles).toMatch(/:focus-visible\s*\{[^}]*outline\s*:\s*var\(--focus-ring\)/);
    expect(cssVar('focus-ring')).toMatch(/\d+px\s+solid/);
  });

  it('définit .sr-only et respecte prefers-reduced-motion', () => {
    expect(styles).toMatch(/\.sr-only\s*\{[^}]*position\s*:\s*absolute/);
    expect(styles).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)/);
  });
});

describe('thème sombre — index.html', () => {
  const html = read('index.html');
  it('titre « Sillon », lang fr', () => {
    expect(html).toMatch(/<title>\s*Sillon\s*<\/title>/);
    expect(html).toMatch(/<html[^>]*lang="fr"/);
  });
  it('charge Inter et Space Grotesk depuis Google Fonts avec preconnect', () => {
    expect(html).toMatch(/rel="preconnect"[^>]*href="https:\/\/fonts\.googleapis\.com"/);
    expect(html).toMatch(/rel="preconnect"[^>]*href="https:\/\/fonts\.gstatic\.com"[^>]*crossorigin/);
    expect(html).toMatch(/fonts\.googleapis\.com\/css2\?[^"]*family=Inter/);
    expect(html).toMatch(/fonts\.googleapis\.com\/css2\?[^"]*family=Space\+Grotesk/);
  });
});

describe('thème sombre — composants', () => {
  const OLD_GREENS = /#(1d755e|276c57|123d32)\b/i;

  it('aucun CSS de composant ne contient les anciennes couleurs vertes', () => {
    const offenders = componentFiles(['.css']).filter((f) => OLD_GREENS.test(f.content)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it('aucun template ni composant TS ne contient les anciennes couleurs vertes (styles inline compris)', () => {
    const offenders = componentFiles(['.html', '.ts'])
      .filter((f) => OLD_GREENS.test(f.content))
      .map((f) => `${f.file}: ${f.content.match(new RegExp(`.*${OLD_GREENS.source}.*`, 'i'))![0].trim()}`);
    expect(offenders).toEqual([]);
  });

  it('aucun fond blanc (#fff, #ffffff, white) dans les CSS de composant', () => {
    const re = /background(-color)?\s*:\s*[^;]*(#fff\b|#ffffff\b|\bwhite\b)/i;
    const offenders = componentFiles(['.css']).filter((f) => re.test(f.content)).map((f) => f.file);
    expect(offenders).toEqual([]);
  });

  it('aucun fond hexadécimal clair (luminance > 0,4) dans les CSS et styles inline des composants', () => {
    const offenders: string[] = [];
    for (const f of componentFiles(['.css', '.html'])) {
      for (const m of f.content.matchAll(/background(?:-color)?\s*:\s*[^;"]*?(#[0-9a-f]{6}|#[0-9a-f]{3})\b/gi)) {
        if (luminance(m[1]) > 0.4) offenders.push(`${f.file}: ${m[0]}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("aucune couleur codée en dur dans un attribut style inline des templates (utiliser les variables)", () => {
    const offenders = componentFiles(['.html'])
      .flatMap((f) => (f.content.match(/style="[^"]*#[0-9a-f]{3,8}[^"]*"/gi) ?? []).map((s) => `${f.file}: ${s}`));
    expect(offenders).toEqual([]);
  });

  it('la barre de lecture est collante (sticky) et reste dans le flux : elle ne masque pas le contenu', () => {
    const barCss = read('app/components/player-bar/player-bar.css');
    expect(barCss).toMatch(/\.player-bar\s*\{[^}]*position\s*:\s*sticky/);
    expect(barCss).toMatch(/\.player-bar\s*\{[^}]*bottom\s*:\s*0/);
    expect(barCss).not.toMatch(/position\s*:\s*fixed/);
  });

  it('aucun composant ne supprime le focus (outline: none / 0) sans alternative', () => {
    const offenders = componentFiles(['.css'])
      .filter((f) => /outline\s*:\s*(none|0)\s*[;}]/i.test(f.content))
      .map((f) => f.file);
    expect(offenders).toEqual([]);
  });
});

describe('contrastes WCAG (texte normal ≥ 4,5:1)', () => {
  it('la fonction de contraste est correcte (noir/blanc = 21, identique = 1)', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  const text = cssVar('color-text');
  const muted = cssVar('color-text-muted');
  const bg = cssVar('color-bg');
  const surface = cssVar('color-surface');
  const surface2 = cssVar('color-surface-2');
  const accent = cssVar('color-accent');
  const onAccent = cssVar('color-on-accent');
  const error = cssVar('color-error');
  const success = cssVar('color-success');

  const pairs: [string, string, string][] = [
    ['texte / fond', text, bg],
    ['texte / surface', text, surface],
    ['texte / surface-2', text, surface2],
    ['texte atténué / fond', muted, bg],
    ['texte atténué / surface', muted, surface],
    ['texte atténué / surface-2', muted, surface2],
    ['on-accent / accent', onAccent, accent],
    ['accent / surface', accent, surface],
    ['accent / surface-2', accent, surface2],
    ['erreur / surface', error, surface],
    ['succès / surface', success, surface],
    ['snackbar erreur : texte / #3A1F22', text, '#3A1F22'],
    ['snackbar erreur : bouton / #3A1F22', error, '#3A1F22'],
    ['snackbar succès : bouton / #1F232A', success, '#1F232A'],
  ];

  for (const [name, fg, bgc] of pairs) {
    it(`${name} (${fg} sur ${bgc}) ≥ 4,5:1`, () => {
      expect(contrast(fg, bgc)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('la couleur inline du message de succès du profil (#1d755e) est lisible sur la surface', () => {
    // profile-page.html utilise encore un style inline vert de l'ancien thème.
    const html = read('app/components/profile-page/profile-page.html');
    const m = html.match(/style="color:\s*(#[0-9a-f]{3,6})/i);
    const color = m ? m[1] : success;
    expect(contrast(color, surface)).toBeGreaterThanOrEqual(4.5);
  });
});

// --- UX1 : effets visuels globaux -------------------------------------------
type RGBA = [number, number, number, number];
const parseColor = (c: string): RGBA => {
  const m = c.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+))?\s*\)/);
  if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
  const [r, g, b] = hexToRgb(c);
  return [r, g, b, 1];
};
/** Composition « source-over » d'une couleur (avec alpha) sur un fond opaque. */
const over = (fg: RGBA, bg: [number, number, number], alphaScale = 1): [number, number, number] => {
  const a = fg[3] * alphaScale;
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)) as [number, number, number];
};
const toHex = (rgb: [number, number, number]) =>
  '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();

describe('UX1 — variables et classes globales (styles.css)', () => {
  it('fond de page #07080A', () => {
    expect(cssVar('color-bg').toUpperCase()).toBe('#07080A');
  });

  it('déclare --glass-bg, --glass-bg-strong, --glass-border, --glass-blur, --glow-accent, --gradient-accent', () => {
    expect(parseColor(cssVar('glass-bg'))[3]).toBeGreaterThan(0);
    expect(parseColor(cssVar('glass-bg'))[3]).toBeLessThan(1);
    expect(parseColor(cssVar('glass-bg-strong'))[3]).toBeGreaterThan(parseColor(cssVar('glass-bg'))[3]);
    expect(cssVar('glass-border')).toMatch(/rgba\(/);
    expect(cssVar('glass-blur')).toMatch(/^\d+px$/);
    expect(cssVar('glow-accent')).toMatch(/rgba\(245,\s*165,\s*36/);
    expect(cssVar('gradient-accent')).toMatch(/^linear-gradient\(/);
  });

  it('.glass : fond translucide, bordure, rayon et backdrop-filter (+ préfixe -webkit-)', () => {
    const rule = styles.match(/\.glass\s*\{([^}]*)\}/)![1];
    expect(rule).toMatch(/background:\s*var\(--glass-bg\)/);
    expect(rule).toMatch(/border:\s*1px solid var\(--glass-border\)/);
    expect(rule).toMatch(/border-radius:/);
    expect(rule).toMatch(/(^|[^-])backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
    expect(rule).toMatch(/-webkit-backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
  });

  it('@supports not (backdrop-filter) : repli opaque pour .glass', () => {
    const m = styles.match(/@supports\s+not\s*\(backdrop-filter:[^{]*\{\s*\.glass\s*\{([^}]*)\}/);
    expect(m).not.toBeNull();
    const bgc = m![1].match(/background:\s*([^;]+)/)![1].trim();
    const resolved = bgc.startsWith('var(') ? cssVar(bgc.slice(6, -1)) : bgc;
    expect(parseColor(resolved)[3]).toBe(1);
    expect(contrast(cssVar('color-text-muted'), resolved)).toBeGreaterThanOrEqual(4.5);
  });

  it('prefers-reduced-motion : coupe transitions/animations, les transitions de vue et le déplacement au survol', () => {
    const block = styles.slice(styles.search(/@media\s*\(prefers-reduced-motion:\s*reduce\)/));
    expect(block).toMatch(/transition:\s*none\s*!important/);
    expect(block).toMatch(/animation:\s*none\s*!important/);
    expect(block).toMatch(/::view-transition-old\(root\)[^{]*::view-transition-new\(root\)\s*\{[^}]*animation:\s*none/);
    expect(block).toMatch(/:hover[^{]*\{[^}]*transform:\s*none/);
  });

  it('plus aucune classe snackbar MatSnackBar dans styles.css', () => {
    expect(styles).not.toMatch(/snackbar/i);
  });

  it('bouton principal : texte on-accent lisible sur chaque couleur du dégradé (≥ 4,5:1)', () => {
    const stops = cssVar('gradient-accent').match(/#[0-9A-Fa-f]{6}/g)!;
    expect(stops.length).toBeGreaterThanOrEqual(2);
    for (const s of stops) expect(contrast(cssVar('color-on-accent'), s), s).toBeGreaterThanOrEqual(4.5);
  });
});

describe('UX1 — transitions de vue (main.ts)', () => {
  const main = read('main.ts');
  it('withViewTransitions avec skipInitialTransition', () => {
    expect(main).toMatch(/withViewTransitions\(\s*\{[^]*skipInitialTransition:\s*true/);
  });
  it('onViewTransitionCreated saute la transition sous prefers-reduced-motion (garde typeof matchMedia)', () => {
    expect(main).toMatch(/onViewTransitionCreated/);
    expect(main).toMatch(/typeof matchMedia === 'function'/);
    expect(main).toMatch(/matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches[^]*transition\.skipTransition\(\)/);
  });
  it('(note) onViewTransitionCreated est une fonction inline non exportée : seule une vérification statique est possible', () => {
    expect(main).not.toMatch(/export\s+(const|function)\s+\w*[Tt]ransition/);
  });
});

describe('UX1 — contraste sur les panneaux en verre au-dessus du fond ambiant (pire cas)', () => {
  const ambient = read('app/components/ambient-background/ambient-background.css');
  const bg = hexToRgb(cssVar('color-bg'));
  const halos = [...ambient.matchAll(/rgba\([^)]*\)/g)].map((m) => parseColor(m[0]));
  const glass = parseColor(cssVar('glass-bg'));

  // Pire cas : centre de chaque halo à opacité maximale (0,77 + 1 × 0,23 = 1), tous superposés.
  let behind: [number, number, number] = bg;
  for (const h of halos) behind = over(h, behind);
  const amberOnly = over(halos[0], bg);
  const panelAll = toHex(over(glass, behind));
  const panelAmber = toHex(over(glass, amberOnly));
  const strong = toHex(over(parseColor(cssVar('glass-bg-strong')), behind));

  it('les halos du fond ambiant sont lus (ambre, turquoise, violet)', () => {
    expect(halos.length).toBeGreaterThanOrEqual(3);
    expect(halos[0].slice(0, 3)).toEqual([245, 165, 36]);
  });

  for (const [name, fgVar] of [['texte', 'color-text'], ['texte atténué', 'color-text-muted']] as const) {
    it(`${name} sur .glass au-dessus du halo ambre seul (${panelAmber}) ≥ 4,5:1`, () => {
      expect(contrast(cssVar(fgVar), panelAmber)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name} sur .glass au-dessus des trois halos superposés (${panelAll}) ≥ 4,5:1`, () => {
      expect(contrast(cssVar(fgVar), panelAll)).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name} sur un toast (--glass-bg-strong, ${strong}) ≥ 4,5:1`, () => {
      expect(contrast(cssVar(fgVar), strong)).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('couleurs d’état du toast (succès, erreur, accent) lisibles sur --glass-bg-strong au pire cas', () => {
    for (const v of ['color-success', 'color-error', 'color-accent']) {
      expect(contrast(cssVar(v), strong), v).toBeGreaterThanOrEqual(4.5);
    }
  });
});
