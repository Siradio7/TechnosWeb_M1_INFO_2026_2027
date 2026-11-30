import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { AuthService } from './auth.service';
import { AuthResponse } from '../models/auth-response.model';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });

    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('login() transmet une requête POST à /api/auth/login avec email et password et met à jour le token et le signal réactif', () => {
    const mockResponse: AuthResponse = {
      token: 'jwt-test-token-123',
      user: {
        id: 'user-id-456',
        name: 'Demo User',
        email: 'demo@example.com',
        createdAt: '2026-10-01T10:00:00.000Z',
      },
    };

    service.login('demo@example.com', 'Demo1234!').subscribe((res) => {
      expect(res).toEqual(mockResponse);
    });

    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      email: 'demo@example.com',
      password: 'Demo1234!',
    });

    req.flush(mockResponse);

    // Vérification de la mise à jour réactive des signals
    expect(service.token()).toBe('jwt-test-token-123');
    expect(service.currentUser()?.name).toBe('Demo User');
    expect(service.isLoggedIn()).toBe(true);

    // Vérification de la persistance dans localStorage
    expect(localStorage.getItem('gpc_token')).toBe('jwt-test-token-123');
  });

  it('logout() supprime les données de localStorage et réinitialise les Signals', () => {
    localStorage.setItem('gpc_token', 'token-temporaire');
    localStorage.setItem('gpc_user', JSON.stringify({ id: '1', name: 'A', email: 'a@a.com', createdAt: '' }));
    service.token.set('token-temporaire');

    service.logout();

    expect(service.token()).toBeNull();
    expect(service.currentUser()).toBeNull();
    expect(service.isLoggedIn()).toBe(false);
    expect(localStorage.getItem('gpc_token')).toBeNull();
    expect(localStorage.getItem('gpc_user')).toBeNull();
  });
});
