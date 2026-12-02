import { ProfilePreferencesService } from '../../shared/profile/profile-preferences.service';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { PlayerService } from '../../shared/services/player.service';
import { IconComponent } from '../../shared/components/icon/icon';
import { AudioBands, computeBands, smoothBands } from '../../shared/audio/milkdrop/audio-features';
import { BeatDetector } from '../../shared/audio/milkdrop/beat-detector';
import { MilkdropPreset, clampPreset, lerpPreset } from '../../shared/audio/milkdrop/milkdrop-preset';
import { MILKDROP_PRESETS } from '../../shared/audio/milkdrop/presets';
import { MilkdropRenderer } from '../../shared/audio/milkdrop/milkdrop-renderer';

/** Intervalle du changement automatique de preset. */
const AUTO_CYCLE_MS = 20_000;
/** Durée minimale avant un changement sur battement fort. */
const BEAT_SWITCH_MIN_MS = 15_000;
/** Durée de la transition entre presets. */
const TRANSITION_MS = 2_000;
/** Période réfractaire du détecteur (≥ 333 ms → ≤ 3 flashs/s, WCAG 2.3.1). */
const BEAT_REFRACTORY_MS = 350;
/** Constante de décroissance du flash. */
const PULSE_DECAY_MS = 120;
/** Durée d'affichage du nom du preset. */
const TOAST_MS = 2_500;
/** Ratio de pixels maximal. */
const MAX_DPR = 1.5;
const ZERO: AudioBands = { bass: 0, mid: 0, treb: 0 };

