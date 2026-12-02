import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { PlaybackControlsComponent } from './playback-controls';
import { AMBIENCE_PRESETS } from '../../shared/audio/ambience-presets';
import { AudioEngineService } from '../../shared/audio/audio-engine.service';
import { EffectsRackService } from '../../shared/audio/effects-rack.service';
import { EqualizerService } from '../../shared/audio/equalizer.service';
import { PlayerService } from '../../shared/services/player.service';
import { installFakeAudioContext } from '../../shared/testing/fake-audio-context';

describe('PlaybackControlsComponent', () => {
  let restore: () => void;
  let fixture: ComponentFixture<PlaybackControlsComponent>;
  let el: HTMLElement;
  let player: PlayerService;
  let rack: EffectsRackService;
  let eq: EqualizerService;
  let engine: AudioEngineService;
  let confirmSpy: ReturnType<typeof vi.fn>;

  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const knob = () => el.querySelector('[role="slider"][aria-label="Vitesse"]') as HTMLElement;
  const pitch = () =>
    Array.from(el.querySelectorAll('label')).find((l) => l.textContent!.includes('Conserver la hauteur'))!.querySelector('input') as HTMLInputElement;
  const resetBtn = () => el.querySelector('button[aria-label="Revenir à la vitesse normale"]') as HTMLButtonElement;
  const cards = () => Array.from(el.querySelectorAll('button.ambience')) as HTMLButtonElement[];
  const card = (label: string) => cards().find((b) => b.querySelector('.title')!.textContent!.trim() === label)!;
  const live = () => el.querySelector('[aria-live="polite"]') as HTMLElement;
  const key = async (k: string) => {
    knob().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    await render();
  };

  beforeEach(async () => {
    localStorage.clear();
    restore = installFakeAudioContext();
    vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    confirmSpy = vi.fn(() => true);
    vi.stubGlobal('confirm', confirmSpy);
    TestBed.configureTestingModule({ imports: [PlaybackControlsComponent], providers: [provideHttpClient()] });
    player = TestBed.inject(PlayerService);
    rack = TestBed.inject(EffectsRackService);
    eq = TestBed.inject(EqualizerService);
    engine = TestBed.inject(AudioEngineService);
    fixture = TestBed.createComponent(PlaybackControlsComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    restore();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('section titrée « Vitesse et ambiances »', () => {
    const section = el.querySelector('section') as HTMLElement;
    const h = el.querySelector('h2')!;
    expect(h.textContent!.trim()).toBe('Vitesse et ambiances');
    expect(section.getAttribute('aria-labelledby')).toBe(h.id);
  });

  describe('potentiomètre Vitesse', () => {
    it('role slider, bornes 0,5–1,5, valeur ×1 au départ', () => {
      const k = knob();
      expect(k).not.toBeNull();
      expect(k.getAttribute('aria-valuemin')).toBe('0.5');
      expect(k.getAttribute('aria-valuemax')).toBe('1.5');
      expect(k.getAttribute('aria-valuenow')).toBe('1');
      expect(k.getAttribute('aria-valuetext')).toBe('×1');
    });

    it('suit une vitesse modifiée ailleurs (aria-valuetext « ×0,85 »)', async () => {
      player.setPlaybackRate(0.85);
      await render();
      expect(knob().getAttribute('aria-valuenow')).toBe('0.85');
      expect(knob().getAttribute('aria-valuetext')).toBe('×0,85');
      expect(el.textContent).toContain('×0,85');
    });

    it('clavier relié à setPlaybackRate (pas de 0,05, valeurs exactes)', async () => {
      const spy = vi.spyOn(player, 'setPlaybackRate');
      await key('ArrowUp');
      expect(spy).toHaveBeenLastCalledWith(1.05);
      expect(player.playbackRate()).toBe(1.05);
      expect(engine.decks[0].playbackRate).toBe(1.05);
      player.setPlaybackRate(0.85);
      await render();
      await key('ArrowDown');
      expect(player.playbackRate()).toBe(0.8);
      expect(knob().getAttribute('aria-valuetext')).toBe('×0,8');
      await key('Home');
      expect(player.playbackRate()).toBe(0.5);
      await key('End');
      expect(player.playbackRate()).toBe(1.5);
      await key('PageDown');
      expect(player.playbackRate()).toBe(1);
    });

    it('double-clic → retour à ×1', async () => {
      player.setPlaybackRate(1.3);
      await render();
      knob().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await render();
      expect(player.playbackRate()).toBe(1);
    });
  });

  describe('F15 : potentiomètre Fondu enchaîné', () => {
    const fade = () => el.querySelector('[role="slider"][aria-label="Fondu enchaîné"]') as HTMLElement;
    const fadeKey = async (k: string) => {
      fade().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      await render();
    };

    it('role slider, bornes 0–12, « Désactivé » à 0, avec l’aide', () => {
      const k = fade();
      expect(k).not.toBeNull();
      expect(k.getAttribute('aria-valuemin')).toBe('0');
      expect(k.getAttribute('aria-valuemax')).toBe('12');
      expect(k.getAttribute('aria-valuenow')).toBe('0');
      expect(k.getAttribute('aria-valuetext')).toBe('Désactivé');
      expect(el.textContent).toContain('Les morceaux se chevauchent en fin de piste.');
    });

    it('suit setCrossfade : « 4 s », « 4,5 s »', async () => {
      player.setCrossfade(4);
      await render();
      expect(fade().getAttribute('aria-valuenow')).toBe('4');
      expect(fade().getAttribute('aria-valuetext')).toBe('4 s');
      player.setCrossfade(4.5);
      await render();
      expect(fade().getAttribute('aria-valuetext')).toBe('4,5 s');
      expect(el.textContent).toContain('4,5 s');
    });

    it('clavier relié à setCrossfade (pas de 0,5), double-clic → Désactivé', async () => {
      const spy = vi.spyOn(player, 'setCrossfade');
      await fadeKey('ArrowUp');
      expect(spy).toHaveBeenLastCalledWith(0.5);
      expect(player.crossfade()).toBe(0.5);
      await fadeKey('End');
      expect(player.crossfade()).toBe(12);
      expect(fade().getAttribute('aria-valuetext')).toBe('12 s');
      await fadeKey('PageDown');
      expect(player.crossfade()).toBe(7);
      expect(localStorage.getItem('gpc_crossfade')).toBe('7');
      fade().dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      await render();
      expect(player.crossfade()).toBe(0);
      expect(fade().getAttribute('aria-valuetext')).toBe('Désactivé');
    });

    it('n’affecte pas le potentiomètre Vitesse', async () => {
      await fadeKey('ArrowUp');
      expect(player.playbackRate()).toBe(1);
      expect(knob().getAttribute('aria-valuetext')).toBe('×1');
    });
  });

  describe('Conserver la hauteur', () => {
    it('case cochée par défaut, décochée → setPreservePitch(false)', async () => {
      const box = pitch();
      expect(box.type).toBe('checkbox');
      expect(box.checked).toBe(true);
      box.checked = false;
      box.dispatchEvent(new Event('change'));
      await render();
      expect(player.preservePitch()).toBe(false);
      expect(engine.decks[0].preservesPitch).toBe(false);
    });

    it('suit un changement fait ailleurs', async () => {
      player.setPreservePitch(false);
      await render();
      expect(pitch().checked).toBe(false);
    });
  });

  describe('Revenir à la vitesse normale', () => {
    it('désactivé à ×1, actif sinon ; clic → ×1', async () => {
      expect(resetBtn()).not.toBeNull();
      expect(resetBtn().disabled).toBe(true);
      player.setPlaybackRate(0.85);
      await render();
      expect(resetBtn().disabled).toBe(false);
      resetBtn().click();
      await render();
      expect(player.playbackRate()).toBe(1);
      expect(resetBtn().disabled).toBe(true);
    });
  });

  describe('ambiances', () => {
    it('une carte par preset, avec titre et description', () => {
      expect(cards()).toHaveLength(AMBIENCE_PRESETS.length);
      AMBIENCE_PRESETS.forEach((p, i) => {
        expect(cards()[i].querySelector('.title')!.textContent!.trim()).toBe(p.label);
        expect(cards()[i].querySelector('.desc')!.textContent!.trim()).toBe(p.description);
        expect(cards()[i].type).toBe('button');
      });
    });

    it('pédalier vide : appliquée sans confirmation, annonce aria-live', async () => {
      card('Nightcore').click();
      await render();
      expect(confirmSpy).not.toHaveBeenCalled();
      expect(player.playbackRate()).toBe(1.25);
      expect(player.preservePitch()).toBe(false);
      expect(rack.slots().map((s) => s.kind)).toEqual(['compressor']);
      expect(live().textContent!.trim()).toBe('Ambiance « Nightcore » appliquée');
    });

    it('le potentiomètre, la case et le bouton suivent l\'ambiance appliquée', async () => {
      card('Slowed + Reverb').click();
      await render();
      expect(knob().getAttribute('aria-valuetext')).toBe('×0,85');
      expect(pitch().checked).toBe(false);
      expect(resetBtn().disabled).toBe(false);
    });

    it('plusieurs pédales : confirmation au pluriel ; acceptée → appliquée', async () => {
      rack.add('delay');
      rack.add('flanger');
      card('Lo-fi').click();
      await render();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      const msg = confirmSpy.mock.calls[0][0] as string;
      expect(msg).toContain('les 2 pédales actuelles');
      expect(msg).toContain('« Lo-fi »');
      expect(rack.slots().map((s) => s.kind)).toEqual(['distortion', 'chorus', 'bitcrusher']);
      expect(player.playbackRate()).toBe(0.95);
      expect(live().textContent).toContain('Ambiance « Lo-fi » appliquée');
    });

    it('une seule pédale : texte au singulier', async () => {
      rack.add('delay');
      card('Concert').click();
      await render();
      const msg = confirmSpy.mock.calls[0][0] as string;
      expect(msg).toContain('la pédale actuelle');
      expect(msg).not.toMatch(/pédales/);
    });

    it('annulation : rien n\'est appliqué (vitesse, hauteur, égaliseur, pédalier, annonce)', async () => {
      rack.add('delay');
      eq.setEnabled(false);
      const slots = rack.slots();
      const gains = eq.gains();
      confirmSpy.mockReturnValue(false);
      const setItem = vi.spyOn(localStorage, 'setItem');
      card('Slowed + Reverb').click();
      await render();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(player.playbackRate()).toBe(1);
      expect(player.preservePitch()).toBe(true);
      expect(eq.gains()).toBe(gains);
      expect(eq.enabled()).toBe(false);
      expect(rack.slots()).toBe(slots);
      expect(setItem).not.toHaveBeenCalled();
      expect(live().textContent!.trim()).toBe('');
      setItem.mockRestore();
    });

    it('« Aucune » avec des pédales : confirmation puis tout est neutralisé', async () => {
      player.setPlaybackRate(1.4);
      rack.add('delay');
      card('Aucune').click();
      await render();
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(player.playbackRate()).toBe(1);
      expect(rack.slots()).toEqual([]);
    });
  });
});
