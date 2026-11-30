import { vi } from 'vitest';

/** Appel enregistré sur le faux contexte. */
export interface Call {
  name: string;
  args: unknown[];
}

/** Ressource WebGL simulée. */
export class Res {
  constructor(
    readonly kind: string,
    readonly id: number,
  ) {}
}

/** Double minimal de WebGL2RenderingContext qui enregistre les appels. */
export class FakeGL2 {
  // Constantes (valeurs arbitraires mais distinctes).
  readonly VERTEX_SHADER = 0x8b31;
  readonly FRAGMENT_SHADER = 0x8b30;
  readonly COMPILE_STATUS = 0x8b81;
  readonly LINK_STATUS = 0x8b82;
  readonly ARRAY_BUFFER = 0x8892;
  readonly DYNAMIC_DRAW = 0x88e8;
  readonly FLOAT = 0x1406;
  readonly TEXTURE_2D = 0x0de1;
  readonly RGBA8 = 0x8058;
  readonly RGBA = 0x1908;
  readonly UNSIGNED_BYTE = 0x1401;
  readonly TEXTURE_MIN_FILTER = 0x2801;
  readonly TEXTURE_MAG_FILTER = 0x2800;
  readonly LINEAR = 0x2601;
  readonly TEXTURE_WRAP_S = 0x2802;
  readonly TEXTURE_WRAP_T = 0x2803;
  readonly MIRRORED_REPEAT = 0x8370;
  readonly FRAMEBUFFER = 0x8d40;
  readonly COLOR_ATTACHMENT0 = 0x8ce0;
  readonly COLOR_BUFFER_BIT = 0x4000;
  readonly BLEND = 0x0be2;
  readonly TEXTURE0 = 0x84c0;
  readonly TRIANGLES = 0x0004;
  readonly LINE_STRIP = 0x0003;

  calls: Call[] = [];
  live = new Set<Res>();
  created: Res[] = [];
  private nextId = 1;
  /** Source dont la compilation doit échouer (null = aucune). */
  failCompileOn: string | null = null;
  failLink = false;
  loseContext = vi.fn();
  /** Emplacements d'uniforms : nom → objet. */
  uniformLocs = new Map<string, { name: string }>();
  private sources = new Map<Res, string>();
  boundFbo: Res | null = null;

  private rec(name: string, args: unknown[]): void {
    this.calls.push({ name, args });
  }
  private make(kind: string): Res {
    const r = new Res(kind, this.nextId++);
    this.live.add(r);
    this.created.push(r);
    return r;
  }
  private del(kind: string, r: unknown): void {
    this.rec(`delete${kind}`, [r]);
    if (r) this.live.delete(r as Res);
  }
  callsNamed(name: string): Call[] {
    return this.calls.filter((c) => c.name === name);
  }
  liveOf(kind: string): Res[] {
    return [...this.live].filter((r) => r.kind === kind);
  }

  createShader(type: number) {
    this.rec('createShader', [type]);
    return this.make('shader');
  }
  shaderSource(sh: Res, src: string) {
    this.rec('shaderSource', [sh, src]);
    this.sources.set(sh, src);
  }
  compileShader(sh: Res) {
    this.rec('compileShader', [sh]);
  }
  getShaderParameter(sh: Res, _p: number) {
    return !(this.failCompileOn !== null && this.sources.get(sh) === this.failCompileOn);
  }
  getShaderInfoLog(_sh: Res) {
    return "ERROR: 0:12: 'foo' : undeclared identifier";
  }
  deleteShader(sh: Res) {
    this.del('Shader', sh);
  }
  createProgram() {
    this.rec('createProgram', []);
    return this.make('program');
  }
  attachShader(...a: unknown[]) {
    this.rec('attachShader', a);
  }
  linkProgram(...a: unknown[]) {
    this.rec('linkProgram', a);
  }
  getProgramParameter(_p: Res, _x: number) {
    return !this.failLink;
  }
  getProgramInfoLog() {
    return 'link failed: varying mismatch';
  }
  deleteProgram(p: Res) {
    this.del('Program', p);
  }
  getUniformLocation(_p: Res, name: string) {
    let loc = this.uniformLocs.get(name);
    if (!loc) this.uniformLocs.set(name, (loc = { name }));
    return loc;
  }
  getAttribLocation() {
    return 0;
  }
  createVertexArray() {
    this.rec('createVertexArray', []);
    return this.make('vao');
  }
  deleteVertexArray(v: Res) {
    this.del('VertexArray', v);
  }
  bindVertexArray(...a: unknown[]) {
    this.rec('bindVertexArray', a);
  }
  createBuffer() {
    this.rec('createBuffer', []);
    return this.make('buffer');
  }
  deleteBuffer(b: Res) {
    this.del('Buffer', b);
  }
  bindBuffer(...a: unknown[]) {
    this.rec('bindBuffer', a);
  }
  bufferData(...a: unknown[]) {
    this.rec('bufferData', a);
  }
  bufferSubData(...a: unknown[]) {
    this.rec('bufferSubData', a);
  }
  enableVertexAttribArray(...a: unknown[]) {
    this.rec('enableVertexAttribArray', a);
  }
  vertexAttribPointer(...a: unknown[]) {
    this.rec('vertexAttribPointer', a);
  }
  createTexture() {
    this.rec('createTexture', []);
    return this.make('texture');
  }
  deleteTexture(t: Res) {
    this.del('Texture', t);
  }
  bindTexture(...a: unknown[]) {
    this.rec('bindTexture', a);
  }
  texImage2D(...a: unknown[]) {
    this.rec('texImage2D', a);
  }
  texParameteri(...a: unknown[]) {
    this.rec('texParameteri', a);
  }
  activeTexture(...a: unknown[]) {
    this.rec('activeTexture', a);
  }
  createFramebuffer() {
    this.rec('createFramebuffer', []);
    return this.make('framebuffer');
  }
  deleteFramebuffer(f: Res) {
    this.del('Framebuffer', f);
  }
  bindFramebuffer(target: number, fbo: Res | null) {
    this.rec('bindFramebuffer', [target, fbo]);
    this.boundFbo = fbo;
  }
  framebufferTexture2D(...a: unknown[]) {
    this.rec('framebufferTexture2D', a);
  }
  clearColor(...a: unknown[]) {
    this.rec('clearColor', a);
  }
  clear(...a: unknown[]) {
    this.rec('clear', [...a, this.boundFbo]);
  }
  viewport(...a: unknown[]) {
    this.rec('viewport', a);
  }
  disable(...a: unknown[]) {
    this.rec('disable', a);
  }
  useProgram(...a: unknown[]) {
    this.rec('useProgram', a);
  }
  uniform1i(loc: { name: string } | null, v: number) {
    this.rec('uniform', [loc?.name, v]);
  }
  uniform1f(loc: { name: string } | null, v: number) {
    this.rec('uniform', [loc?.name, v]);
  }
  uniform2f(loc: { name: string } | null, a: number, b: number) {
    this.rec('uniform', [loc?.name, a, b]);
  }
  uniform3f(loc: { name: string } | null, a: number, b: number, c: number) {
    this.rec('uniform', [loc?.name, a, b, c]);
  }
  drawArrays(mode: number, first: number, count: number) {
    this.rec('drawArrays', [mode, first, count, this.boundFbo]);
  }
  getExtension(name: string) {
    return name === 'WEBGL_lose_context' ? { loseContext: this.loseContext } : null;
  }
}
