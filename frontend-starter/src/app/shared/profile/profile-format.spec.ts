import { describe, it, expect } from 'vitest';
import { avatarGradient, buildExport, checkName, exportFileName, formatBytes, formatMemberSince, formatSeniority, initials } from './profile-format';

describe('profile-format', () => {
  it('initiales', () => {
    expect(initials('Ada Lovelace')).toBe('AL');
    expect(initials('  jean  pierre  martin ')).toBe('JM');
    expect(initials('alice')).toBe('AL');
    expect(initials('é')).toBe('É');
    expect(initials('')).toBe('?');
    expect(initials(null)).toBe('?');
  });

  it('dégradé déterministe dérivé de l’id', () => {
    expect(avatarGradient('u1')).toBe(avatarGradient('u1'));
    expect(avatarGradient('u1')).not.toBe(avatarGradient('u2'));
    expect(avatarGradient('u1')).toMatch(/^linear-gradient\(135deg, hsl\(\d+ /);
  });

  it('« Membre depuis » en français', () => {
    expect(formatMemberSince('2026-03-12T10:00:00.000Z')).toBe('12 mars 2026');
    expect(formatMemberSince('pas une date')).toBe('—');
  });

  it('ancienneté', () => {
    const now = new Date(2026, 11, 2, 12);
    expect(formatSeniority(new Date(2026, 11, 2, 8).toISOString(), now)).toBe("depuis aujourd'hui");
    expect(formatSeniority(new Date(2026, 11, 1).toISOString(), now)).toBe('depuis 1 jour');
    expect(formatSeniority(new Date(2026, 10, 20).toISOString(), now)).toBe('depuis 12 jours');
    expect(formatSeniority(new Date(2026, 2, 12).toISOString(), now)).toBe('depuis 8 mois');
    expect(formatSeniority(new Date(2025, 11, 1).toISOString(), now)).toBe('depuis 1 an');
    expect(formatSeniority(new Date(2023, 0, 1).toISOString(), now)).toBe('depuis 3 ans');
    expect(formatSeniority('x', now)).toBe('');
  });

  it('validation du nom', () => {
    expect(checkName('  Bob  ', 'Alice')).toEqual({ ok: true, value: 'Bob' });
    expect(checkName(' Alice ', 'Alice')).toEqual({ ok: false, error: null });
    expect(checkName(' B ', 'Alice')).toEqual({ ok: false, error: expect.stringContaining('au moins 2') });
    expect(checkName('x'.repeat(51), 'Alice')).toEqual({ ok: false, error: expect.stringContaining('50') });
    expect(checkName('x'.repeat(50), 'Alice').ok).toBe(true);
  });

  it('tailles et nom de fichier', () => {
    expect(formatBytes(0)).toBe('0 o');
    expect(formatBytes(1536 * 1024)).toBe('1,5 Mo');
    expect(exportFileName('Élodie Durand', new Date(2026, 2, 5))).toBe('sillon-elodie-durand-2026-03-05.json');
    expect(exportFileName('***', new Date(2026, 2, 5))).toBe('sillon-profil-2026-03-05.json');
  });

  it('export : seules les clés publiques du profil, sans jeton', () => {
    const profile = { id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '2026-01-01', token: 'secret' } as never;
    const out = buildExport({ profile, playlists: [], presets: [], history: [], preferences: { reduceMotion: true } });
    expect(out['profile']).toEqual({ id: 'u1', name: 'A', email: 'a@x.fr', createdAt: '2026-01-01' });
    expect(JSON.stringify(out)).not.toContain('secret');
  });
});
