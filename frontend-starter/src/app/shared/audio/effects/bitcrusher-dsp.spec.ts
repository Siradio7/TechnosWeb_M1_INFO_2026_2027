import { describe, it, expect, vi } from 'vitest';
import { buildBitcrusherWorkletSource, crushBlock, quantize } from './bitcrusher-dsp';

type State = { hold: number; counter: number };
type Quantize = typeof quantize;
type CrushBlock = typeof crushBlock;

const fresh = (): State => ({ hold: 0, counter: 0 });
const ramp = (n: number, f = (i: number) => Math.sin(i * 0.137) * 0.9): Float32Array =>
  Float32Array.from({ length: n }, (_, i) => f(i));
const crush = (input: Float32Array, bits: number, ds: number, state = fresh(), q: Quantize = quantize): Float32Array => {
  const out = new Float32Array(input.length);
  crushBlock(input, out, bits, ds, state, q);
  return out;
};

/** Grille symétrique « mid-tread » : k / 2^(bits−1), k entier, dans [−1, 1] (0 est un niveau). */
const onGrid = (v: number, bits: number): boolean => {
  const half = Math.max(1, 2 ** (bits - 1));
  const k = v * half;
  return Math.abs(k - Math.round(k)) < 1e-9 && Math.abs(Math.round(k)) <= half;
};

describe('quantize', () => {
  it.each([1, 2, 3, 4, 8, 12, 16])('bits %i : résultat sur la grille symétrique k/2^(bits−1), dans [−1, 1]', (bits) => {
    for (let i = 0; i <= 400; i++) {
      const s = -1.2 + (2.4 * i) / 400;
      const q = quantize(s, bits);
      expect(q).toBeGreaterThanOrEqual(-1);
      expect(q).toBeLessThanOrEqual(1);
      expect(onGrid(q, bits), `s=${s} q=${q}`).toBe(true);
    }
  });

  it('bits 1 : trois niveaux −1, 0 et 1', () => {
    const values = new Set<number>();
    for (let i = 0; i <= 200; i++) values.add(quantize(-1 + i / 100, 1));
    expect([...values].sort((a, b) => a - b)).toEqual([-1, 0, 1]);
    expect(quantize(-0.3, 1)).toBe(0);
    expect(quantize(0.7, 1)).toBe(1);
  });

  it('bits 2 : cinq niveaux −1, −1/2, 0, 1/2, 1', () => {
    const values = new Set<number>();
    for (let i = 0; i <= 200; i++) values.add(quantize(-1 + i / 100, 2));
    const sorted = [...values].sort((a, b) => a - b);
    expect(sorted).toEqual([-1, -0.5, 0, 0.5, 1]);
  });

  it('erreur ≤ pas/2 pour toute entrée dans [−1, 1]', () => {
    for (const bits of [1, 3, 8, 16]) {
      const step = 2 / (2 ** bits - 1);
      for (let i = 0; i <= 1000; i++) {
        const s = -1 + i / 500;
        expect(Math.abs(quantize(s, bits) - s)).toBeLessThanOrEqual(step / 2 + 1e-12);
      }
    }
  });

  it('bits 16 ≈ identité', () => {
    for (const s of [-1, -0.7, -0.1234, 0, 0.001, 0.5, 0.99999, 1]) {
      expect(Math.abs(quantize(s, 16) - s)).toBeLessThanOrEqual(1 / 65535 + 1e-12);
    }
    expect(quantize(-1, 16)).toBe(-1);
    expect(quantize(1, 16)).toBe(1);
  });

  it('bits bornés à [1, 16] et arrondis', () => {
    for (const s of [-0.8, -0.2, 0.15, 0.6]) {
      expect(quantize(s, 0)).toBe(quantize(s, 1));
      expect(quantize(s, -5)).toBe(quantize(s, 1));
      expect(quantize(s, 40)).toBe(quantize(s, 16));
      expect(quantize(s, Infinity)).toBe(quantize(s, 16));
      expect(quantize(s, -Infinity)).toBe(quantize(s, 1));
      expect(quantize(s, 7.6)).toBe(quantize(s, 8));
    }
  });

  it('entrée bornée à [−1, 1]', () => {
    expect(quantize(5, 8)).toBe(1);
    expect(quantize(-5, 8)).toBe(-1);
    expect(quantize(Infinity, 8)).toBe(1);
    expect(quantize(-Infinity, 8)).toBe(-1);
  });

  it('NaN → 0 (échantillon ou bits)', () => {
    expect(quantize(NaN, 8)).toBe(0);
    expect(quantize(0.5, NaN)).toBe(0);
  });

  it('monotone (croissante au sens large)', () => {
    for (const bits of [1, 2, 5, 8, 16]) {
      let prev = -Infinity;
      for (let i = 0; i <= 2000; i++) {
        const q = quantize(-1.1 + (2.2 * i) / 2000, bits);
        expect(q).toBeGreaterThanOrEqual(prev);
        prev = q;
      }
    }
  });

  // Comportement documenté (grille sans niveau zéro, « mid-rise ») : le silence devient un décalage continu.
  it('le silence reste silencieux (0 est un niveau exact, jamais −0)', () => {
    for (let b = 1; b <= 16; b++) {
      expect(Object.is(quantize(0, b), 0)).toBe(true);
      expect(Object.is(quantize(-0, b), 0)).toBe(true);
    }
  });

  it('pas de division par zéro ni de valeur non finie', () => {
    for (const bits of [-1, 0, 0.4, 1, 16, 1e9]) {
      for (const s of [-1, 0, 1, 1e-30]) expect(Number.isFinite(quantize(s, bits))).toBe(true);
    }
  });
});

