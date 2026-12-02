/// <reference types="node" />
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ProfilePreferencesService, REDUCE_MOTION_CLASS, REDUCE_MOTION_KEY } from './profile-preferences.service';

const root = process.cwd();
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const stylesCss = stripComments(readFileSync(join(root, 'src/styles.css'), 'utf8'));

/** Contenu d'un bloc `@media (prefers-reduced-motion: reduce) { … }` (accolades équilibrées). */
function reducedMotionBlocks(css: string): string[] {
  const out: string[] = [];
  const re = /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(css))) {
    let depth = 1;
    let i = re.lastIndex;
    for (; i < css.length && depth > 0; i++) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
    }
    out.push(css.slice(re.lastIndex, i - 1));
  }
  return out;
}
/** Règles `sélecteur { déclarations }` (un seul niveau). */
function rules(block: string): { selectors: string[]; body: string }[] {
  return [...block.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')).filter(Boolean),
    body: m[2].replace(/\s+/g, ' ').trim(),
  }));
}
function withoutMedia(css: string): string {
  return css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
}
function cssFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? cssFiles(p) : p.endsWith('.css') ? [p] : [];
  });
}

describe('ProfilePreferencesService (adverse)', () => {
  const html = () => document.documentElement;
  beforeEach(() => {
    localStorage.removeItem(REDUCE_MOTION_KEY);
    html().classList.remove(REDUCE_MOTION_CLASS);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    localStorage.removeItem(REDUCE_MOTION_KEY);
    html().classList.remove(REDUCE_MOTION_CLASS);
  });

  it.each(['TRUE', '1', 'yes', '{"on":true}', 'true ', '', 'null'])('valeur stockée corrompue %j → désactivé, pas de classe', (raw) => {
    localStorage.setItem(REDUCE_MOTION_KEY, raw);
    const s = TestBed.inject(ProfilePreferencesService);
    expect(s.reduceMotion()).toBe(false);
    expect(html().classList.contains(REDUCE_MOTION_CLASS)).toBe(false);
  });

  it('retire une classe résiduelle au démarrage si la préférence est absente', () => {
    html().classList.add(REDUCE_MOTION_CLASS);
    TestBed.inject(ProfilePreferencesService);
    expect(html().classList.contains(REDUCE_MOTION_CLASS)).toBe(false);
  });

  it('localStorage indisponible (lecture et écriture lèvent) : pas d’exception, préférence en mémoire', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('SecurityError');
    });
    const s = TestBed.inject(ProfilePreferencesService);
    expect(s.reduceMotion()).toBe(false);
    expect(() => s.setReduceMotion(true)).not.toThrow();
    expect(s.reduceMotion()).toBe(true);
    expect(html().classList.contains(REDUCE_MOTION_CLASS)).toBe(true);
    expect(() => s.setReduceMotion(false)).not.toThrow();
    expect(html().classList.contains(REDUCE_MOTION_CLASS)).toBe(false);
  });

  it('prefersReducedMotion : préférence locale OU système ; matchMedia absent toléré', () => {
    vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: q.includes('prefers-reduced-motion'), media: q })));
    const s = TestBed.inject(ProfilePreferencesService);
    expect(s.prefersReducedMotion()).toBe(true);
    vi.stubGlobal('matchMedia', undefined);
    expect(s.prefersReducedMotion()).toBe(false);
    s.setReduceMotion(true);
    expect(s.prefersReducedMotion()).toBe(true);
  });

  it('bascules répétées : classe et stockage restent cohérents', () => {
    const s = TestBed.inject(ProfilePreferencesService);
    for (let i = 0; i < 7; i++) s.setReduceMotion(i % 2 === 0);
    expect(s.reduceMotion()).toBe(true);
    expect(html().classList.contains(REDUCE_MOTION_CLASS)).toBe(true);
    expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBe('true');
  });

  it('AppComponent injecte le service (classe appliquée au démarrage de l’application)', () => {
    const appTs = readFileSync(join(root, 'src/app/components/app/app.ts'), 'utf8');
    expect(appTs).toMatch(/inject\(ProfilePreferencesService\)/);
  });

  describe('CSS html.reduce-motion', () => {
    it('styles.css : chaque règle du bloc @media a son équivalent html.reduce-motion (mêmes déclarations)', () => {
      const [media] = reducedMotionBlocks(stylesCss);
      expect(media).toBeTruthy();
      const outside = rules(withoutMedia(stylesCss));
      for (const r of rules(media)) {
        for (const sel of r.selectors) {
          const expected = sel.startsWith('::') ? `html.${REDUCE_MOTION_CLASS}${sel}` : `html.${REDUCE_MOTION_CLASS} ${sel}`;
          const match = outside.find((o) => o.selectors.includes(expected));
          expect(match, `sélecteur manquant : ${expected}`).toBeTruthy();
          expect(match!.body).toBe(r.body);
        }
      }
    });

    it(
      'non-régression : les blocs prefers-reduced-motion des composants qui fixent autre chose que animation/transition (transform, scale, opacity) n’ont pas d’équivalent html.reduce-motion',
      () => {
        const missing: string[] = [];
        for (const file of cssFiles(join(root, 'src/app'))) {
          const css = stripComments(readFileSync(file, 'utf8'));
          for (const block of reducedMotionBlocks(css)) {
            for (const r of rules(block)) {
              // Ce que la règle globale `html.reduce-motion *` couvre déjà : transition / animation.
              const extra = r.body
                .split(';')
                .map((d) => d.trim())
                .filter((d) => d && !/^(transition|animation)\s*:/.test(d));
              if (extra.length === 0) continue;
              const mirrored = /(?<!d-)\breduce-motion\b/.test(css); // « prefers-reduced-motion » ne correspond pas
              if (!mirrored) missing.push(`${file.replace(root + '/', '')} → ${r.selectors.join(', ')} { ${extra.join('; ')} }`);
            }
          }
        }
        expect(missing).toEqual([]);
      },
    );
  });
});
