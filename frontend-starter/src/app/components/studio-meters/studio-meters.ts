import { ProfilePreferencesService } from '../../shared/profile/profile-preferences.service';
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  untracked,
  viewChildren,
} from '@angular/core';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { dbToFraction, meterReading, smoothLevel, toDb } from '../../shared/audio/studio/meter-level';
import { PlayerService } from '../../shared/services/player.service';

/** Intervalle minimal entre deux images (~30 i/s). */
const FRAME_MS = 1000 / 30;
/** Intervalle de mise à jour des valeurs accessibles (ms). */
const ARIA_MS = 500;

interface MeterDef {
  key: 'inputL' | 'inputR' | 'outputL' | 'outputR';
  label: string;
}

/** Vu-mètres d'entrée et de sortie (gauche/droite) du Studio. */
@Component({
  selector: 'app-studio-meters',
  templateUrl: './studio-meters.html',
  styleUrl: './studio-meters.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StudioMetersComponent {
  private readonly engine = inject(AudioEngineService);
  private readonly player = inject(PlayerService);
  private readonly document = inject(DOCUMENT);

  readonly groups: { label: string; meters: MeterDef[] }[] = [
    { label: 'Entrée', meters: [{ key: 'inputL', label: 'Entrée gauche' }, { key: 'inputR', label: 'Entrée droite' }] },
    { label: 'Sortie', meters: [{ key: 'outputL', label: 'Sortie gauche' }, { key: 'outputR', label: 'Sortie droite' }] },
  ];

  /** Niveaux en dB (arrondis) exposés aux technologies d'assistance. */
  readonly db = signal<Record<MeterDef['key'], number>>({ inputL: -60, inputR: -60, outputL: -60, outputR: -60 });

  private readonly bars = viewChildren<ElementRef<HTMLElement>>('bar');
  private readonly visible = signal(true);
  private readonly levels: Record<MeterDef['key'], number> = { inputL: 0, inputR: 0, outputL: 0, outputR: 0 };
  private buffer: Float32Array<ArrayBuffer> | null = null;
  private raf: number | null = null;
  private last = 0;
  private lastAria = 0;
  private readonly prefs = inject(ProfilePreferencesService);
  /** Préférence locale « Réduire les animations » ou réglage système. */
  private get reducedMotion(): boolean {
    return this.prefs.prefersReducedMotion();
  }

  constructor() {
    const onVisibility = () => this.visible.set(this.document.visibilityState !== 'hidden');
    this.document.addEventListener('visibilitychange', onVisibility);
    effect(() => {
      const run = this.player.isPlaying() && this.visible() && this.engine.state() === 'running';
      untracked(() => (run ? this.start() : this.stop()));
    });
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisibility);
      this.stop();
    });
  }

  /** Échantillonne un tour de mesure (public pour les tests). */
  sample(): void {
    const meters = this.engine.meters;
    if (!meters) return;
    const fall = this.reducedMotion ? 1 : 0.06;
    for (const group of this.groups) {
      for (const m of group.meters) {
        const analyser = meters[m.key];
        if (!this.buffer || this.buffer.length !== analyser.fftSize) this.buffer = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(this.buffer);
        const { peak } = meterReading(this.buffer);
        this.levels[m.key] = smoothLevel(this.levels[m.key], dbToFraction(toDb(peak)), fall);
      }
    }
    this.paint();
  }

  private paint(): void {
    const keys = this.groups.flatMap((g) => g.meters.map((m) => m.key));
    this.bars().forEach((ref, i) => ref.nativeElement.style.setProperty('--level', String(this.levels[keys[i]])));
    const now = Date.now();
    if (now - this.lastAria >= ARIA_MS) {
      this.lastAria = now;
      const next = { ...this.db() };
      for (const k of keys) next[k] = Math.round(this.levels[k] * 60 - 60);
      this.db.set(next);
    }
  }

  private start(): void {
    if (this.raf !== null || typeof requestAnimationFrame !== 'function') return;
    const interval = this.reducedMotion ? 1000 : FRAME_MS;
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      if (t - this.last < interval) return;
      this.last = t;
      this.sample();
    };
    this.raf = requestAnimationFrame(loop);
  }

  private stop(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    for (const k of Object.keys(this.levels) as MeterDef['key'][]) this.levels[k] = 0;
    this.lastAria = 0;
    this.paint();
    this.lastAria = 0;
  }
}