describe('crushBlock', () => {
  it('downsample 1 et bits 16 ≈ identité', () => {
    const input = ramp(512);
    const out = crush(input, 16, 1);
    for (let i = 0; i < input.length; i++) expect(Math.abs(out[i] - input[i])).toBeLessThanOrEqual(1 / 65535 + 1e-6);
  });

  it('sample-and-hold : un nouvel échantillon tous les `downsample`, quantifié et maintenu', () => {
    const input = ramp(40, (i) => (i - 20) / 20);
    const out = crush(input, 4, 4);
    for (let i = 0; i < input.length; i++) {
      const src = Math.floor(i / 4) * 4;
      expect(out[i]).toBeCloseTo(quantize(input[src], 4), 6);
    }
  });

  it('downsample borné à [1, 64] et arrondi', () => {
    const input = ramp(300);
    expect(crush(input, 8, 0)).toEqual(crush(input, 8, 1));
    expect(crush(input, 8, -3)).toEqual(crush(input, 8, 1));
    expect(crush(input, 8, 200)).toEqual(crush(input, 8, 64));
    expect(crush(input, 8, 3.4)).toEqual(crush(input, 8, 3));
    expect(crush(input, 8, 3.6)).toEqual(crush(input, 8, 4));
    expect(crush(input, 8, NaN)).toEqual(crush(input, 8, 1));
    // 64 : un seul nouvel échantillon sur les 64 premiers
    const out = crush(input, 8, 64);
    expect(new Set(Array.from(out.subarray(0, 64))).size).toBe(1);
    expect(out[64]).toBeCloseTo(quantize(input[64], 8), 6);
  });

  it.each([1, 2, 3, 5, 7, 64])('continuité entre blocs (downsample %i) : 256 d\'un coup = 2 blocs de 128', (ds) => {
    const input = ramp(256);
    const whole = crush(input, 6, ds);
    const state = fresh();
    const a = crush(input.subarray(0, 128), 6, ds, state);
    const b = crush(input.subarray(128), 6, ds, state);
    expect(Array.from(a).concat(Array.from(b))).toEqual(Array.from(whole));
  });

  it('continuité sur des blocs de tailles irrégulières', () => {
    const input = ramp(300);
    const whole = crush(input, 5, 7);
    const state = fresh();
    const parts: number[] = [];
    for (const [s, e] of [[0, 1], [1, 50], [50, 51], [51, 300]]) parts.push(...crush(input.subarray(s, e), 5, 7, state));
    expect(parts).toEqual(Array.from(whole));
  });

  it('utilise la fonction de quantification fournie, une fois par nouvel échantillon', () => {
    const q = vi.fn((s: number, _b: number) => s * 0);
    crush(ramp(16), 8, 4, fresh(), q);
    expect(q).toHaveBeenCalledTimes(4);
    expect(q.mock.calls[0][1]).toBe(8);
  });

  it('traite min(input.length, output.length) échantillons', () => {
    const out = new Float32Array(8).fill(9);
    crushBlock(ramp(4), out, 8, 1, fresh(), quantize);
    expect(Array.from(out.subarray(4))).toEqual([9, 9, 9, 9]);
    const out2 = new Float32Array(4);
    expect(() => crushBlock(ramp(10), out2, 8, 1, fresh(), quantize)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// Exécution réelle de la source du processeur (avec une fausse API AudioWorklet).

interface ProcessorInstance {
  process(inputs: Float32Array[][], outputs: Float32Array[][], params: Record<string, Float32Array>): boolean;
}
interface ProcessorClass {
  new (): ProcessorInstance;
  parameterDescriptors: { name: string; minValue: number; maxValue: number; defaultValue: number; automationRate: string }[];
}

class FakeAudioWorkletProcessor {
  readonly port = { onmessage: null, postMessage: () => undefined };
}

function evaluate(source: string): { name: string; cls: ProcessorClass } {
  const register = vi.fn();
  new Function('AudioWorkletProcessor', 'registerProcessor', source)(FakeAudioWorkletProcessor, register);
  expect(register).toHaveBeenCalledTimes(1);
  const [name, cls] = register.mock.calls[0] as [string, ProcessorClass];
  return { name, cls };
}

const params = (bits: number, ds: number) => ({ bits: new Float32Array([bits]), downsample: new Float32Array([ds]) });

function checkProcessor(source: string): void {
  const { name, cls } = evaluate(source);
  expect(name).toBe('sillon-bitcrusher');
  expect(new cls()).toBeInstanceOf(FakeAudioWorkletProcessor);
  expect(cls.parameterDescriptors).toEqual([
    { name: 'bits', minValue: 1, maxValue: 16, defaultValue: 8, automationRate: 'k-rate' },
    { name: 'downsample', minValue: 1, maxValue: 64, defaultValue: 4, automationRate: 'k-rate' },
  ]);

  // Stéréo
  const l = ramp(128);
  const r = ramp(128, (i) => Math.cos(i * 0.05) * 0.7);
  const p = new cls();
  const outs = [new Float32Array(128), new Float32Array(128)];
  expect(p.process([[l, r]], [outs], params(5, 3))).toBe(true);
  expect(Array.from(outs[0])).toEqual(Array.from(crush(l, 5, 3)));
  expect(Array.from(outs[1])).toEqual(Array.from(crush(r, 5, 3)));

  // Mono → les deux sorties reçoivent le canal 0 (états indépendants mais identiques)
  const pm = new cls();
  const mono = [new Float32Array(128), new Float32Array(128)];
  expect(pm.process([[l]], [mono], params(4, 2))).toBe(true);
  expect(Array.from(mono[0])).toEqual(Array.from(crush(l, 4, 2)));
  expect(Array.from(mono[1])).toEqual(Array.from(crush(l, 4, 2)));

  // Entrée vide (rien de connecté) → silence, sans lever
  const pe = new cls();
  const silent = [new Float32Array(128).fill(0.5), new Float32Array(128).fill(0.5)];
  expect(pe.process([[]], [silent], params(8, 4))).toBe(true);
  expect(silent.every((c) => c.every((v) => v === 0))).toBe(true);
  expect(pe.process([], [[new Float32Array(128)]], params(8, 4))).toBe(true);

  // État conservé entre deux appels (downsample 3 ne divise pas 128)
  const big = ramp(256);
  const ps = new cls();
  const o1 = [new Float32Array(128)];
  const o2 = [new Float32Array(128)];
  ps.process([[big.subarray(0, 128)]], [o1], params(6, 3));
  ps.process([[big.subarray(128)]], [o2], params(6, 3));
  expect(Array.from(o1[0]).concat(Array.from(o2[0]))).toEqual(Array.from(crush(big, 6, 3)));
}

describe('buildBitcrusherWorkletSource', () => {
  it('contient registerProcessor et les descripteurs attendus', () => {
    const src = buildBitcrusherWorkletSource();
    expect(src).toContain("registerProcessor('sillon-bitcrusher'");
    expect(src).toContain('parameterDescriptors');
    expect(src).toMatch(/name: 'bits', minValue: 1, maxValue: 16, defaultValue: 8, automationRate: 'k-rate'/);
    expect(src).toMatch(/name: 'downsample', minValue: 1, maxValue: 64, defaultValue: 4, automationRate: 'k-rate'/);
  });

  it("s'exécute : classe enregistrée, process() = crushBlock, retour true, état conservé", () => {
    checkProcessor(buildBitcrusherWorkletSource());
  });

  it('process() renvoie true (même sans entrée) jusqu\'au message « stop », puis false', () => {
    const { cls } = evaluate(buildBitcrusherWorkletSource());
    const p = new cls() as unknown as ProcessorInstance & { port: { onmessage: ((e: { data: unknown }) => void) | null } };
    for (let i = 0; i < 3; i++) expect(p.process([[]], [[new Float32Array(128)]], params(8, 4))).toBe(true);
    expect(typeof p.port.onmessage).toBe('function');
    p.port.onmessage!({ data: 'autre chose' });
    expect(p.process([[]], [[new Float32Array(128)]], params(8, 4))).toBe(true);
    p.port.onmessage!({ data: 'stop' });
    expect(p.process([[]], [[new Float32Array(128)]], params(8, 4))).toBe(false);
  });

  it('la source ne référence aucun symbole externe (pas de cov_, __name, import)', () => {
    const src = buildBitcrusherWorkletSource();
    expect(src).not.toMatch(/\bimport\b|\brequire\(|cov_|__name|__vite/);
  });

  it('fonctionne aussi avec le module bitcrusher-dsp.ts minifié par esbuild (comme en production)', async () => {
    const fsName = 'node:fs';
    const pathName = 'node:path';
    const esbuildName = 'esbuild';
    const fs = await import(/* @vite-ignore */ fsName);
    const path = await import(/* @vite-ignore */ pathName);
    const esbuild = await import(/* @vite-ignore */ esbuildName);
    const file = path.join(process.cwd(), 'src/app/shared/audio/effects/bitcrusher-dsp.ts');
    const ts = fs.readFileSync(file, 'utf8');
    for (const opts of [
      { minify: true },
      { minify: true, keepNames: true },
      { minify: true, target: 'es2015' },
    ]) {
      const { code } = await esbuild.transform(ts, { loader: 'ts', format: 'cjs', ...opts });
      // noms mangés : les fonctions internes ne s'appellent plus quantize/crushBlock
      const mod: { exports: Record<string, unknown> } = { exports: {} };
      new Function('module', 'exports', code)(mod, mod.exports);
      const build = mod.exports['buildBitcrusherWorkletSource'] as () => string;
      const q = mod.exports['quantize'] as Quantize;
      const c = mod.exports['crushBlock'] as CrushBlock;
      expect(typeof build, JSON.stringify(opts)).toBe('function');
      // les fonctions minifiées donnent les mêmes résultats
      expect(q(0.37, 5)).toBe(quantize(0.37, 5));
      const a = new Float32Array(64);
      c(ramp(64), a, 5, 3, fresh(), q);
      expect(Array.from(a)).toEqual(Array.from(crush(ramp(64), 5, 3)));
      checkProcessor(build());
    }
  });
});
