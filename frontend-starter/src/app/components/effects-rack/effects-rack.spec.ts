import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { EffectsRackComponent } from './effects-rack';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { RackSlot } from '../../shared/audio/effects/rack-slot';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';

describe('EffectsRackComponent', () => {
  let fixture: ComponentFixture<EffectsRackComponent>;
  let el: HTMLElement;
  let rack: EffectsRackService;
  let restore: () => void;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };
  const select = () => el.querySelector('select') as HTMLSelectElement;
  const button = (text: string) =>
    Array.from(el.querySelectorAll('button')).find((b) => b.textContent!.trim() === text) as HTMLButtonElement;
  const slotEls = () => Array.from(el.querySelectorAll('app-effect-slot'));
  const choose = (kind: string) => {
    select().value = kind;
    select().dispatchEvent(new Event('change'));
  };

  beforeEach(async () => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    TestBed.configureTestingModule({ imports: [EffectsRackComponent] });
    rack = TestBed.inject(EffectsRackService);
    fixture = TestBed.createComponent(EffectsRackComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('select des 10 effets avec label associé', () => {
    const opts = Array.from(select().options).map((o) => [o.value, o.textContent!.trim()]);
    expect(opts).toEqual([
      ['compressor', 'Compresseur'],
      ['delay', 'Écho'],
      ['reverb', 'Réverbération'],
      ['chorus', 'Chorus'],
      ['flanger', 'Flanger'],
      ['phaser', 'Phaser'],
      ['tremolo', 'Trémolo'],
      ['distortion', 'Distorsion'],
      ['balance', 'Balance'],
      ['orbit', 'Son 8D'],
    ]);
    expect(el.querySelector(`label[for="${select().id}"]`)).not.toBeNull();
  });

  it('message chaîne vide, Tout retirer désactivé', () => {
    expect(el.textContent).toContain('La chaîne est vide');
    expect(slotEls()).toHaveLength(0);
    expect(button('Tout retirer').disabled).toBe(true);
  });

  it("Ajouter ajoute l'effet sélectionné", async () => {
    button('Ajouter').click();
    choose('delay');
    button('Ajouter').click();
    await render();
    expect(rack.slots().map((s) => s.kind)).toEqual(['compressor', 'delay']);
    expect(slotEls()).toHaveLength(2);
    expect(el.textContent).not.toContain('La chaîne est vide');
    expect(slotEls()[1].textContent).toContain('Écho');
  });

  it('une valeur de select inconnue est ignorée', async () => {
    const spy = vi.spyOn(rack, 'add');
    const opt = document.createElement('option');
    opt.value = 'toString';
    select().appendChild(opt);
    choose('toString');
    button('Ajouter').click();
    expect(spy).toHaveBeenCalledWith('compressor');
  });

  it('Ajouter désactivé à 8 effets, avec message de limite', async () => {
    for (let i = 0; i < 8; i++) rack.add('compressor');
    await render();
    expect(button('Ajouter').disabled).toBe(true);
    expect(el.querySelector('#rack-limit')!.textContent).toContain('8');
    expect(el.querySelector('#rack-limit')!.textContent).toContain('Limite');
    rack.remove(rack.slots()[0].uid);
    await render();
    expect(button('Ajouter').disabled).toBe(false);
  });

  it('les sorties d\'un slot pilotent le service', async () => {
    rack.add('compressor');
    rack.add('delay');
    await render();
    const [a, b] = rack.slots();
    const setEnabled = vi.spyOn(rack, 'setEnabled');
    const setMix = vi.spyOn(rack, 'setMix');
    const setParam = vi.spyOn(rack, 'setParam');
    const move = vi.spyOn(rack, 'move');
    const remove = vi.spyOn(rack, 'remove');
    const second = slotEls()[1];
    const cb = second.querySelector('input[type="checkbox"]') as HTMLInputElement;
    cb.checked = false;
    cb.dispatchEvent(new Event('change'));
    expect(setEnabled).toHaveBeenCalledWith(b.uid, false);
    const ranges = second.querySelectorAll<HTMLInputElement>('input[type="range"]');
    ranges[0].value = '50';
    ranges[0].dispatchEvent(new Event('input'));
    expect(setMix).toHaveBeenCalledWith(b.uid, 0.5);
    ranges[2].value = '0.6';
    ranges[2].dispatchEvent(new Event('input'));
    expect(setParam).toHaveBeenCalledWith(b.uid, 'feedback', 0.6);
    const btn = (root: Element, t: string) =>
      Array.from(root.querySelectorAll('button')).find((x) => x.textContent!.trim() === t) as HTMLButtonElement;
    btn(second, 'Monter').click();
    expect(move).toHaveBeenCalledWith(1, 0);
    await render();
    expect(rack.slots().map((s) => s.uid)).toEqual([b.uid, a.uid]);
    btn(slotEls()[0], 'Descendre').click();
    expect(move).toHaveBeenLastCalledWith(0, 1);
    await render();
    btn(slotEls()[0], 'Retirer').click();
    expect(remove).toHaveBeenCalledWith(a.uid);
  });

  it('glisser-déposer → rack.move(previousIndex, currentIndex)', async () => {
    rack.add('compressor');
    rack.add('delay');
    rack.add('distortion');
    await render();
    const move = vi.spyOn(rack, 'move');
    fixture.componentInstance.drop({ previousIndex: 0, currentIndex: 2 } as CdkDragDrop<readonly RackSlot[]>);
    expect(move).toHaveBeenCalledWith(0, 2);
    await render();
    expect(rack.slots().map((s) => s.kind)).toEqual(['delay', 'distortion', 'compressor']);
    expect(slotEls().map((s) => s.querySelector('h3')!.textContent!.trim())).toEqual([
      '1. Écho',
      '2. Distorsion',
      '3. Compresseur',
    ]);
  });

  it('la liste est un cdkDropList et chaque élément un cdkDrag avec poignée', async () => {
    rack.add('compressor');
    await render();
    expect(el.querySelector('ol.cdk-drop-list')).not.toBeNull();
    expect(el.querySelector('li.cdk-drag')).not.toBeNull();
    expect(el.querySelector('.cdk-drag-handle')).not.toBeNull();
  });

  it('Monter jusqu\'en tête : annonce le nouvel ordre et garde le focus sur l\'effet déplacé', async () => {
    rack.add('compressor');
    rack.add('delay');
    await render();
    const upDelay = el.querySelectorAll<HTMLButtonElement>('button[data-move="up"]')[1];
    upDelay.focus();
    upDelay.click();
    await render();
    expect(rack.slots().map((s) => s.kind)).toEqual(['delay', 'compressor']);
    expect(el.querySelector('[aria-live="polite"].sr-only')!.textContent).toContain('Écho déplacé en position 1 sur 2');
    // Le bouton Monter de l'écho est maintenant désactivé : le focus passe sur Descendre.
    const firstItem = el.querySelectorAll('.list > li')[0];
    expect(document.activeElement).toBe(firstItem.querySelector('button[data-move="down"]'));
  });

  it('Tout retirer vide le pédalier', async () => {
    rack.add('compressor');
    rack.add('delay');
    await render();
    button('Tout retirer').click();
    await render();
    expect(rack.slots()).toEqual([]);
    expect(el.textContent).toContain('La chaîne est vide');
  });

  it('ajouter une réverbération via le select', async () => {
    choose('reverb');
    button('Ajouter').click();
    await render();
    expect(rack.slots().map((s) => s.kind)).toEqual(['reverb']);
    expect(slotEls()[0].textContent).toContain('Réverbération');
  });

  it('presetChange d\'un slot → rack.applyPreset(uid, nom) et params mis à jour', async () => {
    rack.add('compressor');
    rack.add('reverb');
    await render();
    const [, r] = rack.slots();
    const applyPreset = vi.spyOn(rack, 'applyPreset');
    expect(slotEls()[0].querySelector('select')).toBeNull();
    const sel = slotEls()[1].querySelector('select') as HTMLSelectElement;
    expect(sel).not.toBeNull();
    sel.value = 'plate';
    sel.dispatchEvent(new Event('change'));
    expect(applyPreset).toHaveBeenCalledTimes(1);
    expect(applyPreset).toHaveBeenCalledWith(r.uid, 'plate');
    await render();
    expect(rack.slots()[1].params).toEqual({ duration: 2.5, decay: 5, preDelay: 0, tone: 12000 });
    const ranges = slotEls()[1].querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(ranges[1].value).toBe('2.5');
    expect(ranges[4].value).toBe('12000');
    expect((slotEls()[1].querySelector('select') as HTMLSelectElement).value).toBe('');
  });
});
