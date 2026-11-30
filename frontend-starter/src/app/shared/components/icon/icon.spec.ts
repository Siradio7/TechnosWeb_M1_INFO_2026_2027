import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { IconComponent } from './icon';
import { ICON_PATHS, IconName } from './icon-paths';

@Component({
  imports: [IconComponent],
  template: `<app-icon [name]="name()" [size]="size()" [label]="label()" />`,
})
class HostComponent {
  readonly name = signal<IconName>('play');
  readonly size = signal(20);
  readonly label = signal<string | null>(null);
}

@Component({
  imports: [IconComponent],
  template: `<app-icon name="search" />`,
})
class DefaultHostComponent {}

const REQUIRED: IconName[] = [
  'library', 'studio', 'playlist', 'user', 'logout', 'play', 'pause', 'previous', 'next',
  'shuffle', 'repeat', 'repeat-one', 'volume', 'volume-mute', 'plus', 'more', 'close', 'search',
  'trash', 'queue-add', 'chevron-down', 'chevron-up', 'upload', 'wave', 'grip', 'arrow-up',
  'arrow-down', 'keyboard',
];
const FILLED: IconName[] = ['play', 'pause', 'previous', 'next'];

describe('IconComponent (UI1)', () => {
  let fixture: ComponentFixture<HostComponent>;
  let host: HostComponent;
  const svg = () => fixture.nativeElement.querySelector('app-icon svg') as SVGSVGElement;
  const path = () => svg().querySelector('path') as SVGPathElement;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [HostComponent, DefaultHostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    host = fixture.componentInstance;
    await render();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('rend un <svg> 24×24 (viewBox) contenant un tracé', () => {
    expect(svg()).not.toBeNull();
    expect(svg().getAttribute('viewBox')).toBe('0 0 24 24');
    expect(path().getAttribute('d')).toBe(ICON_PATHS.play.d);
  });

  it('taille par défaut 20 appliquée en width/height', () => {
    const f = TestBed.createComponent(DefaultHostComponent);
    f.detectChanges();
    const s = f.nativeElement.querySelector('svg') as SVGSVGElement;
    expect(s.getAttribute('width')).toBe('20');
    expect(s.getAttribute('height')).toBe('20');
  });

  it('applique la taille demandée et la met à jour dynamiquement', async () => {
    host.size.set(32);
    await render();
    expect(svg().getAttribute('width')).toBe('32');
    expect(svg().getAttribute('height')).toBe('32');
  });

  it('sans label : décorative (aria-hidden="true", focusable="false", sans role ni aria-label)', () => {
    host.label.set(null);
    fixture.detectChanges();
    expect(svg().getAttribute('aria-hidden')).toBe('true');
    expect(svg().getAttribute('focusable')).toBe('false');
    expect(svg().hasAttribute('role')).toBe(false);
    expect(svg().hasAttribute('aria-label')).toBe(false);
  });

  it('avec label : role="img" + aria-label, non masquée', async () => {
    host.label.set('Lecture');
    await render();
    expect(svg().getAttribute('role')).toBe('img');
    expect(svg().getAttribute('aria-label')).toBe('Lecture');
    expect(svg().hasAttribute('aria-hidden')).toBe(false);
    expect(svg().hasAttribute('focusable')).toBe(false);
    host.label.set(null);
    await render();
    expect(svg().getAttribute('aria-hidden')).toBe('true');
    expect(svg().hasAttribute('aria-label')).toBe(false);
  });

  it('icônes pleines : fill=currentColor, stroke=none', async () => {
    for (const n of FILLED) {
      host.name.set(n);
      await render();
      expect(svg().getAttribute('fill'), n).toBe('currentColor');
      expect(svg().getAttribute('stroke'), n).toBe('none');
    }
  });

  it('icônes au trait : stroke=currentColor, fill=none', async () => {
    for (const n of REQUIRED.filter((x) => !FILLED.includes(x))) {
      host.name.set(n);
      await render();
      expect(svg().getAttribute('stroke'), n).toBe('currentColor');
      expect(svg().getAttribute('fill'), n).toBe('none');
    }
  });

  it('ICON_PATHS contient toutes les icônes requises avec un tracé non vide', () => {
    for (const n of REQUIRED) {
      expect(ICON_PATHS[n], n).toBeDefined();
      expect(ICON_PATHS[n].d.trim().length, n).toBeGreaterThan(0);
    }
  });

  it('les icônes pleines sont exactement play, pause, previous, next', () => {
    const filled = (Object.keys(ICON_PATHS) as IconName[]).filter((n) => ICON_PATHS[n].filled).sort();
    expect(filled).toEqual([...FILLED].sort());
  });

  it('chaque icône de ICON_PATHS rend un tracé correspondant (changement dynamique de name)', async () => {
    for (const n of Object.keys(ICON_PATHS) as IconName[]) {
      host.name.set(n);
      await render();
      expect(svg().querySelectorAll('path').length, n).toBe(1);
      expect(path().getAttribute('d'), n).toBe(ICON_PATHS[n].d);
      expect(path().getAttribute('d')!.trim(), n).toMatch(/^[Mm]/);
    }
  });
});
