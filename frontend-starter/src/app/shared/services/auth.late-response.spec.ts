import { describe, it, expect, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';
import { User } from '../models/user.model';

/* Profil : une réponse arrivée après une déconnexion ne doit pas ressusciter l'utilisateur. */
describe('AuthService : réponses tardives', () => {
  const alice = { id: 'u1', name: 'Alice', email: 'a@x.fr', createdAt: '2026-01-01T00:00:00.000Z' } as User;

  afterEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  const setup = () => {
    localStorage.setItem('gpc_token', 'jeton');
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    return { auth: TestBed.inject(AuthService), http: TestBed.inject(HttpTestingController) };
  };

  it('PUT /api/users/me résolu après logout : ignoré (currentUser et gpc_user restent vides)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { auth, http } = setup();
    auth.update('Alicia').subscribe();
    auth.logout();
    http.expectOne('/api/users/me').flush({ ...alice, name: 'Alicia' });
    expect(auth.currentUser()).toBeNull();
    expect(localStorage.getItem('gpc_user')).toBeNull();
  });

  it('GET /api/users/me résolu pendant la même session : enregistré', () => {
    const { auth, http } = setup();
    auth.profile().subscribe();
    http.expectOne('/api/users/me').flush(alice);
    expect(auth.currentUser()?.name).toBe('Alice');
  });
});
