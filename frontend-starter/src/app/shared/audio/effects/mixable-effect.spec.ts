import { describe, it, expect, beforeEach } from 'vitest';
import { MixableEffect } from './mixable-effect';
import { EffectParamDef } from './effect-param';
import { FakeAudioContext, FakeAudioParam, FakeGainNode } from '../../testing/fake-audio-context';

const PARAMS: readonly EffectParamDef[] = [
  { key: 'amount', label: 'Quantité', min: 0, max: 10, step: 1, unit: '', defaultValue: 3 },
];

/** Sous-classe minimale : un GainNode de traitement dont le gain reflète 'amount'. */
class TestEffect extends MixableEffect {
  readonly name = 'Test';
  readonly proc: GainNode;
  readonly applied: [string, number][] = [];
  constructor(ctx: BaseAudioContext, defaultMix = 0.5) {
    super('compressor', PARAMS, ctx, defaultMix);
    this.proc = ctx.createGain();
    this.nodes.push(this.proc);
    this.connectProcessing(this.proc, this.proc);
  }
  protected applyParam(key: string, value: number): void {
    this.applied.push([key, value]);
    if (key === 'amount') this.proc.gain.value = value;
  }
  get dry(): FakeGainNode {
    return (this.input as unknown as FakeGainNode).connections[0] as FakeGainNode;
  }
  get wet(): FakeGainNode {
    return (this.proc as unknown as FakeGainNode).connections[0] as FakeGainNode;
  }
}

describe('MixableEffect', () => {
  let ctx: FakeAudioContext;
  let fx: TestEffect;
  const g = (n: FakeGainNode) => (n.gain as FakeAudioParam).value;

  beforeEach(() => {
    ctx = new FakeAudioContext();
    fx = new TestEffect(ctx as unknown as BaseAudioContext);
  });

  it('graphe : input → dryGain → output et input → traitement → wetGain → output', () => {
    const input = fx.input as unknown as FakeGainNode;
    const output = fx.output as unknown as FakeGainNode;
    expect(input.connections).toHaveLength(2);
    const [dry, proc] = input.connections as FakeGainNode[];
    expect(proc).toBe(fx.proc);
    expect(dry).not.toBe(proc);
    expect(dry.connections).toEqual([output]);
    expect(proc.connections).toHaveLength(1);
    const wet = proc.connections[0] as FakeGainNode;
    expect(wet).not.toBe(dry);
    expect(wet).not.toBe(output);
    expect(wet.connections).toEqual([output]);
    expect(output.connections).toEqual([]);
  });

  it('mix par défaut appliqué à puissance constante', () => {
    expect(fx.mix).toBe(0.5);
    expect(g(fx.dry)).toBeCloseTo(Math.cos(Math.PI / 4), 10);
    expect(g(fx.wet)).toBeCloseTo(Math.sin(Math.PI / 4), 10);
  });

  it.each([
    [0, 1, 0],
    [1, 0, 1],
    [0.25, Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)],
  ])('setMix(%s) → dry %s, wet %s ; dry² + wet² = 1', (mix, dry, wet) => {
    fx.setMix(mix);
    expect(fx.mix).toBe(mix);
    expect(g(fx.dry)).toBeCloseTo(dry, 10);
    expect(g(fx.wet)).toBeCloseTo(wet, 10);
    expect(g(fx.dry) ** 2 + g(fx.wet) ** 2).toBeCloseTo(1, 10);
  });

  it('mix borné dans [0, 1], NaN → 1', () => {
    fx.setMix(2);
    expect(fx.mix).toBe(1);
    fx.setMix(-1);
    expect(fx.mix).toBe(0);
    fx.setMix(NaN);
    expect(fx.mix).toBe(1);
    expect(g(fx.wet)).toBeCloseTo(1, 10);
    expect(Number.isNaN(g(fx.dry))).toBe(false);
  });

  it('mix par défaut NaN ou hors bornes dans le constructeur → borné', () => {
    expect(new TestEffect(ctx as unknown as BaseAudioContext, NaN).mix).toBe(1);
    expect(new TestEffect(ctx as unknown as BaseAudioContext, 5).mix).toBe(1);
    expect(new TestEffect(ctx as unknown as BaseAudioContext, -5).mix).toBe(0);
  });

  it('bypass : dry 1, wet 0, mix conservé puis réappliqué', () => {
    fx.setMix(0.8);
    fx.setBypassed(true);
    expect(fx.bypassed).toBe(true);
    expect(g(fx.dry)).toBe(1);
    expect(g(fx.wet)).toBe(0);
    expect(fx.mix).toBe(0.8);
    fx.setMix(0.3);
    expect(g(fx.dry)).toBe(1);
    expect(g(fx.wet)).toBe(0);
    fx.setBypassed(false);
    expect(fx.bypassed).toBe(false);
    expect(g(fx.dry)).toBeCloseTo(Math.cos(0.3 * Math.PI / 2), 10);
    expect(g(fx.wet)).toBeCloseTo(Math.sin(0.3 * Math.PI / 2), 10);
  });

  it('params initialisés aux valeurs par défaut', () => {
    expect(fx.getParam('amount')).toBe(3);
    expect(fx.paramDefs).toBe(PARAMS);
  });

  it('setParam borne et applique', () => {
    fx.setParam('amount', 7);
    expect(fx.getParam('amount')).toBe(7);
    expect(g(fx.proc as unknown as FakeGainNode)).toBe(7);
    fx.setParam('amount', 50);
    expect(fx.getParam('amount')).toBe(10);
    expect(g(fx.proc as unknown as FakeGainNode)).toBe(10);
    fx.setParam('amount', NaN);
    expect(fx.getParam('amount')).toBe(3);
    expect(fx.applied).toEqual([['amount', 7], ['amount', 10], ['amount', 3]]);
  });

  it('setParam ignore une clé inconnue (y compris héritée d\'Object)', () => {
    fx.setParam('nope', 1);
    fx.setParam('toString', 1);
    fx.setParam('__proto__', 1);
    expect(fx.applied).toEqual([]);
    expect(fx.getParam('nope')).toBeNaN();
  });

  // DÉFAUT (mineur) : `params` est un objet littéral, getParam remonte la chaîne de prototypes.
  it.each(['toString', 'constructor', 'hasOwnProperty'])("getParam('%s') (clé héritée d'Object) → NaN", (key) => {
    expect(fx.getParam(key)).toBeNaN();
  });

  it('dispose déconnecte tous les nœuds créés', () => {
    const external = ctx.createGain();
    fx.output.connect(external as unknown as AudioNode);
    fx.dispose();
    const mine = ctx.createdNodes.filter((n) => n !== external);
    expect(mine.length).toBeGreaterThanOrEqual(5);
    expect(mine.every((n) => n.connections.length === 0)).toBe(true);
  });

  it('id unique par instance, préfixé par le kind', () => {
    const ids = new Set(Array.from({ length: 50 }, () => new TestEffect(ctx as unknown as BaseAudioContext).id));
    ids.add(fx.id);
    expect(ids.size).toBe(51);
    expect(fx.id.startsWith('compressor-')).toBe(true);
    expect(fx.kind).toBe('compressor');
  });
});
