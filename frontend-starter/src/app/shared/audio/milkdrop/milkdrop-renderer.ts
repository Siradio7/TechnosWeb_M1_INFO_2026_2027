import { AudioBands } from './audio-features';
import { MilkdropPreset } from './milkdrop-preset';
import { COMPOSITE_FRAG, FULLSCREEN_VERT, WARP_FRAG, WAVE_FRAG, WAVE_VERT } from './milkdrop-shaders';

/** Nombre d'échantillons de la forme d'onde. */
const WAVE_SAMPLES = 512;

/** Paramètres d'une image. */
export interface MilkdropFrame {
  preset: MilkdropPreset;
  bands: AudioBands;
  beatPulse: number;
  wave: Uint8Array;
  timeSec: number;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

/** Moteur WebGL2 de rétroaction d'image (ping-pong de deux framebuffers). */
export class MilkdropRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly warpProg: WebGLProgram;
  private readonly waveProg: WebGLProgram;
  private readonly compProg: WebGLProgram;
  private readonly warpU: Uniforms;
  private readonly waveU: Uniforms;
  private readonly compU: Uniforms;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly waveVao: WebGLVertexArrayObject;
  private readonly waveBuf: WebGLBuffer;
  private readonly waveData = new Float32Array(WAVE_SAMPLES);
  private targets: Target[] = [];
  private current = 0;
  private width = 1;
  private height = 1;
  private disposed = false;

