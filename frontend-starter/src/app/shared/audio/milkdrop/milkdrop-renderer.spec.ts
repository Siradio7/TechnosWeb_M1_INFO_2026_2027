import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MilkdropRenderer, MilkdropFrame } from './milkdrop-renderer';
import { MILKDROP_PRESETS } from './presets';
import { WARP_FRAG } from './milkdrop-shaders';
import { FakeGL2 } from '../../testing/fake-webgl2';

const frame = (over: Partial<MilkdropFrame> = {}): MilkdropFrame => ({
  preset: MILKDROP_PRESETS[0],
  bands: { bass: 0.5, mid: 0.5, treb: 0.5 },
  beatPulse: 0,
  wave: new Uint8Array(2048).fill(128),
  timeSec: 1,
  ...over,
});

describe('MilkdropRenderer', () => {
  let gl: FakeGL2;
  let canvas: HTMLCanvasElement;
  let getContext: ReturnType<typeof vi.fn>;

  const make = () => new MilkdropRenderer(canvas);

  beforeEach(() => {
    gl = new FakeGL2();
    canvas = document.createElement('canvas');
    canvas.width = 300;
    canvas.height = 150;
    getContext = vi.fn((type: string) => (type === 'webgl2' ? gl : null));
    (canvas as unknown as { getContext: unknown }).getContext = getContext;
    vi.stubGlobal('WebGL2RenderingContext', class {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('isSupported', () => {
    it('faux sans contexte webgl2 (happy-dom)', () => {
      vi.unstubAllGlobals();
      expect(MilkdropRenderer.isSupported(document.createElement('canvas'))).toBe(false);
    });

    it('faux si getContext renvoie null ou lève', () => {
      getContext.mockReturnValue(null);
      expect(MilkdropRenderer.isSupported(canvas)).toBe(false);
      getContext.mockImplementation(() => {
        throw new Error('boom');
      });
      expect(MilkdropRenderer.isSupported(canvas)).toBe(false);
    });

    it('vrai avec un contexte webgl2', () => {
      expect(MilkdropRenderer.isSupported(canvas)).toBe(true);
      expect(getContext).toHaveBeenCalledWith('webgl2');
    });
  });

  describe('construction', () => {
    it('lève une erreur claire sans webgl2', () => {
      getContext.mockReturnValue(null);
      expect(() => make()).toThrow(/WebGL2 indisponible/);
    });

    it('3 programmes, 2 textures + 2 framebuffers à la taille du canevas, VAO et tampon d’onde', () => {
      make();
      expect(gl.liveOf('program').length).toBe(3);
      expect(gl.liveOf('texture').length).toBe(2);
      expect(gl.liveOf('framebuffer').length).toBe(2);
      expect(gl.liveOf('vao').length).toBe(2);
      expect(gl.liveOf('buffer').length).toBe(1);
      const tex = gl.callsNamed('texImage2D');
      expect(tex.length).toBe(2);
      for (const c of tex) {
        expect(c.args[3]).toBe(300);
        expect(c.args[4]).toBe(150);
      }
      expect(gl.callsNamed('framebufferTexture2D').length).toBe(2);
      // Les shaders sont libérés après la liaison.
      expect(gl.liveOf('shader').length).toBe(0);
    });

    it('les tampons sont effacés à noir', () => {
      make();
      const fbos = gl.liveOf('framebuffer');
      const cleared = gl.callsNamed('clear').map((c) => c.args[1]);
      for (const f of fbos) expect(cleared).toContain(f);
      expect(cleared).toContain(null);
      expect(gl.callsNamed('clearColor')[0].args).toEqual([0, 0, 0, 1]);
    });

    it('canevas de taille 0 → textures 1×1', () => {
      canvas.width = 0;
      canvas.height = 0;
      make();
      const tex = gl.callsNamed('texImage2D');
      expect(tex[0].args[3]).toBe(1);
      expect(tex[0].args[4]).toBe(1);
    });

    it('erreur de compilation de shader remontée avec le journal', () => {
      gl.failCompileOn = WARP_FRAG;
      expect(() => make()).toThrow(/Échec de compilation du shader : ERROR: 0:12: 'foo' : undeclared identifier/);
    });

    it('erreur de liaison remontée avec le journal', () => {
      gl.failLink = true;
      expect(() => make()).toThrow(/Échec de liaison du programme : link failed/);
    });

    it('échec de compilation : aucun shader ni programme laissé en vie', () => {
      gl.failCompileOn = WARP_FRAG;
      expect(() => make()).toThrow();
      expect(gl.liveOf('shader')).toEqual([]);
      expect(gl.liveOf('program')).toEqual([]);
    });
  });

  describe('resize', () => {
    it('recrée les textures à la bonne taille et supprime les anciennes', () => {
      const r = make();
      const old = [...gl.liveOf('texture'), ...gl.liveOf('framebuffer')];
      gl.calls = [];
      r.resize(640.4, 359.6);
      expect(canvas.width).toBe(640);
      expect(canvas.height).toBe(360);
      const tex = gl.callsNamed('texImage2D');
      expect(tex.length).toBe(2);
      expect(tex[0].args.slice(3, 5)).toEqual([640, 360]);
      for (const o of old) expect(gl.live.has(o)).toBe(false);
      expect(gl.liveOf('texture').length).toBe(2);
      expect(gl.liveOf('framebuffer').length).toBe(2);
      expect(gl.callsNamed('viewport').at(-1)!.args).toEqual([0, 0, 640, 360]);
    });

    it('taille nulle ou négative → 1×1', () => {
      const r = make();
      r.resize(0, -5);
      expect(canvas.width).toBe(1);
      expect(canvas.height).toBe(1);
    });

    it('plusieurs resize : pas d’accumulation de textures', () => {
      const r = make();
      for (let i = 1; i <= 10; i++) r.resize(100 * i, 50 * i);
      expect(gl.liveOf('texture').length).toBe(2);
      expect(gl.liveOf('framebuffer').length).toBe(2);
    });
  });

  describe('render', () => {
    it('passes dans l’ordre : warp → framebuffer, onde → même framebuffer, composition → écran', () => {
      const r = make();
      const [fb0] = gl.liveOf('framebuffer');
      gl.calls = [];
      r.render(frame());
      const draws = gl.callsNamed('drawArrays');
      // 1 triangle de warp, 5 bandes d'onde (épaississement), 1 triangle de composition.
      expect(draws.length).toBe(7);
      expect(draws[0].args.slice(0, 3)).toEqual([gl.TRIANGLES, 0, 3]);
      expect(draws[0].args[3]).toBe(fb0);
      for (const d of draws.slice(1, 6)) {
        expect(d.args[0]).toBe(gl.LINE_STRIP);
        expect(d.args[2]).toBe(512);
        expect(d.args[3]).toBe(fb0);
      }
      expect(draws[6].args.slice(0, 3)).toEqual([gl.TRIANGLES, 0, 3]);
      expect(draws[6].args[3]).toBeNull();
      const progs = gl.callsNamed('useProgram').map((c) => c.args[0]);
      expect(new Set(progs).size).toBe(3);
    });

    it('échange les tampons à chaque image (ping-pong)', () => {
      const r = make();
      const [fb0, fb1] = gl.liveOf('framebuffer');
      const [tex0, tex1] = gl.liveOf('texture');
      const warpTarget = () => gl.callsNamed('drawArrays')[0].args[3];
      const sampled = () => gl.callsNamed('bindTexture').find((c) => c.args[1] !== null)!.args[1];
      gl.calls = [];
      r.render(frame());
      expect(warpTarget()).toBe(fb0);
      expect(sampled()).toBe(tex1);
      gl.calls = [];
      r.render(frame());
      expect(warpTarget()).toBe(fb1);
      expect(sampled()).toBe(tex0);
      gl.calls = [];
      r.render(frame());
      expect(warpTarget()).toBe(fb0);
    });

    it('uniforms : aucun NaN/Infinity, même avec une onde vide', () => {
      const r = make();
      gl.calls = [];
      r.render(frame({ wave: new Uint8Array(0), beatPulse: 1 }));
      const values = gl.callsNamed('uniform').flatMap((c) => c.args.slice(1) as number[]);
      expect(values.length).toBeGreaterThan(15);
      for (const v of values) expect(Number.isFinite(v)).toBe(true);
      const sent = gl.callsNamed('bufferSubData')[0].args[2] as Float32Array;
      expect(sent.length).toBe(512);
      expect([...sent].every((v) => v === 0)).toBe(true);
    });

    it('uFlash = beatFlash × beatPulse (≥ 0), uDecay ≤ 0.995', () => {
      const r = make();
      const p = { ...MILKDROP_PRESETS[0], beatFlash: 0.2, decay: 0.999 };
      gl.calls = [];
      r.render(frame({ preset: p, beatPulse: 0.5 }));
      const u = (name: string) => gl.callsNamed('uniform').find((c) => c.args[0] === name)!.args[1] as number;
      expect(u('uFlash')).toBeCloseTo(0.1);
      expect(u('uDecay')).toBe(0.995);
      gl.calls = [];
      r.render(frame({ preset: p, beatPulse: -1 }));
      expect(u('uFlash')).toBe(0);
    });

    it('échantillons de l’onde normalisés dans [-1, 1]', () => {
      const r = make();
      const wave = new Uint8Array(1024).map((_, i) => (i % 2 ? 255 : 0));
      gl.calls = [];
      r.render(frame({ wave }));
      const sent = gl.callsNamed('bufferSubData')[0].args[2] as Float32Array;
      expect(Math.min(...sent)).toBe(-1);
      expect(Math.max(...sent)).toBeLessThanOrEqual(1);
    });

    it('couleur de l’onde dans [0,1] à tout instant', () => {
      const r = make();
      for (const t of [0, 1.7, 33, 1e5]) {
        gl.calls = [];
        r.render(frame({ timeSec: t }));
        const c = gl.callsNamed('uniform').find((x) => x.args[0] === 'uColor')!.args.slice(1) as number[];
        for (const v of c) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
      }
    });

    it('uniform de saturation : facteur chroma × decay ≤ 1 pour toutes les valeurs admises', () => {
      // Le shader multiplie la chrominance par uSat puis par uDecay à chaque image :
      // un produit > 1 fait saturer les couleurs de façon cumulative.
      const r = make();
      const p = { ...MILKDROP_PRESETS[0], saturation: 1.5, decay: 0.995 };
      gl.calls = [];
      r.render(frame({ preset: p }));
      const u = (name: string) => gl.callsNamed('uniform').find((c) => c.args[0] === name)!.args[1] as number;
      expect(u('uSat') * u('uDecay')).toBeLessThanOrEqual(1);
    });
  });

  describe('clear et dispose', () => {
    it('clear efface les deux tampons et l’écran', () => {
      const r = make();
      gl.calls = [];
      r.clear();
      const targets = gl.callsNamed('clear').map((c) => c.args[1]);
      expect(targets.length).toBe(3);
      expect(targets.at(-1)).toBeNull();
    });

    it('dispose supprime toutes les ressources et perd le contexte', () => {
      const r = make();
      r.resize(400, 200);
      r.render(frame());
      r.dispose();
      expect([...gl.live]).toEqual([]);
      expect(gl.loseContext).toHaveBeenCalledTimes(1);
    });

    it('après dispose : render/resize/clear/dispose sont sans effet', () => {
      const r = make();
      r.dispose();
      gl.calls = [];
      r.render(frame());
      r.resize(10, 10);
      r.clear();
      r.dispose();
      expect(gl.calls).toEqual([]);
      expect(gl.loseContext).toHaveBeenCalledTimes(1);
    });
  });
});
