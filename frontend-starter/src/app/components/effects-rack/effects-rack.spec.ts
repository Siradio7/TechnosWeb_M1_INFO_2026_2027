import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import { By } from '@angular/platform-browser';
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
  const pedals = () => Array.from(el.querySelectorAll('app-pedal'));
  const detail = () => el.querySelector('.detail app-effect-slot') as HTMLElement | null;
  const selectBtn = (name: string) => el.querySelector(`button[aria-label="Régler ${name}"]`) as HTMLButtonElement;
  const btnIn = (root: Element, t: string) =>
    Array.from(root.querySelectorAll('button')).find((x) => x.textContent!.trim() === t) as HTMLButtonElement;
  const pick = async (name: string) => {
    selectBtn(name).click();
    await render();
  };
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

  it('select des 12 effets avec label associé', () => {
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
      ['bitcrusher', 'Bitcrusher'],
      ['balance', 'Balance'],
      ['orbit', 'Son 8D'],
      ['karaoke', 'Karaoké'],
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
    expect(pedals()).toHaveLength(2);
    // Un seul panneau détaillé : celui de la pédale ajoutée en dernier (sélectionnée).
    expect(slotEls()).toHaveLength(1);
    expect(el.textContent).not.toContain('La chaîne est vide');
    expect(slotEls()[0].textContent).toContain('Écho');
    expect(pedals()[1].textContent).toContain('Écho');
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
    await pick('Écho');
    const second = detail()!;
    expect(second.textContent).toContain('Écho');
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
    // Le panneau reste sur l'écho, désormais en tête.
    expect(detail()!.querySelector('h3')!.textContent).toContain('1. Écho');
    btn(detail()!, 'Descendre').click();
    expect(move).toHaveBeenLastCalledWith(0, 1);
    await render();
    await pick('Compresseur');
    btn(detail()!, 'Retirer').click();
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
    expect(
      pedals().map((p) => `${p.querySelector('.pos')!.textContent!.trim()}. ${p.querySelector('h3')!.textContent!.trim()}`),
    ).toEqual(['1. Écho', '2. Distorsion', '3. Compresseur']);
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
    await pick('Écho');
    const upDelay = el.querySelector<HTMLButtonElement>('.detail button[data-move="up"]')!;
    upDelay.focus();
    upDelay.click();
    await render();
    expect(rack.slots().map((s) => s.kind)).toEqual(['delay', 'compressor']);
    expect(el.querySelector('[aria-live="polite"].sr-only')!.textContent).toContain('Écho déplacé en position 1 sur 2');
    // Le bouton Monter de l'écho est maintenant désactivé : le focus passe sur Descendre, dans le panneau.
    expect(document.activeElement).toBe(el.querySelector('.detail button[data-move="down"]'));
    // L'écho déplacé reste sélectionné.
    expect(selectBtn('Écho').getAttribute('aria-pressed')).toBe('true');
    expect(detail()!.querySelector('h3')!.textContent).toContain('1. Écho');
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
    await pick('Compresseur');
    expect(detail()!.querySelector('select')).toBeNull();
    await pick('Réverbération');
    const sel = detail()!.querySelector('select') as HTMLSelectElement;
    expect(sel).not.toBeNull();
    sel.value = 'plate';
    sel.dispatchEvent(new Event('change'));
    expect(applyPreset).toHaveBeenCalledTimes(1);
    expect(applyPreset).toHaveBeenCalledWith(r.uid, 'plate');
    await render();
    expect(rack.slots()[1].params).toEqual({ duration: 2.5, decay: 5, preDelay: 0, tone: 12000 });
    const ranges = detail()!.querySelectorAll<HTMLInputElement>('input[type="range"]');
    expect(ranges[1].value).toBe('2.5');
    expect(ranges[4].value).toBe('12000');
    expect((detail()!.querySelector('select') as HTMLSelectElement).value).toBe('');
  });
  describe('UI4 : grille de pédales et panneau détaillé', () => {
    const add = async (...kinds: Parameters<EffectsRackService['add']>[0][]) => {
      for (const k of kinds) rack.add(k);
      await render();
    };
    const pressed = () =>
      Array.from(el.querySelectorAll<HTMLButtonElement>('app-pedal button.select'))
        .filter((b) => b.getAttribute('aria-pressed') === 'true')
        .map((b) => b.getAttribute('aria-label'));
    const detailTitle = () => detail()?.querySelector('h3')?.textContent?.trim() ?? null;

    it('grille cdkDropList en orientation mixed, une pédale par cdkDrag avec la poignée enregistrée', async () => {
      await add('compressor', 'delay');
      const list = fixture.debugElement.query(By.directive(CdkDropList)).injector.get(CdkDropList);
      expect(list.orientation).toBe('mixed');
      const drags = fixture.debugElement.queryAll(By.directive(CdkDrag));
      expect(drags).toHaveLength(2);
      expect(drags[0].nativeElement.querySelector('app-pedal')).not.toBeNull();
      // La poignée (dans le template de la pédale) est bien rattachée au cdkDrag : seul le grip démarre un glisser,
      // pas les potentiomètres.
      const drag = drags[0].injector.get(CdkDrag) as unknown as { _handles: { value: unknown[] } };
      expect(drag._handles.value).toHaveLength(1);
    });

    it('aucune pédale : pas de panneau détaillé', () => {
      expect(detail()).toBeNull();
      expect(el.querySelector('.detail')).toBeNull();
    });

    it('la première pédale est sélectionnée par défaut', async () => {
      rack.add('compressor');
      rack.add('delay');
      await render();
      // Ajout en lot hors composant : la dernière ajoutée devient sélectionnée seulement si une seule est ajoutée.
      // Ici, deux ajouts dans le même cycle → sélection par défaut (première).
      expect(pressed()).toEqual(['Régler Compresseur']);
      expect(detailTitle()).toBe('1. Compresseur · réglages détaillés');
    });

    it("l'ajout (bouton ou service) sélectionne la nouvelle pédale", async () => {
      await add('compressor');
      expect(detailTitle()).toContain('Compresseur');
      choose('delay');
      button('Ajouter').click();
      await render();
      expect(pressed()).toEqual(['Régler Écho']);
      expect(detailTitle()).toBe('2. Écho · réglages détaillés');
      rack.add('reverb');
      await render();
      expect(pressed()).toEqual(['Régler Réverbération']);
    });

    it('cliquer « Régler <nom> » sélectionne la pédale (aria-pressed) et affiche son panneau', async () => {
      await add('compressor', 'delay', 'reverb');
      await pick('Écho');
      expect(pressed()).toEqual(['Régler Écho']);
      expect(detailTitle()).toBe('2. Écho · réglages détaillés');
      expect(el.querySelectorAll('app-pedal .pedal.selected')).toHaveLength(1);
    });

    it('retirer la pédale sélectionnée sélectionne la suivante (ou la précédente en fin de liste)', async () => {
      await add('compressor', 'delay', 'reverb');
      await pick('Écho');
      btnIn(detail()!, 'Retirer').click();
      await render();
      expect(rack.slots().map((s) => s.kind)).toEqual(['compressor', 'reverb']);
      expect(pressed()).toEqual(['Régler Réverbération']);
      expect(detailTitle()).toBe('2. Réverbération · réglages détaillés');
      btnIn(detail()!, 'Retirer').click();
      await render();
      expect(pressed()).toEqual(['Régler Compresseur']);
      expect(detailTitle()).toBe('1. Compresseur · réglages détaillés');
    });

    it('retirer une autre pédale (service) conserve la sélection ; le panneau ne montre jamais une pédale retirée', async () => {
      await add('compressor', 'delay', 'reverb');
      await pick('Réverbération');
      rack.remove(rack.slots()[0].uid);
      await render();
      expect(pressed()).toEqual(['Régler Réverbération']);
      expect(detailTitle()).toBe('2. Réverbération · réglages détaillés');
      rack.remove(rack.slots()[1].uid);
      await render();
      expect(detailTitle()).toBe('1. Écho · réglages détaillés');
      for (const p of pedals()) expect(p.textContent).not.toContain('Réverbération');
    });

    it('retirer la dernière pédale ou Tout retirer : plus aucune sélection ni panneau', async () => {
      await add('compressor');
      btnIn(detail()!, 'Retirer').click();
      await render();
      expect(detail()).toBeNull();
      expect(fixture.componentInstance.selectedUid()).toBeNull();
      await add('compressor', 'delay');
      button('Tout retirer').click();
      await render();
      expect(detail()).toBeNull();
      expect(fixture.componentInstance.current()).toBeNull();
      // Après un vidage, un nouvel ajout est bien sélectionné.
      await add('reverb');
      expect(detailTitle()).toContain('Réverbération');
    });

    it('déplacer par glisser-déposer garde la même pédale sélectionnée', async () => {
      await add('compressor', 'delay', 'reverb');
      await pick('Compresseur');
      fixture.componentInstance.drop({ previousIndex: 0, currentIndex: 2 } as CdkDragDrop<readonly RackSlot[]>);
      await render();
      expect(pressed()).toEqual(['Régler Compresseur']);
      expect(detailTitle()).toBe('3. Compresseur · réglages détaillés');
    });

    it('sélection implicite (première par défaut, ex. pédalier restauré) : un glisser-déposer garde la pédale affichée', async () => {
      await add('compressor', 'delay', 'reverb');
      // Aucune pédale explicitement choisie : le compresseur est affiché et marqué sélectionné.
      expect(pressed()).toEqual(['Régler Compresseur']);
      fixture.componentInstance.drop({ previousIndex: 0, currentIndex: 2 } as CdkDragDrop<readonly RackSlot[]>);
      await render();
      expect(pressed()).toEqual(['Régler Compresseur']);
      expect(detailTitle()).toBe('3. Compresseur · réglages détaillés');
    });

    it('Descendre jusqu\'en bas : annonce, focus sur Monter dans le panneau, sélection conservée', async () => {
      await add('compressor', 'delay');
      await pick('Compresseur');
      const down = el.querySelector<HTMLButtonElement>('.detail button[data-move="down"]')!;
      down.focus();
      down.click();
      await render();
      expect(rack.slots().map((s) => s.kind)).toEqual(['delay', 'compressor']);
      expect(el.querySelector('[aria-live="polite"].sr-only')!.textContent).toContain('Compresseur déplacé en position 2 sur 2');
      expect(document.activeElement).toBe(el.querySelector('.detail button[data-move="up"]'));
      expect(pressed()).toEqual(['Régler Compresseur']);
    });

    it('Monter au milieu de la liste : le focus reste sur Monter', async () => {
      await add('compressor', 'delay', 'reverb');
      await pick('Réverbération');
      const up = el.querySelector<HTMLButtonElement>('.detail button[data-move="up"]')!;
      up.focus();
      up.click();
      await render();
      expect(rack.slots().map((s) => s.kind)).toEqual(['compressor', 'reverb', 'delay']);
      expect(document.activeElement).toBe(el.querySelector('.detail button[data-move="up"]'));
    });

    it('« Retirer » dans le panneau : le focus ne retombe pas sur <body>', async () => {
      await add('compressor', 'delay');
      const remove = btnIn(detail()!, 'Retirer');
      remove.focus();
      remove.click();
      await render();
      expect(document.activeElement).not.toBe(document.body);
      expect(el.contains(document.activeElement)).toBe(true);
    });

    it('« Retirer » la dernière pédale : le focus reste dans le pédalier', async () => {
      await add('compressor');
      const remove = btnIn(detail()!, 'Retirer');
      remove.focus();
      remove.click();
      await render();
      expect(el.contains(document.activeElement)).toBe(true);
    });

    it('les sorties de la pédale pilotent le service', async () => {
      await add('compressor', 'delay');
      const [, d] = rack.slots();
      const setEnabled = vi.spyOn(rack, 'setEnabled');
      const setParam = vi.spyOn(rack, 'setParam');
      const pedal = pedals()[1];
      (pedal.querySelector('button.toggle') as HTMLButtonElement).click();
      expect(setEnabled).toHaveBeenCalledWith(d.uid, false);
      await render();
      (pedal.querySelector('button.toggle') as HTMLButtonElement).click();
      expect(setEnabled).toHaveBeenLastCalledWith(d.uid, true);
      await render();
      const knob = pedal.querySelector('[role="slider"]') as HTMLElement; // Temps (0.35 s, pas 0.01)
      knob.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
      expect(setParam).toHaveBeenCalledWith(d.uid, 'time', 0.36);
    });

    it('Mix d\'une pédale à 2 réglages (trémolo) → rack.setMix', async () => {
      await add('tremolo');
      const [t] = rack.slots();
      const setMix = vi.spyOn(rack, 'setMix');
      const knobs = pedals()[0].querySelectorAll<HTMLElement>('[role="slider"]');
      expect(knobs).toHaveLength(3);
      knobs[2].dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true, cancelable: true }));
      expect(setMix).toHaveBeenCalledWith(t.uid, 0);
    });

    it('compteur « N / 8 pédales »', async () => {
      expect(el.querySelector('#rack-limit')!.textContent!.trim()).toBe('0 / 8 pédales');
      await add('compressor', 'delay', 'reverb');
      expect(el.querySelector('#rack-limit')!.textContent!.trim()).toBe('3 / 8 pédales');
    });

    it('tuile « Ajouter une pédale » : focus sur le choix d\'effet, masquée à 8 pédales', async () => {
      const tile = () => button('Ajouter une pédale');
      expect(tile()).toBeDefined();
      tile().click();
      expect(document.activeElement).toBe(select());
      for (let i = 0; i < 8; i++) rack.add('compressor');
      await render();
      expect(tile()).toBeUndefined();
      expect(rack.slots()).toHaveLength(8);
      rack.add('delay');
      expect(rack.slots()).toHaveLength(8);
    });
  });
});
