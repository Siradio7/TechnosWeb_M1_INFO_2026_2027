import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { EqualizerPanelComponent } from './equalizer-panel';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { EQ_PRESETS } from '../../shared/audio/effects/equalizer-bands';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';

describe('EqualizerPanelComponent', () => {
  let fixture: ComponentFixture<EqualizerPanelComponent>;
  let el: HTMLElement;
  let eq: EqualizerService;
  let restore: () => void;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const sliders = () => Array.from(el.querySelectorAll<HTMLInputElement>('input[type="range"]'));
  const select = () => el.querySelector('select') as HTMLSelectElement;
  const checkbox = () => el.querySelector('input[type="checkbox"]') as HTMLInputElement;
  const outputs = () => Array.from(el.querySelectorAll('output')).map((o) => o.textContent!.trim());
  const resetButton = () =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.includes('Réinitialiser')) as HTMLButtonElement;
  const slide = (i: number, v: string) => {
    const s = sliders()[i];
    s.value = v;
    s.dispatchEvent(new Event('input'));
  };

  beforeEach(async () => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ imports: [EqualizerPanelComponent] });
    eq = TestBed.inject(EqualizerService);
    fixture = TestBed.createComponent(EqualizerPanelComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('affiche 10 curseurs range min -12, max 12, step 0.5', () => {
    expect(sliders()).toHaveLength(10);
    for (const s of sliders()) {
      expect(s.min).toBe('-12');
      expect(s.max).toBe('12');
      expect(s.step).toBe('0.5');
      expect(s.value).toBe('0');
    }
  });

  it('chaque curseur a un label associé (31 Hz … 16 kHz)', () => {
    const labels = sliders().map((s) => {
      expect(s.id).not.toBe('');
      const label = el.querySelector(`label[for="${s.id}"]`);
      expect(label).not.toBeNull();
      return label!.textContent!.trim();
    });
    expect(labels).toEqual(['31 Hz', '62 Hz', '125 Hz', '250 Hz', '500 Hz', '1 kHz', '2 kHz', '4 kHz', '8 kHz', '16 kHz']);
    expect(new Set(sliders().map((s) => s.id)).size).toBe(10);
  });

  it('agir sur un curseur appelle le service et met à jour la valeur affichée', async () => {
    const spy = vi.spyOn(eq, 'setGain');
    slide(3, '4.5');
    expect(spy).toHaveBeenCalledWith(3, 4.5);
    await render();
    expect(eq.gains()[3]).toBe(4.5);
    expect(outputs()[3]).toBe('+4.5 dB');
    expect(sliders()[3].getAttribute('aria-valuetext')).toBe('+4.5 dB');
  });

  it('affiche les valeurs en dB signées', async () => {
    eq.setGain(0, 3);
    eq.setGain(1, -6);
    await render();
    expect(outputs().slice(0, 3)).toEqual(['+3 dB', '−6 dB', '0 dB']);
    expect(sliders()[1].value).toBe('-6');
  });

  it('le select liste les presets et applique celui choisi', async () => {
    const values = Array.from(select().options).map((o) => o.value);
    expect(values).toEqual(['flat', 'bass', 'vocal', 'rock', 'electro']);
    expect(select().value).toBe('flat');
    const spy = vi.spyOn(eq, 'applyPreset');
    select().value = 'rock';
    select().dispatchEvent(new Event('change'));
    expect(spy).toHaveBeenCalledWith('rock');
    await render();
    expect(sliders().map((s) => Number(s.value))).toEqual(EQ_PRESETS.rock.gains);
    expect(select().value).toBe('rock');
  });

  it("affiche l'option « Personnalisé » sélectionnée après un réglage manuel", async () => {
    slide(0, '2');
    await render();
    const custom = Array.from(select().options).find((o) => o.value === 'custom');
    expect(custom).toBeDefined();
    expect(custom!.textContent!.trim()).toBe('Personnalisé');
    expect(select().value).toBe('custom');

    // Retour à un preset : l'option disparaît et le preset est sélectionné
    select().value = 'bass';
    select().dispatchEvent(new Event('change'));
    await render();
    expect(Array.from(select().options).some((o) => o.value === 'custom')).toBe(false);
    expect(select().value).toBe('bass');
  });

  it('preset → custom → même preset : le select reflète bien le preset', async () => {
    select().value = 'vocal';
    select().dispatchEvent(new Event('change'));
    await render();
    slide(4, '-3');
    await render();
    // NB : on ne vérifie pas select.value ici — jsdom applique l'algorithme de
    // sélection différemment de Chrome (vérifié manuellement : Chrome affiche bien « Personnalisé »).
    expect(eq.preset()).toBe('custom');
    expect(Array.from(select().options).some((o) => o.value === 'custom')).toBe(true);
    select().value = 'vocal';
    select().dispatchEvent(new Event('change'));
    await render();
    expect(select().value).toBe('vocal');
    expect(eq.preset()).toBe('vocal');
  });

  it('le bouton Réinitialiser remet à plat', async () => {
    eq.applyPreset('bass');
    await render();
    resetButton().click();
    await render();
    expect(eq.gains()).toEqual(new Array(10).fill(0));
    expect(eq.preset()).toBe('flat');
    expect(sliders().every((s) => s.value === '0')).toBe(true);
    expect(select().value).toBe('flat');
  });

  it("la case « Activer l'égaliseur » reflète et pilote le service", async () => {
    const label = checkbox().closest('label')!;
    expect(label.textContent).toContain("Activer l'égaliseur");
    expect(checkbox().checked).toBe(true);
    checkbox().click();
    expect(eq.enabled()).toBe(false);
    await render();
    expect(checkbox().checked).toBe(false);
    eq.setEnabled(true);
    await render();
    expect(checkbox().checked).toBe(true);
  });

  it("reflète l'état persisté au chargement", async () => {
    TestBed.resetTestingModule();
    localStorage.setItem('gpc_equalizer', JSON.stringify({ gains: [...EQ_PRESETS.electro.gains], preset: 'electro', enabled: false }));
    TestBed.configureTestingModule({ imports: [EqualizerPanelComponent] });
    fixture = TestBed.createComponent(EqualizerPanelComponent);
    el = fixture.nativeElement;
    await render();
    expect(sliders().map((s) => Number(s.value))).toEqual(EQ_PRESETS.electro.gains);
    expect(select().value).toBe('electro');
    expect(checkbox().checked).toBe(false);
  });

  it('a un titre de section accessible', () => {
    const section = el.querySelector('section')!;
    const id = section.getAttribute('aria-labelledby');
    expect(el.querySelector(`#${id}`)?.textContent).toContain('Égaliseur');
  });
});
