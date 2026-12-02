import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { Component } from '@angular/core';
import { provideRouter, Router } from '@angular/router';
import { TabBarComponent } from './tab-bar';

@Component({ template: '<p>page</p>' })
class DummyPageComponent {}

describe('TabBarComponent (UX2)', () => {
  let fixture: ComponentFixture<TabBarComponent>;
  let el: HTMLElement;
  let router: Router;
  const links = () => Array.from(el.querySelectorAll('nav a')) as HTMLAnchorElement[];
  const link = (label: string) => links().find((a) => a.textContent!.trim() === label)!;
  const render = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const go = async (url: string) => {
    await router.navigateByUrl(url);
    await render();
  };

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [TabBarComponent],
      providers: [
        provideRouter(['tracks', 'playlists', 'effects', 'profile', 'now-playing'].map((path) => ({ path, component: DummyPageComponent }))),
      ],
    });
    router = TestBed.inject(Router);
    fixture = TestBed.createComponent(TabBarComponent);
    el = fixture.nativeElement;
    await render();
  });

  afterEach(() => TestBed.resetTestingModule());

  it('un <nav> avec aria-label contenant une liste', () => {
    const nav = el.querySelector('nav')!;
    expect(nav).not.toBeNull();
    expect(nav.getAttribute('aria-label')?.trim()).toBeTruthy();
    expect(nav.querySelectorAll('ul > li').length).toBe(4);
  });

  it('4 liens dans l’ordre avec les bons href', () => {
    expect(links().map((a) => [a.textContent!.trim(), a.getAttribute('href')])).toEqual([
      ['Bibliothèque', '/tracks'],
      ['Playlists', '/playlists'],
      ['Studio', '/effects'],
      ['Profil', '/profile'],
    ]);
  });

  it('chaque lien : icône décorative (aria-hidden) et libellé visible comme nom accessible', () => {
    for (const a of links()) {
      const svg = a.querySelector('svg');
      expect(svg, a.textContent!).not.toBeNull();
      expect(svg!.getAttribute('aria-hidden')).toBe('true');
      expect(a.hasAttribute('aria-label')).toBe(false);
      expect(a.querySelector('span')!.textContent!.trim()).toBeTruthy();
    }
  });

  it('aria-current="page" et classe active uniquement sur l’onglet de la route courante (routeur réel)', async () => {
    const cases: [string, string][] = [
      ['/tracks', 'Bibliothèque'],
      ['/playlists', 'Playlists'],
      ['/effects', 'Studio'],
      ['/profile', 'Profil'],
    ];
    for (const [url, label] of cases) {
      await go(url);
      for (const a of links()) {
        const name = a.textContent!.trim();
        if (name === label) {
          expect(a.getAttribute('aria-current'), `${url} → ${name}`).toBe('page');
          expect(a.classList.contains('active')).toBe(true);
        } else {
          expect(a.hasAttribute('aria-current'), `${url} → ${name}`).toBe(false);
          expect(a.classList.contains('active')).toBe(false);
        }
      }
    }
  });

  it('aucun onglet actif sur /now-playing', async () => {
    await go('/now-playing');
    expect(links().some((a) => a.hasAttribute('aria-current'))).toBe(false);
  });

  it('cliquer un onglet navigue', async () => {
    link('Studio').click();
    await render();
    expect(router.url).toBe('/effects');
    expect(link('Studio').getAttribute('aria-current')).toBe('page');
  });
});
