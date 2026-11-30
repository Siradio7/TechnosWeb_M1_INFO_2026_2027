import { describe, it, expect } from 'vitest';
import * as S from './milkdrop-shaders';
import { COMPOSITE_FRAG, FULLSCREEN_VERT, WARP_FRAG, WAVE_FRAG, WAVE_VERT } from './milkdrop-shaders';

const ALL = { FULLSCREEN_VERT, WARP_FRAG, WAVE_VERT, WAVE_FRAG, COMPOSITE_FRAG };
const FRAGS = { WARP_FRAG, WAVE_FRAG, COMPOSITE_FRAG };
const uniformsOf = (src: string): string[] => [...src.matchAll(/uniform\s+\w+\s+(\w+)\s*;/g)].map((m) => m[1]);

describe('shaders MilkDrop', () => {
  it('exporte 5 sources', () => {
    expect(Object.keys(S).sort()).toEqual(Object.keys(ALL).sort());
  });

  it.each(Object.entries(ALL))('%s : « #version 300 es » en toute première ligne', (_n, src) => {
    expect(src.split('\n')[0]).toBe('#version 300 es');
  });

  it.each(Object.entries(FRAGS))('%s : déclare une précision float et une sortie', (_n, src) => {
    expect(src).toMatch(/precision\s+(lowp|mediump|highp)\s+float\s*;/);
    expect(src).toMatch(/\bout\s+vec4\s+\w+\s*;/);
    expect(src).not.toMatch(/gl_FragColor/);
  });

  it.each(Object.entries(ALL))('%s : contient main() et pas de syntaxe GLSL 1.00 (attribute/varying)', (_n, src) => {
    expect(src).toMatch(/void\s+main\s*\(\s*\)/);
    expect(src).not.toMatch(/\b(attribute|varying)\b/);
    expect(src).not.toMatch(/texture2D\s*\(/);
  });

  it('uniforms du renderer présents dans les sources', () => {
    const warp = uniformsOf(WARP_FRAG);
    for (const u of ['uPrev', 'uTime', 'uAspect', 'uZoom', 'uRot', 'uWarpAmount', 'uWarpSpeed', 'uDecay', 'uHue', 'uSat', 'uKaleido', 'uTreb']) {
      expect(warp).toContain(u);
    }
    const wave = [...uniformsOf(WAVE_VERT), ...uniformsOf(WAVE_FRAG)];
    for (const u of ['uCount', 'uMode', 'uScale', 'uAspect', 'uOffset', 'uTime', 'uColor']) expect(wave).toContain(u);
    const comp = uniformsOf(COMPOSITE_FRAG);
    for (const u of ['uTex', 'uFlash']) expect(comp).toContain(u);
  });

  it('attribut aSample déclaré dans le vertex shader de l’onde', () => {
    expect(WAVE_VERT).toMatch(/\bin\s+float\s+aSample\s*;/);
  });

  it('varyings cohérents : vUv sortie du vertex plein écran, entrée des fragments warp et composition', () => {
    expect(FULLSCREEN_VERT).toMatch(/\bout\s+vec2\s+vUv\s*;/);
    expect(WARP_FRAG).toMatch(/\bin\s+vec2\s+vUv\s*;/);
    expect(COMPOSITE_FRAG).toMatch(/\bin\s+vec2\s+vUv\s*;/);
  });

  it('sorties bornées par clamp (warp et composition)', () => {
    expect(WARP_FRAG).toMatch(/clamp\(c,\s*0\.0,\s*1\.0\)/);
    expect(COMPOSITE_FRAG).toMatch(/clamp\(c,\s*0\.0,\s*1\.0\)/);
  });
});
