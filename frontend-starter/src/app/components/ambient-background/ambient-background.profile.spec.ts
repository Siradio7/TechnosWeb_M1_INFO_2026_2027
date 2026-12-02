import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { AmbientBackgroundComponent } from './ambient-background';
import { PlayerService } from '../../shared/services/player.service';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { ProfilePreferencesService, REDUCE_MOTION_CLASS, REDUCE_MOTION_KEY } from '../../shared/profile/profile-preferences.service';

/** La préférence « Réduire les animations » du profil doit aussi figer le fond ambiant animé en JS. */
describe('AmbientBackgroundComponent × préférence « Réduire les animations »', () => {
  let raf: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    raf = vi.fn(() => 1);
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    // Système : aucune préférence de réduction.
    vi.stubGlobal('matchMedia', vi.fn((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {} })));
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.unstubAllGlobals();
    localStorage.removeItem(REDUCE_MOTION_KEY);
    document.documentElement.classList.remove(REDUCE_MOTION_CLASS);
  });

  it('non-régression : préférence activée (système non) → la boucle rAF du fond ambiant démarre quand même pendant la lecture', () => {
    TestBed.configureTestingModule({
      providers: [
        { provide: PlayerService, useValue: { isPlaying: signal(true) } },
        {
          provide: AudioEngineService,
          useValue: {
            analyser: { frequencyBinCount: 8, context: { sampleRate: 48000 }, getByteFrequencyData: () => undefined },
            state: () => 'running',
            generation: () => 1,
          },
        },
      ],
    });
    TestBed.inject(ProfilePreferencesService).setReduceMotion(true);
    const fixture = TestBed.createComponent(AmbientBackgroundComponent);
    fixture.detectChanges();
    const tick = (fixture.componentInstance as unknown as { tick: FrameRequestCallback }).tick;
    expect(raf.mock.calls.filter((c) => c[0] === tick).length).toBe(0);
  });
});
