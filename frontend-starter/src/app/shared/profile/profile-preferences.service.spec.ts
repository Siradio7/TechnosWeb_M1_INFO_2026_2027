import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { ProfilePreferencesService, REDUCE_MOTION_KEY } from './profile-preferences.service';

describe('ProfilePreferencesService', () => {
  beforeEach(() => {
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove('reduce-motion');
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove('reduce-motion');
  });

  it('désactivé par défaut', () => {
    const s = TestBed.inject(ProfilePreferencesService);
    expect(s.reduceMotion()).toBe(false);
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(false);
  });

  it('active la classe sur <html> et persiste', () => {
    const s = TestBed.inject(ProfilePreferencesService);
    s.setReduceMotion(true);
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(true);
    expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBe('true');
    expect(s.prefersReducedMotion()).toBe(true);
    s.setReduceMotion(false);
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(false);
    expect(localStorage.getItem(REDUCE_MOTION_KEY)).toBeNull();
  });

  it('appliquée dès le démarrage si stockée', () => {
    localStorage.setItem(REDUCE_MOTION_KEY, 'true');
    TestBed.inject(ProfilePreferencesService);
    expect(document.documentElement.classList.contains('reduce-motion')).toBe(true);
  });
});