/** Visualiseur psychédélique (rétroaction WebGL2) au rythme de la musique. */
@Component({
  selector: 'app-milkdrop',
  imports: [IconComponent],
  templateUrl: './milkdrop.html',
  styleUrl: './milkdrop.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MilkdropComponent implements AfterViewInit {
  private readonly engine = inject(AudioEngineService);
  private readonly player = inject(PlayerService);
  private readonly destroyRef = inject(DestroyRef);

  /** Hauteur CSS en pixels. */
  readonly height = input(320);

  private readonly containerRef = viewChild.required<ElementRef<HTMLElement>>('container');
  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  readonly presets = MILKDROP_PRESETS;
  /** Index du preset cible. */
  readonly presetIndex = signal(0);
  /** Changement automatique activé. */
  readonly autoCycle = signal(true);
  /** WebGL2 disponible. */
  readonly supported = signal(true);
  /** Mouvement réduit demandé par l'utilisateur. */
  readonly reducedMotion = signal(false);
  private readonly prefs = inject(ProfilePreferencesService);
  /** Plein écran actif. */
  readonly isFullscreen = signal(false);
  /** Nom affiché brièvement lors d'un changement. */
  readonly toast = signal<string | null>(null);
  readonly fullscreenAvailable =
    typeof document !== 'undefined' &&
    typeof document.exitFullscreen === 'function' &&
    typeof HTMLElement !== 'undefined' &&
    typeof HTMLElement.prototype.requestFullscreen === 'function' &&
    document.fullscreenEnabled !== false;

  readonly currentLabel = computed(() => this.presets[this.presetIndex()]?.label ?? '');
  readonly canvasLabel = computed(
    () => `Visualisation psychédélique au rythme de la musique — preset ${this.currentLabel()}`,
  );

  private renderer: MilkdropRenderer | null = null;
  private rafId: number | null = null;
  private freqData = new Uint8Array(0);
  private timeData = new Uint8Array(0);
  private bands: AudioBands = ZERO;
  private readonly beat = new BeatDetector(1.35, BEAT_REFRACTORY_MS);
  private beatPulse = 0;
  private lastFrame = 0;
  private startTime = 0;
  private lastSwitch = 0;
  /** Instant de la mise en pause : le temps passé en pause ne compte pas pour le changement automatique. */
  private pausedAt = 0;
  private fromPreset: MilkdropPreset = MILKDROP_PRESETS[0];
  private transitionStart = Number.NEGATIVE_INFINITY;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private readonly mql =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  private readonly onMotionChange = (): void => this.reducedMotion.set(this.mql?.matches === true);
  private readonly onFullscreenChange = (): void =>
    this.isFullscreen.set(document.fullscreenElement === this.containerRef().nativeElement);

  constructor() {
    this.onMotionChange();
    this.mql?.addEventListener?.('change', this.onMotionChange);
    if (typeof document !== 'undefined') document.addEventListener('fullscreenchange', this.onFullscreenChange);

    effect(() => {
      const playing = this.player.isPlaying();
      this.engine.state();
      this.engine.generation();
      if (playing && this.engine.analyser && this.renderer) this.start();
      else this.stopLoop();
    });

    this.destroyRef.onDestroy(() => {
      this.stopLoop();
      this.resizeObserver?.disconnect();
      this.mql?.removeEventListener?.('change', this.onMotionChange);
      if (typeof document !== 'undefined') document.removeEventListener('fullscreenchange', this.onFullscreenChange);
      if (this.toastTimer !== null) clearTimeout(this.toastTimer);
      const canvas = this.canvasRef()?.nativeElement;
      canvas?.removeEventListener('webglcontextlost', this.onContextLost);
      canvas?.removeEventListener('webglcontextrestored', this.onContextRestored);
      this.renderer?.dispose();
      this.renderer = null;
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas || !MilkdropRenderer.isSupported(canvas)) {
      this.supported.set(false);
      return;
    }
    try {
      this.renderer = new MilkdropRenderer(canvas);
    } catch (err) {
      console.warn('[milkdrop] WebGL2 indisponible', err);
      this.supported.set(false);
      return;
    }
    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
    if (this.player.isPlaying() && this.engine.analyser) this.start();
  }

  /**
   * Perte du contexte WebGL (GPU réinitialisé, onglet en arrière-plan…) : on empêche le comportement
   * par défaut pour que le navigateur puisse le restaurer, et on arrête la boucle.
   */
  private readonly onContextLost = (event: Event): void => {
    event.preventDefault();
    this.stopLoop();
    this.renderer = null;
  };

  /** Contexte restauré : toutes les ressources GPU sont perdues, on recrée un renderer. */
  private readonly onContextRestored = (): void => {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    try {
      this.renderer = new MilkdropRenderer(canvas);
    } catch (err) {
      console.warn('[milkdrop] restauration WebGL impossible', err);
      this.supported.set(false);
      return;
    }
    this.resize();
    if (this.player.isPlaying() && this.engine.analyser) this.start();
  };

  /** Preset précédent. */
  previous(): void {
    this.selectPreset(this.presetIndex() - 1);
  }

  /** Preset suivant. */
  next(): void {
    this.selectPreset(this.presetIndex() + 1);
  }

  /** Sélection depuis la liste déroulante. */
  onSelect(event: Event): void {
    const value = Number((event.target as HTMLSelectElement).value);
    if (Number.isInteger(value)) this.selectPreset(value);
  }

  /** Active/désactive le changement automatique. */
  onAutoCycle(event: Event): void {
    this.autoCycle.set((event.target as HTMLInputElement).checked);
  }

  /** Bascule le plein écran du conteneur. */
  toggleFullscreen(): void {
    if (!this.fullscreenAvailable) return;
    const el = this.containerRef().nativeElement;
    const p = document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen();
    p.catch((err: unknown) => console.warn('[milkdrop] plein écran refusé', err));
  }

  /** Change de preset avec transition fluide. */
  selectPreset(index: number): void {
    const n = this.presets.length;
    const target = ((index % n) + n) % n;
    const now = this.now();
    this.fromPreset = this.currentPreset(now);
    this.transitionStart = now;
    this.lastSwitch = now;
    this.presetIndex.set(target);
    this.showToast(this.presets[target].label);
  }

  private now(): number {
    return typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  /** Preset effectif (interpolé pendant une transition, vitesses réduites si demandé). */
  private currentPreset(now: number): MilkdropPreset {
    const target = this.presets[this.presetIndex()];
    const t = (now - this.transitionStart) / TRANSITION_MS;
    return t >= 1 ? target : lerpPreset(this.fromPreset, target, t);
  }

  private showToast(label: string): void {
    this.toast.set(label);
    if (this.toastTimer !== null) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toast.set(null);
      this.toastTimer = null;
    }, TOAST_MS);
  }

  private resize(): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas || !this.renderer) return;
    const dpr = Math.min(MAX_DPR, typeof devicePixelRatio === 'number' ? devicePixelRatio : 1);
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) this.renderer.resize(w, h);
  }

  private start(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    const now = this.now();
    this.lastFrame = now;
    if (this.startTime === 0) this.startTime = now;
    if (this.lastSwitch === 0) this.lastSwitch = now;
    if (this.pausedAt > 0) {
      const paused = Math.max(0, now - this.pausedAt);
      this.lastSwitch += paused;
      this.startTime += paused;
      this.pausedAt = 0;
    }
    this.beat.reset();
    this.rafId = requestAnimationFrame(this.frame);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
      this.pausedAt = this.now();
    }
    this.beatPulse = 0;
    this.bands = ZERO;
  }

  private readonly frame = (now: number): void => {
    this.rafId = null;
    const analyser = this.engine.analyser;
    const renderer = this.renderer;
    if (!analyser || !renderer) return;
    if (this.freqData.length !== analyser.frequencyBinCount) this.freqData = new Uint8Array(analyser.frequencyBinCount);
    if (this.timeData.length !== analyser.fftSize) this.timeData = new Uint8Array(analyser.fftSize);
    analyser.getByteFrequencyData(this.freqData);
    analyser.getByteTimeDomainData(this.timeData);

    const dt = Math.max(0, now - this.lastFrame);
    this.lastFrame = now;
    this.bands = smoothBands(this.bands, computeBands(this.freqData, analyser.context.sampleRate));
    const reduced = this.reducedMotion() || this.prefs.reduceMotion();
    const isBeat = this.beat.update(this.bands.bass, now);
    this.beatPulse *= Math.exp(-dt / PULSE_DECAY_MS);
    if (isBeat) this.beatPulse = 1;

    if (this.autoCycle()) {
      const elapsed = now - this.lastSwitch;
      const strongBeat = isBeat && this.bands.bass > 0.6 && !reduced;
      if (elapsed >= AUTO_CYCLE_MS || (strongBeat && elapsed >= BEAT_SWITCH_MIN_MS)) {
        this.selectPreset(this.presetIndex() + 1);
      }
    }

    let preset = this.currentPreset(now);
    if (reduced) {
      preset = { ...preset, rotation: preset.rotation / 4, warpSpeed: preset.warpSpeed / 4, hueSpeed: preset.hueSpeed / 4, beatFlash: 0 };
    }
    renderer.render({
      preset: clampPreset(preset),
      bands: this.bands,
      beatPulse: reduced ? 0 : Math.min(1, this.beatPulse),
      wave: this.timeData,
      timeSec: (now - this.startTime) / 1000,
    });
    this.rafId = requestAnimationFrame(this.frame);
  };
}
