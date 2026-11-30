import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { EffectSlotComponent, EffectParamChange } from './effect-slot';
import { RackSlot } from '../../shared/audio/effects/rack-slot';

const SLOT: RackSlot = {
  uid: 'u1',
  kind: 'compressor',
  enabled: true,
  mix: 0.35,
  params: { threshold: -20, ratio: 4.5, knee: 30, attack: 0.003, release: 0.25, makeup: 6 },
};

describe('EffectSlotComponent', () => {
  let fixture: ComponentFixture<EffectSlotComponent>;
  let el: HTMLElement;
  const events: Record<string, unknown[]> = {};

  const render = async (slot: RackSlot = SLOT, index = 1, count = 3) => {
    fixture.componentRef.setInput('slot', slot);
    fixture.componentRef.setInput('index', index);
    fixture.componentRef.setInput('count', count);
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const sliders = () => Array.from(el.querySelectorAll<HTMLInputElement>('input[type="range"]'));
  const checkbox = () => el.querySelector('input[type="checkbox"]') as HTMLInputElement;
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === text) as HTMLButtonElement;
  const labelFor = (input: HTMLInputElement) => el.querySelector(`label[for="${CSS.escape(input.id)}"]`)?.textContent?.trim();

  beforeEach(() => {
    for (const k of Object.keys(events)) delete events[k];
    TestBed.configureTestingModule({ imports: [EffectSlotComponent] });
    fixture = TestBed.createComponent(EffectSlotComponent);
    el = fixture.nativeElement;
    const c = fixture.componentInstance;
    const rec = (name: string) => (v: unknown) => (events[name] ??= []).push(v);
    c.enabledChange.subscribe(rec('enabled'));
    c.mixChange.subscribe(rec('mix'));
    c.paramChange.subscribe(rec('param'));
    c.remove.subscribe(rec('remove'));
    c.moveUp.subscribe(rec('up'));
    c.moveDown.subscribe(rec('down'));
  });

  afterEach(() => TestBed.resetTestingModule());

  it("affiche le nom de l'effet et sa position", async () => {
    await render();
    expect(el.querySelector('h3')!.textContent).toContain('Compresseur');
    expect(el.querySelector('h3')!.textContent).toContain('2.');
  });

  it('case Activé reflète enabled et émet enabledChange', async () => {
    await render();
    expect(checkbox().checked).toBe(true);
    expect(checkbox().closest('label')!.textContent).toContain('Activé');
    checkbox().checked = false;
    checkbox().dispatchEvent(new Event('change'));
    expect(events['enabled']).toEqual([false]);
    await render({ ...SLOT, enabled: false });
    expect(checkbox().checked).toBe(false);
  });

  it('mix en % : valeur, aria-valuetext, label, émission en [0, 1]', async () => {
    await render();
    const mix = sliders()[0];
    expect(mix.min).toBe('0');
    expect(mix.max).toBe('100');
    expect(mix.value).toBe('35');
    expect(mix.getAttribute('aria-valuetext')).toBe('35 %');
    expect(labelFor(mix)).toContain('Mix');
    mix.value = '80';
    mix.dispatchEvent(new Event('input'));
    expect(events['mix']).toEqual([0.8]);
  });

  it('un curseur par paramètre avec label, bornes, unité et aria-valuetext', async () => {
    await render();
    const params = sliders().slice(1);
    expect(params).toHaveLength(6);
    expect(params.map(labelFor)).toEqual(['Seuil', 'Ratio', 'Genou', 'Attaque', 'Relâchement', 'Gain de compensation']);
    const [threshold, ratio, , attack, , makeup] = params;
    expect([threshold.min, threshold.max, threshold.step, threshold.value]).toEqual(['-60', '0', '1', '-20']);
    expect(threshold.getAttribute('aria-valuetext')).toBe('-20 dB');
    expect(ratio.getAttribute('aria-valuetext')).toBe('4.5 :1');
    expect(ratio.value).toBe('4.5');
    expect(attack.getAttribute('aria-valuetext')).toBe('0.003 s');
    expect(makeup.getAttribute('aria-valuetext')).toBe('6.0 dB');
    const outputs = Array.from(el.querySelectorAll('output')).map((o) => o.textContent!.trim());
    expect(outputs).toEqual(['35 %', '-20 dB', '4.5 :1', '30 dB', '0.003 s', '0.25 s', '6.0 dB']);
    expect(new Set(sliders().map((s) => s.id)).size).toBe(7);
  });

  it('paramètre absent du slot → valeur par défaut affichée', async () => {
    await render({ ...SLOT, params: {} });
    expect(sliders()[1].value).toBe('-24');
  });

  it('déplacer un curseur émet paramChange {key, value}', async () => {
    await render();
    const ratio = sliders()[2];
    ratio.value = '8';
    ratio.dispatchEvent(new Event('input'));
    expect(events['param']).toEqual([{ key: 'ratio', value: 8 } satisfies EffectParamChange]);
  });

  it('curseurs propres à chaque type (delay : 3, distortion : 3)', async () => {
    await render({ uid: 'd', kind: 'delay', enabled: true, mix: 0.35, params: { time: 0.35, feedback: 0.4, tone: 4000 } });
    expect(sliders()).toHaveLength(4);
    expect(el.querySelector('h3')!.textContent).toContain('Écho');
    await render({ uid: 'x', kind: 'distortion', enabled: true, mix: 1, params: { drive: 30, tone: 6000, level: -6 } });
    expect(sliders()).toHaveLength(4);
    expect(sliders()[3].getAttribute('aria-valuetext')).toBe('-6.0 dB');
  });

  it('Monter désactivé en tête, Descendre désactivé en fin', async () => {
    await render(SLOT, 0, 3);
    expect(button('Monter').disabled).toBe(true);
    expect(button('Descendre').disabled).toBe(false);
    await render(SLOT, 2, 3);
    expect(button('Monter').disabled).toBe(false);
    expect(button('Descendre').disabled).toBe(true);
    await render(SLOT, 0, 1);
    expect(button('Monter').disabled).toBe(true);
    expect(button('Descendre').disabled).toBe(true);
  });

  it('Monter / Descendre / Retirer émettent', async () => {
    await render();
    button('Monter').click();
    button('Descendre').click();
    button('Retirer').click();
    expect(events['up']).toHaveLength(1);
    expect(events['down']).toHaveLength(1);
    expect(events['remove']).toHaveLength(1);
    expect(button('Retirer').getAttribute('aria-label')).toBe('Retirer Compresseur');
  });
});
