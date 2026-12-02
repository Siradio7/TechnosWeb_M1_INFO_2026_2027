import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { StudioMetersComponent } from './studio-meters';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { FakeAnalyserNode, installFakeAudioContext } from '../../shared/testing/fake-audio-context';

describe('StudioMetersComponent', () => {
  let restore: () => void;

  beforeEach(() => {
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ imports: [StudioMetersComponent] });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    vi.restoreAllMocks();
  });

  it('quatre role="meter" étiquetés, au silence par défaut', () => {
    const fixture = TestBed.createComponent(StudioMetersComponent);
    fixture.detectChanges();
    const meters = (fixture.nativeElement as HTMLElement).querySelectorAll('[role="meter"]');
    expect(Array.from(meters).map((m) => m.getAttribute('aria-label'))).toEqual([
      'Entrée gauche',
      'Entrée droite',
      'Sortie gauche',
      'Sortie droite',
    ]);
    expect(meters[0].getAttribute('aria-valuetext')).toBe('silence');
  });

  it("calcule le niveau à partir de l'analyseur (crête 0.5 ≈ −6 dB)", async () => {
    const engine = TestBed.inject(AudioEngineService);
    await engine.ensureStarted();
    const out = engine.meters!.outputL as unknown as FakeAnalyserNode;
    out.getFloatTimeDomainData = (arr: Float32Array) => arr.fill(0.5);
    const fixture = TestBed.createComponent(StudioMetersComponent);
    fixture.detectChanges();
    fixture.componentInstance.sample();
    fixture.detectChanges();
    const meters = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('[role="meter"]');
    expect(meters[2].getAttribute('aria-valuenow')).toBe('-6');
    expect(Number(meters[2].style.getPropertyValue('--level'))).toBeCloseTo(0.9, 1);
    expect(meters[0].getAttribute('aria-valuenow')).toBe('-60');
  });
});
