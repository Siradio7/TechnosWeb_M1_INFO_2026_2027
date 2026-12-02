import { describe, it, expect } from 'vitest';
import { repeatLabel } from './repeat-label';

describe('repeatLabel (UX2)', () => {
  it('off → « Répétition : désactivée »', () => {
    expect(repeatLabel('off')).toBe('Répétition : désactivée');
  });
  it('all → « Répétition : toute la file »', () => {
    expect(repeatLabel('all')).toBe('Répétition : toute la file');
  });
  it('one → « Répétition : ce morceau »', () => {
    expect(repeatLabel('one')).toBe('Répétition : ce morceau');
  });
});
