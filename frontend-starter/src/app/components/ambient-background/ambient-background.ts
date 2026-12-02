import { ProfilePreferencesService } from '../../shared/profile/profile-preferences.service';
import { Component, DestroyRef, ElementRef, effect, inject, signal } from '@angular/core';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { AudioBands, computeBands, smoothBands } from '../../shared/audio/milkdrop/audio-features';

/** Intervalle minimal entre deux mises à jour (~30 images/s). */
const FRAME_INTERVAL_MS = 1000 / 30;

/**
 * Fond ambiant de la coque : deux halos flous qui dérivent lentement (CSS),
 * légèrement agrandis/éclairés par les graves et médiums pendant la lecture.
 * Décoratif (aria-hidden) ; statique sous prefers-reduced-motion.
 */
@Component({
  selector: 'app-ambient-background',
  template: `<div class="halo halo-a"></div><div class="halo halo-b"></div>`,
  styleUrl: './ambient-background.css',
  host: { 'aria-hidden': 'true' },
})
export class AmbientBackgroundComponent {
  private readonly player = inject(PlayerService);
  private readonly engine = inject(AudioEngineService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  private rafId: number | null = null;
  private lastFrame = 0;
  private bands: AudioBands = { bass: 0, mid: 0, treb: 0 };
  private buffer: Uint8Array<ArrayBuffer> | null = null;
  private readonly prefs = inject(ProfilePreferencesService);
  private readonly motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private readonly reducedMotion = signal(this.motionQuery?.matches ?? false);

  constructor() {
    const onMotion = (e: MediaQueryListEvent) => this.reducedMotion.set(e.matches);
    this.motionQuery?.addEventListener?.('change', onMotion);
    effect(() => {
      const playing = this.player.isPlaying();
      // Le contexte audio (et donc l'analyser) peut apparaître après le début de la lecture.
      this.engine.state();
      this.engine.generation();
      const hasAnalyser = !!this.engine.analyser;
      if (playing && hasAnalyser && !this.reducedMotion() && !this.prefs.reduceMotion() && typeof requestAnimationFrame === 'function') {
        this.start();
      } else {
        this.stop();
      }
    });
    inject(DestroyRef).onDestroy(() => {
      this.stop();
      this.motionQuery?.removeEventListener?.('change', onMotion);
    });
  }

  /** Démarre la boucle (jamais deux boucles simultanées). */
  private start(): void {
    if (this.rafId !== null) return;
    this.lastFrame = 0;
    this.rafId = requestAnimationFrame(this.tick);
  }

  /** Arrête la boucle et remet les halos au repos. */
  private stop(): void {
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.bands = { bass: 0, mid: 0, treb: 0 };
    this.host.style.setProperty('--ambient-bass', '0');
    this.host.style.setProperty('--ambient-mid', '0');
  }

  private readonly tick = (now: number): void => {
    this.rafId = requestAnimationFrame(this.tick);
    if (now - this.lastFrame < FRAME_INTERVAL_MS) return;
    this.lastFrame = now;
    const analyser = this.engine.analyser;
    if (!analyser) return;
    if (!this.buffer || this.buffer.length !== analyser.frequencyBinCount) {
      this.buffer = new Uint8Array(analyser.frequencyBinCount);
    }
    analyser.getByteFrequencyData(this.buffer);
    this.bands = smoothBands(this.bands, computeBands(this.buffer, analyser.context.sampleRate));
    this.host.style.setProperty('--ambient-bass', this.bands.bass.toFixed(3));
    this.host.style.setProperty('--ambient-mid', this.bands.mid.toFixed(3));
  };
}
