import { describe, it, expect } from 'vitest';
import {
  avatarGradient,
  buildExport,
  checkName,
  exportFileName,
  formatBytes,
  formatMemberSince,
  formatSeniority,
  hashString,
  initials,
  NAME_MAX,
} from './profile-format';

/** Nombre de graphèmes (ce que l'utilisateur perçoit comme « caractères »). */
/** Aucune moitié de paire de substitution isolée. */
const wellFormed = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
const graphemes = (s: string) => [...new Intl.Segmenter('fr', { granularity: 'grapheme' }).segment(s)].length;

// --- Contraste WCAG ---
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}
const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** Contraste du texte blanc (#fff, couleur des initiales) sur une couleur. */
const whiteContrast = (rgb: [number, number, number]) => 1.05 / (luminance(rgb) + 0.05);
const stops = (gradient: string) =>
  [...gradient.matchAll(/hsl\((\d+) (\d+)% (\d+)%\)/g)].map((m) => hslToRgb(+m[1], +m[2], +m[3]));

describe('profile-format (adverse)', () => {
  describe('initials', () => {
    it.each([
      [null, '?'],
      [undefined, '?'],
      ['', '?'],
      ['    ', '?'],
      ['\t\n', '?'],
      ['alice', 'AL'],
      ['A', 'A'],
      ['  ada    lovelace  ', 'AL'],
      ['Jean Paul Sartre', 'JS'],
      ['élodie ëmile', 'ÉË'],
      ['محمد علي', 'مع'],
      ['שרה כהן', 'שכ'],
      ['李雷', '李雷'],
    ])('initials(%j) = %j', (name, expected) => {
      expect(initials(name as string | null | undefined)).toBe(expected);
    });

    it('surrogates : un emoji (2 unités de code) n’est pas coupé en deux', () => {
      const r = initials('😀 Zoé');
      expect(r).toBe('😀Z');
      expect(wellFormed(r)).toBe(true);
      expect(wellFormed(initials("𝒜lice"))).toBe(true);
    });

    it('nom très long : au plus 2 caractères', () => {
      expect(initials('x'.repeat(10_000))).toBe('XX');
      expect(initials(Array.from({ length: 500 }, (_, i) => `mot${i}`).join(' '))).toBe('MM');
    });

    it('non-régression : un nom saisi en NFD (« e + accent combinant ») donne une seule initiale au lieu de « ÉR »', () => {
      expect(initials('éric').normalize('NFC')).toBe('ÉR');
    });

    it('non-régression : un emoji ZWJ seul (famille) produit une initiale terminée par un ZWJ orphelin', () => {
      expect(initials('👨‍👩‍👧').endsWith('‍')).toBe(false);
    });

    it('non-régression : la ponctuation isolée devient une initiale (« Alice (DJ) » → « A( », « « Alice » » → « «» »)', () => {
      expect(initials('Alice (DJ)')).toMatch(/^\p{L}+$/u);
    });

    it('non-régression : « ß » passe en « SS » : 3 lettres au lieu de 2 au plus', () => {
      expect(graphemes(initials('ßx'))).toBeLessThanOrEqual(2);
    });
  });

  describe('avatarGradient', () => {
    it('déterministe, deux teintes distinctes, chaîne vide acceptée', () => {
      expect(avatarGradient('u1')).toBe(avatarGradient('u1'));
      expect(avatarGradient('u1')).not.toBe(avatarGradient('u2'));
      expect(avatarGradient('')).toMatch(/^linear-gradient\(135deg, hsl\(\d+ 65% 34%\) 0%, hsl\(\d+ 70% 24%\) 100%\)$/);
      for (let i = 0; i < 200; i++) {
        const [h1, h2] = [...avatarGradient(`id-${i}`).matchAll(/hsl\((\d+)/g)].map((m) => +m[1]);
        expect(h1).toBeGreaterThanOrEqual(0);
        expect(h1).toBeLessThan(360);
        expect(h2).toBeLessThan(360);
        expect(h1).not.toBe(h2);
      }
    });

    it('hashString : non signé 32 bits, stable', () => {
      expect(hashString('')).toBe(0x811c9dc5);
      expect(hashString('😀')).toBe(hashString('😀'));
      expect(hashString('a'.repeat(1e5))).toBeGreaterThanOrEqual(0);
    });

    it('non-régression : texte blanc (initiales) < 3:1 sur la teinte claire du dégradé pour les teintes jaunes/vertes', () => {
      let worst = Infinity;
      for (let i = 0; i < 500; i++) {
        for (const c of stops(avatarGradient(`user-${i}`))) worst = Math.min(worst, whiteContrast(c));
      }
      // WCAG 1.4.3 : 3:1 minimum pour un grand texte (48 px gras).
      expect(worst).toBeGreaterThanOrEqual(3);
    });
  });

  describe('dates', () => {
    it('createdAt absent / invalide → « — » et ancienneté vide', () => {
      for (const v of [null, undefined, '', 'pas une date', '2026-13-45', 'NaN']) {
        expect(formatMemberSince(v as string)).toBe('—');
        expect(formatSeniority(v as string)).toBe('');
      }
    });

    it('date future → « depuis aujourd’hui » (jamais de nombre négatif)', () => {
      const now = new Date('2026-12-02T12:00:00');
      expect(formatSeniority('2030-01-01T00:00:00', now)).toBe("depuis aujourd'hui");
      expect(formatSeniority('2026-12-03T00:00:00', now)).not.toMatch(/-/);
    });

    it('pluriels et bascules jour → mois → an', () => {
      const now = new Date('2026-12-02T12:00:00');
      expect(formatSeniority('2026-12-02T08:00:00', now)).toBe("depuis aujourd'hui");
      expect(formatSeniority('2026-12-01T11:00:00', now)).toBe('depuis 1 jour');
      expect(formatSeniority('2026-11-30T11:00:00', now)).toBe('depuis 2 jours');
      expect(formatSeniority('2026-11-01T13:00:00', now)).toBe('depuis 30 jours');
      expect(formatSeniority('2026-11-01T11:00:00', now)).toBe('depuis 1 mois');
      expect(formatSeniority('2025-12-03T12:00:00', now)).toBe('depuis 11 mois');
      expect(formatSeniority('2025-12-02T12:00:00', now)).toBe('depuis 1 an');
      expect(formatSeniority('2024-12-02T12:00:00', now)).toBe('depuis 2 ans');
      expect(formatSeniority('2014-06-01T12:00:00', now)).toBe('depuis 12 ans');
    });

    it('fin de mois (31 → février) et années bissextiles : jamais « 0 mois »', () => {
      expect(formatSeniority('2026-01-31T12:00:00', new Date('2026-03-03T12:00:00'))).toBe('depuis 1 mois');
      expect(formatSeniority('2024-02-29T12:00:00', new Date('2025-02-28T12:00:00'))).toBe('depuis 11 mois');
      expect(formatSeniority('2024-02-29T12:00:00', new Date('2025-03-01T12:00:00'))).toBe('depuis 1 an');
    });

    it('format français en milieu de journée (indépendant du fuseau)', () => {
      expect(formatMemberSince('2026-03-12T12:00:00.000Z')).toBe('12 mars 2026');
    });

    it('non-régression : le premier du mois s’écrit « 1 mars » au lieu de « 1er mars » (usage typographique français)', () => {
      expect(formatMemberSince('2026-03-01T12:00:00.000Z')).toBe('1er mars 2026');
    });
  });

  describe('checkName', () => {
    it('espaces seulement, rognage, inchangé', () => {
      expect(checkName('      ', 'Alice')).toEqual({ ok: false, error: expect.stringMatching(/au moins 2/) });
      expect(checkName('  Bob  ', 'Alice')).toEqual({ ok: true, value: 'Bob' });
      expect(checkName('  Alice ', 'Alice')).toEqual({ ok: false, error: null });
      expect(checkName('Alice', '  Alice  ')).toEqual({ ok: false, error: null });
      // Nom courant vide (profil corrompu) : une saisie vide ne doit pas être « inchangée » silencieusement… elle l'est.
      expect(checkName('', '')).toEqual({ ok: false, error: null });
    });

    it('50 vs 51 caractères (ASCII)', () => {
      expect(checkName('a'.repeat(NAME_MAX), 'x')).toEqual({ ok: true, value: 'a'.repeat(50) });
      expect(checkName('a'.repeat(NAME_MAX + 1), 'x').ok).toBe(false);
      expect(checkName('a', 'x').ok).toBe(false);
      expect(checkName('ab', 'x').ok).toBe(true);
    });

    it('comptage en unités de code UTF-16 (constaté) : 25 emoji passent, 26 emoji (26 graphèmes) sont refusés', () => {
      expect(checkName('😀'.repeat(25), 'x').ok).toBe(true);
      expect(checkName('😀'.repeat(26), 'x').ok).toBe(false);
      // Un seul emoji (1 graphème) atteint le minimum de 2 « caractères ».
      expect(checkName('😀', 'x').ok).toBe(true);
    });
  });

  describe('formatBytes', () => {
    it('bornes et valeurs invalides', () => {
      expect(formatBytes(0)).toBe('0 o');
      expect(formatBytes(1023)).toBe('1 023 o');
      expect(formatBytes(1024)).toBe('1 Ko');
      expect(formatBytes(1536 * 1024)).toBe('1,5 Mo');
      expect(formatBytes(-1)).toBe('—');
      expect(formatBytes(NaN)).toBe('—');
      expect(formatBytes(Infinity)).toBe('—');
      expect(formatBytes(1024 ** 6)).toMatch(/ To$/);
    });
  });

  describe('exportFileName', () => {
    const now = new Date(2026, 11, 2, 23, 59);
    it('caractères interdits /\\:*?"<>| et contrôle assainis', () => {
      const f = exportFileName('a/b\\c:d*e?f"g<h>i|j\u0000k', now);
      expect(f).toBe('sillon-a-b-c-d-e-f-g-h-i-j-k-2026-12-02.json');
      expect(f).not.toMatch(/[/\\:*?"<>|\u0000-\u001f]/);
    });
    it('nom vide / non latin / uniquement ponctuation → « profil »', () => {
      for (const n of ['', '   ', '李雷', '😀😀', '../..', 'محمد']) {
        expect(exportFileName(n, now)).toBe('sillon-profil-2026-12-02.json');
      }
    });
    it('accents retirés, pas de traversée de chemin, longueur raisonnable', () => {
      expect(exportFileName('Élodie Müller', now)).toBe('sillon-elodie-muller-2026-12-02.json');
      expect(exportFileName('../../etc/passwd', now)).toBe('sillon-etc-passwd-2026-12-02.json');
      expect(exportFileName('a'.repeat(60), now).length).toBeLessThan(100);
    });
    it('date locale (pas UTC) : 2 décembre 23 h 59 reste le 2', () => {
      expect(exportFileName('x', now)).toMatch(/-2026-12-02\.json$/);
    });
  });

  describe('buildExport', () => {
    it('ne copie jamais de jeton/mot de passe même si le profil contient des champs inattendus', () => {
      const profile = {
        id: 'u1',
        name: 'A',
        email: 'a@x.fr',
        createdAt: '2026-01-01',
        token: 'jeton-secret',
        password: 'motdepasse',
        passwordHash: '$2b$hash',
      } as unknown as Parameters<typeof buildExport>[0]['profile'];
      const doc = buildExport({ profile, playlists: [], presets: [], history: [], preferences: {}, now: new Date(0) });
      const json = JSON.stringify(doc);
      expect(json).not.toMatch(/jeton-secret|motdepasse|\$2b\$|token|password/i);
      expect(JSON.parse(json)).toEqual({
        format: 'sillon-export',
        version: 1,
        exportedAt: '1970-01-01T00:00:00.000Z',
        profile: { id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '2026-01-01' },
        playlists: [],
        presets: [],
        history: [],
        preferences: {},
      });
    });

    it('copie défensive : modifier l’export ne modifie pas les sources', () => {
      const playlists = [{ id: 'p' }];
      const prefs = { a: 1 };
      const doc = buildExport({ profile: { id: 'u', name: 'n', email: 'e', createdAt: 'c' }, playlists, presets: [], history: [], preferences: prefs });
      (doc['playlists'] as unknown[]).push(1);
      (doc['preferences'] as Record<string, unknown>)['a'] = 2;
      expect(playlists.length).toBe(1);
      expect(prefs.a).toBe(1);
    });
  });
});