  /** Indique si WebGL2 semble disponible (sans planter). */
  static isSupported(canvas: HTMLCanvasElement): boolean {
    try {
      return typeof WebGL2RenderingContext !== 'undefined' && !!canvas.getContext('webgl2');
    } catch {
      return false;
    }
  }

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: false });
    if (!gl) throw new Error('WebGL2 indisponible : impossible de créer le contexte.');
    this.gl = gl;
    // Si un programme échoue, ceux déjà créés sont supprimés avant de remonter l'erreur.
    const built: WebGLProgram[] = [];
    try {
      for (const [vs, fs] of [[FULLSCREEN_VERT, WARP_FRAG], [WAVE_VERT, WAVE_FRAG], [FULLSCREEN_VERT, COMPOSITE_FRAG]]) {
        built.push(this.program(vs, fs));
      }
    } catch (err) {
      for (const p of built) gl.deleteProgram(p);
      throw err;
    }
    [this.warpProg, this.waveProg, this.compProg] = built;
    this.warpU = this.uniforms(this.warpProg, ['uPrev', 'uTime', 'uAspect', 'uZoom', 'uRot', 'uWarpAmount', 'uWarpSpeed', 'uDecay', 'uHue', 'uSat', 'uKaleido', 'uTreb']);
    this.waveU = this.uniforms(this.waveProg, ['uCount', 'uMode', 'uScale', 'uAspect', 'uOffset', 'uTime', 'uColor']);
    this.compU = this.uniforms(this.compProg, ['uTex', 'uFlash']);

    this.emptyVao = this.must(gl.createVertexArray(), 'VAO');
    this.waveVao = this.must(gl.createVertexArray(), 'VAO');
    this.waveBuf = this.must(gl.createBuffer(), 'tampon');
    gl.bindVertexArray(this.waveVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waveBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.waveData.byteLength, gl.DYNAMIC_DRAW);
    const loc = gl.getAttribLocation(this.waveProg, 'aSample');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 1, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.resize(canvas.width || 1, canvas.height || 1);
  }

  /** Recrée les textures/framebuffers à la nouvelle taille. */
  resize(width: number, height: number): void {
    if (this.disposed) return;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    this.canvas.width = w;
    this.canvas.height = h;
    this.width = w;
    this.height = h;
    this.deleteTargets();
    const gl = this.gl;
    for (let i = 0; i < 2; i++) {
      const tex = this.must(gl.createTexture(), 'texture');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
      const fbo = this.must(gl.createFramebuffer(), 'framebuffer');
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      this.targets.push({ tex, fbo });
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.clear();
  }

  /** Remet les deux tampons (et l'écran) à noir. */
  clear(): void {
    if (this.disposed) return;
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 1);
    for (const t of this.targets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Dessine une image complète (warp → onde → composition) puis échange les tampons. */
  render(params: MilkdropFrame): void {
    if (this.disposed || this.targets.length < 2) return;
    const gl = this.gl;
    const { preset, bands, timeSec } = params;
    const prev = this.targets[1 - this.current];
    const cur = this.targets[this.current];
    const aspect = this.width / this.height;
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.BLEND);

    // Passe 1 : warp.
    gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fbo);
    gl.useProgram(this.warpProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, prev.tex);
    const u = this.warpU;
    gl.uniform1i(u['uPrev'], 0);
    gl.uniform1f(u['uTime'], timeSec);
    gl.uniform1f(u['uAspect'], aspect);
    gl.uniform1f(u['uZoom'], preset.zoom + bands.bass * preset.bassZoom);
    gl.uniform1f(u['uRot'], preset.rotation * (1 + 0.5 * bands.mid));
    gl.uniform1f(u['uWarpAmount'], preset.warpAmount);
    gl.uniform1f(u['uWarpSpeed'], preset.warpSpeed);
    gl.uniform1f(u['uDecay'], Math.min(0.995, preset.decay));
    gl.uniform1f(u['uHue'], preset.hueSpeed * 0.1);
    // Facteur de chrominance × decay toujours ≤ 1 : les couleurs ne peuvent pas s'emballer d'image en image.
    const decay = Math.min(0.995, preset.decay);
    gl.uniform1f(u['uSat'], Math.min(0.98 + 0.02 * preset.saturation, 1 / decay));
    gl.uniform1f(u['uKaleido'], preset.kaleidoSegments);
    gl.uniform1f(u['uTreb'], bands.treb);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Passe 2 : forme d'onde.
    const wave = params.wave;
    const n = wave.length;
    for (let i = 0; i < WAVE_SAMPLES; i++) {
      const v = n > 0 ? wave[Math.floor((i * n) / WAVE_SAMPLES)] : 128;
      this.waveData[i] = (v - 128) / 128;
    }
    gl.useProgram(this.waveProg);
    gl.bindVertexArray(this.waveVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.waveBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.waveData);
    const w = this.waveU;
    gl.uniform1f(w['uCount'], WAVE_SAMPLES);
    gl.uniform1i(w['uMode'], preset.waveMode);
    gl.uniform1f(w['uScale'], preset.waveScale);
    gl.uniform1f(w['uAspect'], aspect);
    gl.uniform1f(w['uTime'], timeSec);
    const [r, g, b] = waveColor(timeSec, preset.hueSpeed);
    gl.uniform3f(w['uColor'], r, g, b);
    const px = 2 / this.width;
    const py = 2 / this.height;
    const offsets: readonly (readonly [number, number])[] = [[0, 0], [px, 0], [0, py], [-px, 0], [0, -py]];
    for (const [ox, oy] of offsets) {
      gl.uniform2f(w['uOffset'], ox, oy);
      gl.drawArrays(gl.LINE_STRIP, 0, WAVE_SAMPLES);
    }

    // Passe 3 : composition à l'écran.
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.compProg);
    gl.bindTexture(gl.TEXTURE_2D, cur.tex);
    gl.uniform1i(this.compU['uTex'], 0);
    gl.uniform1f(this.compU['uFlash'], Math.max(0, preset.beatFlash * params.beatPulse));
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);

    this.current = 1 - this.current;
  }

  /** Libère toutes les ressources GPU et perd le contexte. */
  dispose(): void {
    if (this.disposed) return;
    const gl = this.gl;
    this.deleteTargets();
    gl.deleteProgram(this.warpProg);
    gl.deleteProgram(this.waveProg);
    gl.deleteProgram(this.compProg);
    gl.deleteBuffer(this.waveBuf);
    gl.deleteVertexArray(this.waveVao);
    gl.deleteVertexArray(this.emptyVao);
    this.disposed = true;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  private deleteTargets(): void {
    for (const t of this.targets) {
      this.gl.deleteFramebuffer(t.fbo);
      this.gl.deleteTexture(t.tex);
    }
    this.targets = [];
    this.current = 0;
  }

  private must<T>(v: T | null, what: string): T {
    if (v === null) throw new Error(`WebGL2 : création impossible (${what}).`);
    return v;
  }

  private uniforms(prog: WebGLProgram, names: readonly string[]): Uniforms {
    const out: Uniforms = {};
    for (const n of names) out[n] = this.gl.getUniformLocation(prog, n);
    return out;
  }

  private shader(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = this.must(gl.createShader(type), 'shader');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) ?? '';
      gl.deleteShader(sh);
      throw new Error(`Échec de compilation du shader : ${log}`);
    }
    return sh;
  }

  private program(vs: string, fs: string): WebGLProgram {
    const gl = this.gl;
    const v = this.shader(gl.VERTEX_SHADER, vs);
    let f: WebGLShader;
    try {
      f = this.shader(gl.FRAGMENT_SHADER, fs);
    } catch (err) {
      gl.deleteShader(v);
      throw err;
    }
    const p = this.must(gl.createProgram(), 'programme');
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p) ?? '';
      gl.deleteProgram(p);
      throw new Error(`Échec de liaison du programme : ${log}`);
    }
    return p;
  }
}

/** Couleur de l'onde : part de l'ambre (#F5A524, teinte ≈ 39°) et tourne avec le temps. */
function waveColor(timeSec: number, hueSpeed: number): [number, number, number] {
  const h = (((39 / 360 + timeSec * (0.02 + hueSpeed * 0.1)) % 1) + 1) % 1;
  const s = 0.85;
  const l = 0.55;
  const k = (n: number): number => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)];
}
