import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PedalComponent } from './pedal';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { EffectParamChange } from '../effect-slot/effect-slot';
import { bitcrusherUnavailable } from '../../shared/audio/effects/worklet-loader';

const MINUS = '−';
const COMP: RackSlot = {
  uid: 'u1',
  kind: 'compressor',
  enabled: true,
  mix: 1,
  params: { threshold: -20, ratio: 4.5, knee: 30, attack: 0.003, release: 0.25, makeup: 6 },
};

describe('PedalComponent', () => {
  let fixture: ComponentFixture<PedalComponent>;
  let el: HTMLElement;
  let events: { select: number; enabled: boolean[]; mix: number[]; param: EffectParamChange[] };

  const render = async (slot: RackSlot = COMP, index = 0, selected = false) => {
    fixture.componentRef.setInput('slot', slot);
    fixture.componentRef.setInput('index', index);
    fixture.componentRef.setInput('selected', selected);
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const knobs = () => Array.from(el.querySelectorAll<HTMLElement>('app-knob [role="slider"]'));
  const selectBtn = () => el.querySelector('button.select') as HTMLButtonElement;
  const toggle = () => el.querySelector('button.toggle') as HTMLButtonElement;
  const key = (target: HTMLElement, k: string) =>
    target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

  beforeEach(() => {
    events = { select: 0, enabled: [], mix: [], param: [] };
    TestBed.configureTestingModule({ imports: [PedalComponent] });
    fixture = TestBed.createComponent(PedalComponent);
    el = fixture.nativeElement;
    const c = fixture.componentInstance;
    c.select.subscribe(() => events.select++);
    c.enabledChange.subscribe((v) => events.enabled.push(v));
    c.mixChange.subscribe((v) => events.mix.push(v));
    c.paramChange.subscribe((v) => events.param.push(v));
  });

  afterEach(() => TestBed.resetTestingModule());

  it('article nommé par son titre h3, position affichée', async () => {
    await render(COMP, 2);
    const article = el.querySelector('article')!;
    const h3 = el.querySelector('h3')!;
    expect(h3.textContent!.trim()).toBe('Compresseur');
    expect(article.getAttribute('aria-labelledby')).toBe(h3.id);
    expect(h3.id).toBe('pedal-u1-name');
    expect(el.querySelector('.pos')!.textContent!.trim()).toBe('3');
  });

  it('bouton « Régler <nom> » : aria-pressed = selected, émet select', async () => {
    await render();
    expect(selectBtn().getAttribute('aria-label')).toBe('Régler Compresseur');
    expect(selectBtn().type).toBe('button');
    expect(selectBtn().getAttribute('aria-pressed')).toBe('false');
    expect(el.querySelector('article')!.classList).not.toContain('selected');
    selectBtn().click();
    expect(events.select).toBe(1);
    await render(COMP, 0, true);
    expect(selectBtn().getAttribute('aria-pressed')).toBe('true');
    expect(el.querySelector('article')!.classList).toContain('selected');
  });

  it('voyant allumé si actif, éteint si contourné (décoratif)', async () => {
    await render();
    const led = () => el.querySelector('.led')!;
    expect(led().classList).toContain('on');
    expect(led().getAttribute('aria-hidden')).toBe('true');
    await render({ ...COMP, enabled: false });
    expect(led().classList).not.toContain('on');
  });

  it('poignée de glisser décorative (cdkDragHandle)', async () => {
    await render();
    const grip = el.querySelector('.grip')!;
    expect(grip.classList).toContain('cdk-drag-handle');
    expect(grip.getAttribute('aria-hidden')).toBe('true');
  });

  it('compresseur : 3 potentiomètres = primaryParams, valueText formaté', async () => {
    await render();
    expect(knobs().map((k) => k.getAttribute('aria-label'))).toEqual(['Seuil', 'Ratio', 'Gain de compensation']);
    expect(knobs().map((k) => k.getAttribute('aria-valuetext'))).toEqual([`${MINUS}20 dB`, '4.5:1', '+6.0 dB']);
    expect(knobs().map((k) => k.getAttribute('aria-valuenow'))).toEqual(['-20', '4.5', '6']);
    expect(knobs()[0].getAttribute('aria-valuemin')).toBe('-60');
    expect(knobs()[0].getAttribute('aria-valuemax')).toBe('0');
  });

  it('paramètre absent de slot.params : valeur par défaut', async () => {
    await render({ ...COMP, params: {} });
    expect(knobs().map((k) => k.getAttribute('aria-valuenow'))).toEqual(['-24', '4', '0']);
  });

  it.each([
    ['tremolo', ['Vitesse', 'Profondeur', 'Mix']],
    ['orbit', ['Vitesse', 'Rayon', 'Mix']],
    ['balance', ['Balance', 'Mix']],
    ['delay', ['Temps', 'Réinjection', 'Tonalité']],
    ['reverb', ['Durée', 'Tonalité', 'Décroissance']],
  ] as const)('%s : potentiomètres complétés par « Mix » jusqu\'à 3', async (kind, labels) => {
    await render({ uid: 'x', kind, enabled: true, mix: 0.5, params: {} });
    expect(knobs().map((k) => k.getAttribute('aria-label'))).toEqual(labels);
  });

  it('Mix : 0–100, texte « N % », émet mixChange en fraction', async () => {
    await render({ uid: 't', kind: 'tremolo', enabled: true, mix: 0.35, params: { rate: 5, depth: 0.6 } });
    const mix = knobs()[2];
    expect(mix.getAttribute('aria-valuenow')).toBe('35');
    expect(mix.getAttribute('aria-valuemin')).toBe('0');
    expect(mix.getAttribute('aria-valuemax')).toBe('100');
    expect(mix.getAttribute('aria-valuetext')).toBe('35 %');
    key(mix, 'ArrowUp');
    expect(events.mix).toEqual([0.36]);
    expect(events.param).toEqual([]);
    key(mix, 'End');
    expect(events.mix.at(-1)).toBe(1);
  });

  it('valeur de tremolo : profondeur en %, vitesse en Hz', async () => {
    await render({ uid: 't', kind: 'tremolo', enabled: true, mix: 1, params: { rate: 5, depth: 0.6 } });
    expect(knobs().map((k) => k.getAttribute('aria-valuetext'))).toEqual(['5.0 Hz', '60 %', '100 %']);
  });

  it('potentiomètre de paramètre → paramChange {key, value}', async () => {
    await render();
    key(knobs()[1], 'ArrowUp');
    expect(events.param).toEqual([{ key: 'ratio', value: 5 }]);
    key(knobs()[0], 'Home');
    expect(events.param.at(-1)).toEqual({ key: 'threshold', value: -60 });
    expect(events.mix).toEqual([]);
  });

  it('double-clic sur un potentiomètre → valeur par défaut du paramètre', async () => {
    await render();
    knobs()[0].dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(events.param).toEqual([{ key: 'threshold', value: -24 }]);
  });

  it('interrupteur : aria-pressed, « Actif » / « Contourné », aria-label Désactiver/Activer, émet enabledChange', async () => {
    await render();
    expect(toggle().textContent!.trim()).toBe('Actif');
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('Désactiver Compresseur');
    toggle().click();
    expect(events.enabled).toEqual([false]);
    await render({ ...COMP, enabled: false });
    expect(toggle().textContent!.trim()).toBe('Contourné');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    expect(toggle().getAttribute('aria-label')).toBe('Activer Compresseur');
    toggle().click();
    expect(events.enabled).toEqual([false, true]);
  });

  it('pédale contournée : potentiomètres grisés et inertes', async () => {
    await render({ ...COMP, enabled: false });
    expect(el.querySelector('article')!.classList).toContain('bypassed');
    for (const k of knobs()) {
      expect(k.getAttribute('aria-disabled')).toBe('true');
      expect(k.hasAttribute('tabindex')).toBe(false);
      expect(k.classList).toContain('disabled');
    }
    key(knobs()[0], 'ArrowUp');
    expect(events.param).toEqual([]);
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

    it('bitcrusher : potentiomètres Résolution, Sous-échantillonnage, Mix ; karaoké : Intensité, Coupure, Niveau', async () => {
      await render(BITCRUSHER);
      expect(knobs().map((k) => k.getAttribute('aria-label'))).toEqual(['Résolution', 'Sous-échantillonnage', 'Mix']);
      expect(knobs().map((k) => k.getAttribute('aria-valuetext'))).toEqual(['8 bits', '×4', '100 %']);
      await render(KARAOKE);
      expect(knobs().map((k) => k.getAttribute('aria-label'))).toEqual(['Intensité', 'Coupure des basses', 'Niveau des basses']);
    });
  });
});
