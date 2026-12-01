import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { EffectSlotComponent, EffectParamChange } from './effect-slot';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { bitcrusherUnavailable } from '../../shared/audio/effects/worklet-loader';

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
    c.presetChange.subscribe(rec('preset'));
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
    expect(threshold.getAttribute('aria-valuetext')).toBe('−20 dB');
    expect(ratio.getAttribute('aria-valuetext')).toBe('4.5:1');
    expect(ratio.value).toBe('4.5');
    expect(attack.getAttribute('aria-valuetext')).toBe('3 ms');
    expect(makeup.getAttribute('aria-valuetext')).toBe('+6.0 dB');
    const outputs = Array.from(el.querySelectorAll('output')).map((o) => o.textContent!.trim());
    // Même formatage que les pédales (formatParam partagé) : signe moins typographique, ms, dB signés.
    expect(outputs).toEqual(['35 %', '−20 dB', '4.5:1', '+30 dB', '3 ms', '250 ms', '+6.0 dB']);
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
    expect(sliders()[3].getAttribute('aria-valuetext')).toBe('−6.0 dB');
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

  describe('préréglages', () => {
    const REVERB: RackSlot = {
      uid: 'rv',
      kind: 'reverb',
      enabled: true,
      mix: 0.3,
      params: { duration: 2, decay: 3, preDelay: 0.02, tone: 8000 },
    };
    const presetSelect = () => el.querySelector('select') as HTMLSelectElement | null;

    it.each([
      ['compressor', SLOT],
      ['delay', { uid: 'd', kind: 'delay', enabled: true, mix: 0.35, params: {} } as RackSlot],
      ['distortion', { uid: 'x', kind: 'distortion', enabled: true, mix: 1, params: {} } as RackSlot],
    ])('pas de select Préréglage pour %s', async (_k, slot) => {
      await render(slot);
      expect(presetSelect()).toBeNull();
      expect(el.textContent).not.toContain('Préréglage');
    });

    it('reverb : select Préréglage avec label associé, option vide puis les 4 presets', async () => {
      await render(REVERB);
      const sel = presetSelect()!;
      expect(sel).not.toBeNull();
      expect(sel.id).toBe('rv-preset');
      const label = el.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
      expect(label?.textContent?.trim()).toBe('Préréglage');
      const opts = Array.from(sel.options).map((o) => [o.value, o.textContent!.trim()]);
      expect(opts).toEqual([
        ['', '— Choisir —'],
        ['small-room', 'Petite pièce'],
        ['hall', 'Salle'],
        ['cathedral', 'Cathédrale'],
        ['plate', 'Plate'],
      ]);
      expect(sel.value).toBe('');
      // ids uniques dans le slot (select + curseurs)
      const ids = Array.from(el.querySelectorAll('[id]')).map((e) => e.id);
      expect(new Set(ids).size).toBe(ids.length);
    });

    it('reverb : 4 curseurs de paramètres + mix', async () => {
      await render(REVERB);
      expect(sliders()).toHaveLength(5);
      expect(sliders().slice(1).map(labelFor)).toEqual(['Durée', 'Décroissance', 'Pré-délai', 'Tonalité']);
      expect(el.querySelector('h3')!.textContent).toContain('Réverbération');
    });

    it('choisir une option émet presetChange avec le nom puis remet le select sur « — Choisir — »', async () => {
      await render(REVERB);
      const sel = presetSelect()!;
      sel.value = 'hall';
      sel.dispatchEvent(new Event('change'));
      expect(events['preset']).toEqual(['hall']);
      expect(sel.value).toBe('');
      expect(sel.selectedOptions[0].textContent!.trim()).toBe('— Choisir —');
      await render(REVERB);
      expect(presetSelect()!.value).toBe('');
      // re-choisir le même preset émet de nouveau
      sel.value = 'hall';
      sel.dispatchEvent(new Event('change'));
      expect(events['preset']).toEqual(['hall', 'hall']);
    });

    it('option vide : aucune émission', async () => {
      await render(REVERB);
      const sel = presetSelect()!;
      sel.value = '';
      sel.dispatchEvent(new Event('change'));
      expect(events['preset']).toBeUndefined();
    });

    it('le select disparaît si le slot passe à un effet sans presets', async () => {
      await render(REVERB);
      expect(presetSelect()).not.toBeNull();
      await render(SLOT);
      expect(presetSelect()).toBeNull();
    });
  });

  describe('note casque (son 8D)', () => {
    const NOTE = "Écoutez au casque pour profiter de l'effet 8D.";
    const ORBIT: RackSlot = { uid: 'o', kind: 'orbit', enabled: true, mix: 1, params: { rate: 0.1, radius: 2 } };

    it("orbit : la note est affichée une seule fois", async () => {
      await render(ORBIT);
      const notes = Array.from(el.querySelectorAll('p')).filter((p) => p.textContent!.trim() === NOTE);
      expect(notes).toHaveLength(1);
      expect(el.querySelector('h3')!.textContent).toContain('Son 8D');
    });

    it.each([
      'compressor',
      'delay',
      'reverb',
      'chorus',
      'flanger',
      'phaser',
      'tremolo',
      'distortion',
      'balance',
    ] as const)("%s : pas de note casque", async (kind) => {
      await render({ uid: 'k', kind, enabled: true, mix: 1, params: {} });
      expect(el.textContent).not.toContain('casque');
    });

    it('la note disparaît si le slot passe de orbit à balance', async () => {
      await render(ORBIT);
      expect(el.textContent).toContain(NOTE);
      await render({ uid: 'b', kind: 'balance', enabled: true, mix: 1, params: { pan: 0 } });
      expect(el.textContent).not.toContain(NOTE);
    });

    it('orbit : presets Lent / Tournis et 2 curseurs + mix', async () => {
      await render(ORBIT);
      const sel = el.querySelector('select') as HTMLSelectElement;
      expect(Array.from(sel.options).map((o) => o.textContent!.trim()).slice(1)).toEqual(['Lent', 'Tournis']);
      expect(sliders()).toHaveLength(3);
    });

    it('balance : pas de select de préréglage, 1 curseur + mix', async () => {
      await render({ uid: 'b', kind: 'balance', enabled: true, mix: 1, params: { pan: 0 } });
      expect(el.querySelector('select')).toBeNull();
      expect(sliders()).toHaveLength(2);
    });
  });
  describe('F11 — notes karaoké et bitcrusher indisponible', () => {
    const KARAOKE_NOTE = 'Retire ce qui est au centre du mixage stéréo (souvent la voix). Sur un morceau mono, seules les basses restent.';
    const UNAVAILABLE = 'Traitement indisponible dans ce navigateur : le son passe sans effet.';
    const BITCRUSHER: RackSlot = { uid: 'bc', kind: 'bitcrusher', enabled: true, mix: 1, params: { bits: 8, downsample: 4 } };
    const KARAOKE: RackSlot = { uid: 'ka', kind: 'karaoke', enabled: true, mix: 1, params: {} };
    const count = (text: string) => el.textContent!.split(text).length - 1;

    beforeEach(() => bitcrusherUnavailable.set(false));
    afterEach(() => bitcrusherUnavailable.set(false));

    it('karaoké : note affichée une seule fois', async () => {
      await render(KARAOKE);
      expect(count(KARAOKE_NOTE)).toBe(1);
      expect(el.textContent).not.toContain(UNAVAILABLE);
    });

    it('bitcrusher disponible : pas de note', async () => {
      await render(BITCRUSHER);
      expect(el.textContent).not.toContain(UNAVAILABLE);
      expect(el.textContent).not.toContain(KARAOKE_NOTE);
    });

    it('bitcrusher indisponible : note affichée, et elle apparaît dès que le signal change', async () => {
      await render(BITCRUSHER);
      bitcrusherUnavailable.set(true);
      fixture.detectChanges();
      await fixture.whenStable();
      expect(count(UNAVAILABLE)).toBe(1);
    });

    it.each(['compressor', 'distortion', 'karaoke', 'orbit'] as const)(
      '%s : jamais la note « Traitement indisponible », même si le signal est vrai',
      async (kind) => {
        bitcrusherUnavailable.set(true);
        await render({ uid: 'k', kind, enabled: true, mix: 1, params: {} });
        expect(el.textContent).not.toContain(UNAVAILABLE);
      },
    );

    it.each(['compressor', 'bitcrusher', 'orbit'] as const)('%s : pas de note karaoké', async (kind) => {
      await render({ uid: 'k', kind, enabled: true, mix: 1, params: {} });
      expect(el.textContent).not.toContain(KARAOKE_NOTE);
    });

    it('bitcrusher : presets et 2 curseurs + mix ; karaoké : presets et 3 curseurs + mix', async () => {
      await render(BITCRUSHER);
      let sel = el.querySelector('select') as HTMLSelectElement;
      expect(Array.from(sel.options).map((o) => o.textContent!.trim()).slice(1)).toEqual(['Console 8 bits', 'Lo-fi léger', 'Radio cassée']);
      expect(sliders()).toHaveLength(3);
      expect(el.textContent).toContain('8 bits');
      expect(el.textContent).toContain('×4');
      await render(KARAOKE);
      sel = el.querySelector('select') as HTMLSelectElement;
      expect(Array.from(sel.options).map((o) => o.textContent!.trim()).slice(1)).toEqual(['Voix retirée', 'Doux']);
      expect(sliders()).toHaveLength(4);
    });
  });
});
