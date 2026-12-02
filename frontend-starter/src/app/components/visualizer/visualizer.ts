import { ProfilePreferencesService } from '../../shared/profile/profile-preferences.service';
import {
  AfterViewInit,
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
import {
  VisualizerMode,
  computeBars,
  computeRms,
  dbToMeter,
  rmsToDb,
} from '../../shared/audio/visualizer-math';
import { drawIdle, drawOscilloscope, drawSpectrum } from '../../shared/audio/visualizer-renderer';

/** Nombre de barres du spectre. */
const BAR_COUNT = 48;
/** Intervalle minimal entre deux dessins si mouvement réduit (~4 i/s). */
const REDUCED_MOTION_INTERVAL_MS = 250;
/** Le vu-mètre (signal Angular) est rafraîchi à ~10 Hz : inutile de relancer la détection de changements à chaque image. */
const METER_INTERVAL_MS = 100;

/** Visualiseur audio (spectre / oscilloscope) avec vu-mètre. */
@Component({
  selector: 'app-visualizer',
  templateUrl: './visualizer.html',
  styleUrl: './visualizer.css',
})
export class VisualizerComponent implements AfterViewInit {
  private readonly engine = inject(AudioEngineService);
  private readonly player = inject(PlayerService);
  private readonly destroyRef = inject(DestroyRef);

  /** Hauteur CSS du canevas en pixels (160 par défaut). */
  readonly height = input(160);

  private readonly canvasRef = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  /** Mode d'affichage courant. */
  readonly mode = signal<VisualizerMode>('spectrum');
  /** Niveau courant en dB (−60 = silence). */
  readonly db = signal(-60);
  /** Valeur du vu-mètre dans [0, 1]. */
  readonly meter = computed(() => dbToMeter(this.db()));
  /** Texte du niveau. */
  readonly dbLabel = computed(() => {
    const db = this.db();
    return db <= -60 ? '−∞ dB' : `${Math.round(db).toString().replace('-', '−')} dB`;
  });
  /** Libellé accessible du canevas. */
  readonly canvasLabel = computed(() =>
    this.mode() === 'spectrum'
      ? 'Visualisation du spectre de fréquences'
      : "Visualisation de la forme d'onde (oscilloscope)",
  );

  private ctx: CanvasRenderingContext2D | null = null;
  private rafId: number | null = null;
  private lastDraw = 0;
  private lastMeter = Number.NEGATIVE_INFINITY;
  private freqData = new Uint8Array(0);
  private timeData = new Uint8Array(0);
  private resizeObserver: ResizeObserver | null = null;
  private viewReady = false;
  private readonly prefs = inject(ProfilePreferencesService);
  private readonly reducedMotion =
    typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

  constructor() {
    effect(() => {
      const playing = this.player.isPlaying();
      this.engine.state();
      this.engine.generation();
      if (playing && this.engine.analyser) this.start();
      else this.stop();
    });
    this.destroyRef.onDestroy(() => {
      this.cancelLoop();
      this.resizeObserver?.disconnect();
    });
  }

  ngAfterViewInit(): void {
    const canvas = this.canvasRef().nativeElement;
    this.ctx = canvas.getContext('2d');
    this.viewReady = true;
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
    if (this.rafId === null) this.drawIdleFrame();
  }

  /** Change le mode d'affichage. */
  setMode(mode: VisualizerMode): void {
    this.mode.set(mode);
  }

  private resize(): void {
    const canvas = this.canvasRef().nativeElement;
    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const w = Math.round(canvas.clientWidth * dpr);
    const h = Math.round(canvas.clientHeight * dpr);
    if (w > 0 && h > 0 && (canvas.width !== w || canvas.height !== h)) {
      canvas.width = w;
      canvas.height = h;
      if (this.rafId === null) this.drawIdleFrame();
    }
  }

  private start(): void {
    if (this.rafId !== null || typeof requestAnimationFrame !== 'function') return;
    this.lastDraw = 0;
    this.lastMeter = Number.NEGATIVE_INFINITY;
    this.rafId = requestAnimationFrame(this.frame);
  }

  private stop(): void {
    this.cancelLoop();
    this.db.set(-60);
    this.drawIdleFrame();
  }

  private cancelLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private readonly frame = (now: number): void => {
    this.rafId = null;
    const analyser = this.engine.analyser;
    if (!analyser) {
      this.stop();
      return;
    }
    const bins = analyser.frequencyBinCount;
    if (this.freqData.length !== bins) {
      this.freqData = new Uint8Array(bins);
      this.timeData = new Uint8Array(bins * 2);
    }
    if (this.timeData.length !== analyser.fftSize) this.timeData = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(this.timeData);
    const reduced = this.reducedMotion?.matches === true || this.prefs.reduceMotion();
    const meterInterval = reduced ? REDUCED_MOTION_INTERVAL_MS : METER_INTERVAL_MS;
    if (now - this.lastMeter >= meterInterval) {
      this.lastMeter = now;
      this.db.set(rmsToDb(computeRms(this.timeData)));
    }

    const throttled =
      reduced && now - this.lastDraw < REDUCED_MOTION_INTERVAL_MS;
    if (this.ctx && this.viewReady && !throttled) {
      this.lastDraw = now;
      const { width, height } = this.canvasRef().nativeElement;
      if (this.mode() === 'spectrum') {
        analyser.getByteFrequencyData(this.freqData);
        const sampleRate = analyser.context.sampleRate;
        drawSpectrum(this.ctx, width, height, computeBars(this.freqData, BAR_COUNT, sampleRate));
      } else {
        drawOscilloscope(this.ctx, width, height, this.timeData);
      }
    }
    this.rafId = requestAnimationFrame(this.frame);
  };

  private drawIdleFrame(): void {
    if (!this.ctx || !this.viewReady) return;
    const { width, height } = this.canvasRef().nativeElement;
    drawIdle(this.ctx, width, height);
  }
}
