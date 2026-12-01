import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { BITCRUSHER_DEFAULT_MIX, BITCRUSHER_PARAMS, BitcrusherEffect } from './bitcrusher.effect';
import { bitcrusherUnavailable } from './worklet-loader';
import { FakeAudioContext, FakeAudioNode, FakeAudioParam, FakeGainNode } from '../../testing/fake-audio-context';

/** Faux AudioWorkletNode : AudioParams bits/downsample dans `parameters`. */
class FakeWorkletNode extends FakeAudioNode {
  readonly parameters = new Map<string, FakeAudioParam>([
    ['bits', new FakeAudioParam(8)],
    ['downsample', new FakeAudioParam(4)],
  ]);
}

/** Sous-classe de test : createWorkletNode renvoie un faux nœud (ou lève). */
class TestBitcrusher extends BitcrusherEffect {
  readonly factory = vi.fn((ctx: BaseAudioContext): unknown => new FakeWorkletNode(ctx as unknown as FakeAudioContext));
  protected override createWorkletNode(ctx: BaseAudioContext): AudioWorkletNode {
    return this.factory(ctx) as AudioWorkletNode;
  }
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe('BitcrusherEffect', () => {
  let ctx: FakeAudioContext;
  let resolveModule: () => void;
  let rejectModule: (e: unknown) => void;
  let addModule: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>;
  let warn: ReturnType<typeof vi.spyOn>;

  const make = (params?: Record<string, number>) => new TestBitcrusher(ctx as unknown as BaseAudioContext, params);
  const input = (fx: BitcrusherEffect) => fx.input as unknown as FakeGainNode;
  const output = (fx: BitcrusherEffect) => fx.output as unknown as FakeGainNode;
  const dry = (fx: BitcrusherEffect) => input(fx).connections[0] as FakeGainNode;
  const bypass = (fx: BitcrusherEffect) => input(fx).connections[1] as FakeGainNode;
  const wet = (fx: BitcrusherEffect) =>
    ctx.createdNodes.find((n) => n !== dry(fx) && n !== bypass(fx) && n !== output(fx) && n.connections.length === 1 && n.connections[0] === output(fx)) as FakeGainNode;
  const workletOf = (fx: TestBitcrusher) => fx.factory.mock.results[0]?.value as FakeWorkletNode;

  beforeEach(() => {
    bitcrusherUnavailable.set(false);
    ctx = new FakeAudioContext();
    addModule = vi.fn<(url: string) => Promise<void>>(
      () =>
        new Promise<void>((res, rej) => {
          resolveModule = res;
          rejectModule = rej;
        }),
    );
    ctx.audioWorklet.addModule = addModule;
    vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:bitcrusher');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    bitcrusherUnavailable.set(false);
  });

  it('kind, nom, définitions, mix 1', () => {
    const fx = make();
    expect(fx.kind).toBe('bitcrusher');
    expect(fx.name).toBe('Bitcrusher');
    expect(fx.paramDefs).toBe(BITCRUSHER_PARAMS);
    const m = Object.fromEntries(BITCRUSHER_PARAMS.map((d) => [d.key, [d.min, d.max, d.step, d.unit, d.defaultValue]]));
    expect(m).toEqual({ bits: [1, 16, 1, 'bits', 8], downsample: [1, 32, 1, '×', 4] });
    expect(BITCRUSHER_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
  });

  it('construction synchrone : passage direct input → bypass → wet → output, pas encore prêt', () => {
    const fx = make();
    expect(input(fx).connections).toHaveLength(2);
    expect(dry(fx).connections).toEqual([output(fx)]);
    expect(bypass(fx)).toBeInstanceOf(FakeGainNode);
    expect(bypass(fx).gain.value).toBe(1);
    expect(bypass(fx).connections).toHaveLength(1);
    expect(bypass(fx).connections[0].constructor).toBe(FakeGainNode);
    expect(wet(fx)).toBe(bypass(fx).connections[0]);
    expect(wet(fx).gain.value).toBeCloseTo(1, 10);
    expect(fx.ready()).toBe(false);
    expect(fx.unavailable()).toBe(false);
    expect(addModule).toHaveBeenCalledTimes(1);
    expect(fx.factory).not.toHaveBeenCalled();
  });

  it('module prêt : nœud créé via createWorkletNode, inséré à la place du passage direct, ready', async () => {
    const fx = make();
    const w = wet(fx);
    resolveModule();
    await flush();
    expect(fx.factory).toHaveBeenCalledTimes(1);
    expect(fx.factory).toHaveBeenCalledWith(ctx);
    const node = workletOf(fx);
    expect(bypass(fx).connections).toEqual([node]);
    expect(node.connections).toEqual([w]);
    expect(w.connections).toEqual([output(fx)]);
    expect(node.parameters.get('bits')!.value).toBe(8);
    expect(node.parameters.get('downsample')!.value).toBe(4);
    expect(fx.ready()).toBe(true);
    expect(fx.unavailable()).toBe(false);
    expect(bitcrusherUnavailable()).toBe(false);
  });

  it('params initiaux (bornés) transmis aux AudioParams', async () => {
    const fx = make({ bits: 3, downsample: 12 });
    expect(fx.getParam('bits')).toBe(3);
    expect(fx.getParam('downsample')).toBe(12);
    resolveModule();
    await flush();
    const node = workletOf(fx);
    expect(node.parameters.get('bits')!.value).toBe(3);
    expect(node.parameters.get('downsample')!.value).toBe(12);

    const fx2 = make({ bits: 40, downsample: -2 });
    await flush();
    const node2 = workletOf(fx2 as TestBitcrusher);
    expect(node2.parameters.get('bits')!.value).toBe(16);
    expect(node2.parameters.get('downsample')!.value).toBe(1);
  });

  it('params modifiés pendant le chargement : transmis une fois le nœud créé', async () => {
    const fx = make();
    fx.setParam('bits', 5);
    fx.setParam('downsample', 20);
    resolveModule();
    await flush();
    const node = workletOf(fx);
    expect(node.parameters.get('bits')!.value).toBe(5);
    expect(node.parameters.get('downsample')!.value).toBe(20);
  });

  it('applyParam : setValueAtTime(valeur bornée, currentTime) quand le nœud existe', async () => {
    const fx = make();
    resolveModule();
    await flush();
    const bits = workletOf(fx).parameters.get('bits')!;
    ctx.currentTime = 3.5;
    fx.setParam('bits', 2);
    expect(bits.calls.at(-1)).toEqual({ method: 'setValueAtTime', args: [2, 3.5] });
    fx.setParam('bits', 99);
    expect(bits.value).toBe(16);
    fx.setParam('downsample', 7);
    expect(workletOf(fx).parameters.get('downsample')!.value).toBe(7);
    fx.setParam('inconnu', 3);
  });

  it('module indisponible : passage direct conservé, unavailable, aucun nœud créé', async () => {
    const fx = make();
    rejectModule(new Error('refusé'));
    await flush();
    expect(fx.factory).not.toHaveBeenCalled();
    expect(bypass(fx).connections).toEqual([wet(fx)]);
    expect(fx.ready()).toBe(false);
    expect(fx.unavailable()).toBe(true);
    expect(bitcrusherUnavailable()).toBe(true);
    expect(warn).toHaveBeenCalled();
    // setParam reste sans effet mais ne lève pas
    expect(() => fx.setParam('bits', 3)).not.toThrow();
    expect(fx.getParam('bits')).toBe(3);
  });

  it('AudioWorklet absent du contexte : passage direct, unavailable', async () => {
    delete (ctx as unknown as { audioWorklet?: unknown }).audioWorklet;
    const fx = make();
    await flush();
    expect(fx.unavailable()).toBe(true);
    expect(bypass(fx).connections).toEqual([wet(fx)]);
  });

  it('création du nœud qui lève : passage direct conservé, unavailable, avertissement', async () => {
    const fx = make();
    fx.factory.mockImplementation(() => {
      throw new Error('InvalidStateError');
    });
    resolveModule();
    await flush();
    expect(bypass(fx).connections).toEqual([wet(fx)]);
    expect(fx.ready()).toBe(false);
    expect(fx.unavailable()).toBe(true);
    expect(warn).toHaveBeenCalled();
    expect(() => fx.setParam('bits', 4)).not.toThrow();
  });

  // DÉFAUT : la note « Traitement indisponible » de l'UI dépend du signal global, qui n'est pas mis à jour ici.
  it("création du nœud qui lève : le signal global bitcrusherUnavailable (note de l'UI) passe aussi à true", async () => {
    const fx = make();
    fx.factory.mockImplementation(() => {
      throw new Error('AudioWorkletNode is not defined');
    });
    resolveModule();
    await flush();
    expect(fx.unavailable()).toBe(true);
    expect(bitcrusherUnavailable()).toBe(true);
  });

  it('vraie createWorkletNode sans AudioWorkletNode (happy-dom) : pas d\'exception, passage direct', async () => {
    const fx = new BitcrusherEffect(ctx as unknown as BaseAudioContext);
    resolveModule();
    await flush();
    expect(fx.ready()).toBe(false);
    expect(fx.unavailable()).toBe(true);
    expect(bypass(fx).connections).toEqual([wet(fx)]);
  });

  it('libéré avant la fin du chargement : aucun nœud créé', async () => {
    const fx = make();
    fx.dispose();
    resolveModule();
    await flush();
    expect(fx.factory).not.toHaveBeenCalled();
    expect(fx.ready()).toBe(false);
    expect(bypass(fx)).toBeUndefined(); // input déconnecté par dispose
  });

  it('libéré après un échec : aucune modification', async () => {
    const fx = make();
    fx.dispose();
    rejectModule(new Error('x'));
    await flush();
    expect(fx.unavailable()).toBe(false);
  });

  it('dispose : tous les nœuds déconnectés, y compris le nœud worklet', async () => {
    const fx = make();
    resolveModule();
    await flush();
    const node = workletOf(fx);
    fx.dispose();
    expect(node.connections).toEqual([]);
    for (const n of ctx.createdNodes) expect(n.connections).toEqual([]);
  });

  it('deux bitcrushers sur le même contexte : un seul addModule, deux nœuds', async () => {
    const a = make();
    const b = make();
    expect(addModule).toHaveBeenCalledTimes(1);
    resolveModule();
    await flush();
    expect(a.factory).toHaveBeenCalledTimes(1);
    expect(b.factory).toHaveBeenCalledTimes(1);
    expect(workletOf(a)).not.toBe(workletOf(b));
  });

  it('mix et bypass toujours opérationnels pendant et après le chargement', async () => {
    const fx = make();
    fx.setMix(0);
    expect(wet(fx).gain.value).toBeCloseTo(0, 10);
    expect(dry(fx).gain.value).toBeCloseTo(1, 10);
    fx.setMix(1);
    resolveModule();
    await flush();
    fx.setBypassed(true);
    expect(wet(fx).gain.value).toBe(0);
    expect(dry(fx).gain.value).toBe(1);
  });
});
