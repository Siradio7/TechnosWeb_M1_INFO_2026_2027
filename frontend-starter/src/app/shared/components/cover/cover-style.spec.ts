import { describe, it, expect } from 'vitest';
import { coverStyle } from './cover-style';

const PALETTE = ['#F5A524', '#FFC35C', '#E0567A', '#6D5BFF', '#2DD4BF', '#1E3A8A', '#3B0A45'];
const seeds = Array.from({ length: 100 }, (_, i) => `track-${i}-${(i * 7919).toString(36)}`);

/** Recette = forme de la chaîne sans les nombres ni les couleurs. */
const recipe = (bg: string) => bg.replace(/#[0-9A-Fa-f]{6}/g, 'C').replace(/\d+(\.\d+)?/g, 'N');

describe('coverStyle', () => {
  it('est déterministe : même graine → même résultat', () => {
    for (const s of seeds) expect(coverStyle(s)).toEqual(coverStyle(s));
    expect(coverStyle('65f1c0ffee')).toEqual(coverStyle('65f1c0ffee'));
  });

  it('des graines différentes donnent de la variété (≥ 5 recettes et ≥ 50 fonds distincts sur 100)', () => {
    const results = seeds.map(coverStyle);
    expect(new Set(results.map((r) => recipe(r.background))).size).toBeGreaterThanOrEqual(5);
    expect(new Set(results.map((r) => r.background)).size).toBeGreaterThanOrEqual(50);
    expect(new Set(results.map((r) => r.accent)).size).toBeGreaterThanOrEqual(4);
  });

  it('n’utilise que des couleurs de la palette (fond et accent)', () => {
    for (const s of [...seeds, '', 'é', '🎵']) {
      const { background, accent } = coverStyle(s);
      expect(PALETTE).toContain(accent);
      for (const c of background.match(/#[0-9A-Fa-f]{3,8}/g) ?? []) expect(PALETTE).toContain(c.toUpperCase());
      expect(background).not.toMatch(/rgba?\(|hsla?\(/);
    }
  });

  it('renvoie une chaîne CSS de dégradé valide (préfixe, parenthèses équilibrées, angles/positions bornés)', () => {
    for (const s of seeds) {
      const { background } = coverStyle(s);
      expect(background).toMatch(/^(conic-gradient|radial-gradient|linear-gradient)\(/);
      expect(background).toMatch(/\)$/);
      let depth = 0;
      for (const ch of background) {
        if (ch === '(') depth++;
        if (ch === ')') depth--;
        expect(depth).toBeGreaterThanOrEqual(0);
      }
      expect(depth).toBe(0);
      expect(background).not.toMatch(/undefined|NaN/);
      for (const m of background.matchAll(/(\d+)deg/g)) expect(Number(m[1])).toBeLessThan(360);
      for (const m of background.matchAll(/(\d+)%/g)) expect(Number(m[1])).toBeLessThanOrEqual(100);
    }
  });

  it('les couleurs consécutives d’un dégradé sont distinctes (pas d’aplat)', () => {
    for (const s of seeds) {
      const colors = coverStyle(s).background.match(/#[0-9A-F]{6}/gi)!;
      expect(new Set(colors).size).toBeGreaterThanOrEqual(2);
    }
  });

  it('gère la graine vide et les caractères non ASCII', () => {
    for (const s of ['', ' ', 'é', '🎵🎶']) {
      const r = coverStyle(s);
      expect(r.background).toMatch(/^(conic|radial|linear)-gradient\(/);
      expect(r).toEqual(coverStyle(s));
    }
  });
});
