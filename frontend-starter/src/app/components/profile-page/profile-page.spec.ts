import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { ProfilePageComponent } from './profile-page';
import { AuthService } from '../../shared/services/auth.service';
import { SessionService } from '../../shared/services/session.service';
import { User } from '../../shared/models/user.model';

describe('ProfilePageComponent (UX2 : Se déconnecter)', () => {
  let fixture: ComponentFixture<ProfilePageComponent>;
  let el: HTMLElement;
  let session: { logout: ReturnType<typeof vi.fn> };
  const user: User = { id: 'u1', name: 'Alice', email: 'a@x.fr', createdAt: '2026-01-01T00:00:00.000Z' };

  const logoutBtn = () =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === 'Se déconnecter') as HTMLButtonElement | undefined;

  const setup = async (current: User | null) => {
    session = { logout: vi.fn() };
    TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [
        { provide: AuthService, useValue: { currentUser: signal(current), profile: vi.fn(() => of(user)), update: vi.fn(() => of(user)) } },
        { provide: SessionService, useValue: session },
      ],
    });
    fixture = TestBed.createComponent(ProfilePageComponent);
    el = fixture.nativeElement;
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(() => {
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('bouton « Se déconnecter » (type button, hors du formulaire)', async () => {
    await setup(user);
    const b = logoutBtn();
    expect(b).toBeDefined();
    expect(b!.getAttribute('type')).toBe('button');
    expect(b!.closest('form')).toBeNull();
  });

  it('clic → SessionService.logout() une fois', async () => {
    await setup(user);
    logoutBtn()!.click();
    expect(session.logout).toHaveBeenCalledTimes(1);
  });

  it('présent même si le profil n’est pas encore chargé', async () => {
    await setup(null);
    expect(logoutBtn()).toBeDefined();
  });

  it('le formulaire n’est pas soumis par le bouton de déconnexion', async () => {
    await setup(user);
    const auth = TestBed.inject(AuthService) as unknown as { update: ReturnType<typeof vi.fn> };
    logoutBtn()!.click();
    expect(auth.update).not.toHaveBeenCalled();
  });
});
