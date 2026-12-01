import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BITCRUSHER_PROCESSOR_NAME, bitcrusherUnavailable, ensureBitcrusherModule } from './worklet-loader';
import { buildBitcrusherWorkletSource } from './bitcrusher-dsp';
import { FakeAudioContext } from '../../testing/fake-audio-context';

const asCtx = (c: unknown) => c as BaseAudioContext;

describe('ensureBitcrusherModule', () => {
  let createUrl: ReturnType<typeof vi.fn>;
  let revokeUrl: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.spyOn>;
  let n = 0;

  beforeEach(() => {
    bitcrusherUnavailable.set(false);
    n = 0;
    createUrl = vi.fn(() => `blob:test/${++n}`);
    revokeUrl = vi.fn();
    vi.spyOn(URL, 'createObjectURL').mockImplementation(createUrl as unknown as typeof URL.createObjectURL);
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(revokeUrl as unknown as typeof URL.revokeObjectURL);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    bitcrusherUnavailable.set(false);
  });

  it('nom du processeur : sillon-bitcrusher (identique à celui de la source)', () => {
    expect(BITCRUSHER_PROCESSOR_NAME).toBe('sillon-bitcrusher');
    expect(buildBitcrusherWorkletSource()).toContain(`registerProcessor('${BITCRUSHER_PROCESSOR_NAME}'`);
  });

  it('succès : un Blob JavaScript contenant la source, addModule(url), URL révoquée, true', async () => {
    const ctx = new FakeAudioContext();
    const add = vi.spyOn(ctx.audioWorklet, 'addModule');
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(true);
    expect(createUrl).toHaveBeenCalledTimes(1);
    const blob = createUrl.mock.calls[0][0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('text/javascript');
    expect(await blob.text()).toBe(buildBitcrusherWorkletSource());
    expect(add).toHaveBeenCalledWith('blob:test/1');
    expect(revokeUrl).toHaveBeenCalledWith('blob:test/1');
    expect(bitcrusherUnavailable()).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it("URL révoquée seulement après la fin d'addModule", async () => {
    const ctx = new FakeAudioContext();
    let resolve!: () => void;
    ctx.audioWorklet.addModule = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    const p = ensureBitcrusherModule(asCtx(ctx));
    await Promise.resolve();
    expect(revokeUrl).not.toHaveBeenCalled();
    resolve();
    await p;
    expect(revokeUrl).toHaveBeenCalledTimes(1);
  });

  it('un seul addModule par contexte, même avec des appels concurrents', async () => {
    const ctx = new FakeAudioContext();
    const add = vi.spyOn(ctx.audioWorklet, 'addModule');
    const p1 = ensureBitcrusherModule(asCtx(ctx));
    const p2 = ensureBitcrusherModule(asCtx(ctx));
    expect(p2).toBe(p1);
    await Promise.all([p1, p2]);
    await ensureBitcrusherModule(asCtx(ctx));
    expect(add).toHaveBeenCalledTimes(1);
    expect(createUrl).toHaveBeenCalledTimes(1);
  });

  it('deux contextes : un chargement chacun', async () => {
    const a = new FakeAudioContext();
    const b = new FakeAudioContext();
    const addA = vi.spyOn(a.audioWorklet, 'addModule');
    const addB = vi.spyOn(b.audioWorklet, 'addModule');
    await ensureBitcrusherModule(asCtx(a));
    await ensureBitcrusherModule(asCtx(b));
    expect(addA).toHaveBeenCalledTimes(1);
    expect(addB).toHaveBeenCalledTimes(1);
  });

  it('audioWorklet absent : false sans exception, avertissement, signal indisponible', async () => {
    const ctx = new FakeAudioContext() as unknown as { audioWorklet?: unknown };
    delete ctx.audioWorklet;
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(createUrl).not.toHaveBeenCalled();
    expect(bitcrusherUnavailable()).toBe(true);
  });

  it('addModule sans fonction : false', async () => {
    const ctx = new FakeAudioContext() as unknown as { audioWorklet: unknown };
    ctx.audioWorklet = {};
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(false);
    expect(bitcrusherUnavailable()).toBe(true);
  });

  it('URL.createObjectURL absent : false', async () => {
    const original = URL.createObjectURL;
    (URL as unknown as Record<string, unknown>)['createObjectURL'] = undefined;
    try {
      await expect(ensureBitcrusherModule(asCtx(new FakeAudioContext()))).resolves.toBe(false);
      expect(bitcrusherUnavailable()).toBe(true);
    } finally {
      (URL as unknown as Record<string, unknown>)['createObjectURL'] = original;
    }
  });

  it('addModule rejette : false sans exception, avertissement, URL révoquée, signal indisponible', async () => {
    const ctx = new FakeAudioContext();
    ctx.audioWorklet.addModule = vi.fn(() => Promise.reject(new Error('CSP')));
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(revokeUrl).toHaveBeenCalledWith('blob:test/1');
    expect(bitcrusherUnavailable()).toBe(true);
  });

  it('addModule lève de façon synchrone : false, URL révoquée', async () => {
    const ctx = new FakeAudioContext();
    ctx.audioWorklet.addModule = vi.fn(() => {
      throw new Error('sync');
    });
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(false);
    expect(revokeUrl).toHaveBeenCalledTimes(1);
  });

  it('échec mémorisé pour ce contexte : pas de nouvel essai', async () => {
    const ctx = new FakeAudioContext();
    const add = vi.fn(() => Promise.reject(new Error('x')));
    ctx.audioWorklet.addModule = add;
    await ensureBitcrusherModule(asCtx(ctx));
    await expect(ensureBitcrusherModule(asCtx(ctx))).resolves.toBe(false);
    expect(add).toHaveBeenCalledTimes(1);
  });

  it("l'état global est remis à zéro par le beforeEach (isolation des tests)", () => {
    expect(bitcrusherUnavailable()).toBe(false);
  });

  // DÉFAUT DE CONCEPTION : le signal global n'est jamais remis à false.
  it('un nouveau contexte qui charge le module remet bitcrusherUnavailable à false', async () => {
    const bad = new FakeAudioContext();
    bad.audioWorklet.addModule = vi.fn(() => Promise.reject(new Error('x')));
    await ensureBitcrusherModule(asCtx(bad));
    expect(bitcrusherUnavailable()).toBe(true);
    await expect(ensureBitcrusherModule(asCtx(new FakeAudioContext()))).resolves.toBe(true);
    expect(bitcrusherUnavailable()).toBe(false);
  });
});
