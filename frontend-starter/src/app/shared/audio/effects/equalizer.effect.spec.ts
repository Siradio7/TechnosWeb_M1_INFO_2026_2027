import { describe, it, expect, beforeEach } from 'vitest';
import { EqualizerEffect } from './equalizer.effect';
import { EQ_BANDS } from './equalizer-bands';
import { FakeAudioContext, FakeBiquadFilterNode, FakeGainNode } from '../../testing/fake-audio-context';

describe('EqualizerEffect', () => {
  let ctx: FakeAudioContext;
  let eq: EqualizerEffect;

  const filters = () => ctx.createdNodes.filter((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode[];
  const input = () => eq.input as unknown as FakeGainNode;
  const output = () => eq.output as unknown as FakeGainNode;
  /** Parcourt le graphe depuis input en suivant l'unique connexion de chaque nœud. */
  const chain = () => {
    const nodes: unknown[] = [];
    let current: { connections: unknown[] } = input();
    while (current.connections.length > 0) {
      expect(current.connections).toHaveLength(1);
      current = current.connections[0] as { connections: unknown[] };
      nodes.push(current);
      if (nodes.length > 20) break;
    }
    return nodes;
  };

  beforeEach(() => {
    ctx = new FakeAudioContext();
    eq = new EqualizerEffect(ctx as unknown as BaseAudioContext);
  });

  it("a l'id 'equalizer' et des GainNode d'entrée/sortie", () => {
    expect(eq.id).toBe('equalizer');
    expect(eq.name.length).toBeGreaterThan(0);
    expect(eq.input).toBeInstanceOf(FakeGainNode);
    expect(eq.output).toBeInstanceOf(FakeGainNode);
  });

  it('crée exactement 10 filtres', () => {
    expect(filters()).toHaveLength(10);
  });

  it('câble input → f0 → … → f9 → output dans l\'ordre des fréquences', () => {
    const nodes = chain();
    expect(nodes).toHaveLength(11);
    expect(nodes[10]).toBe(output());
    const f = nodes.slice(0, 10) as FakeBiquadFilterNode[];
    f.forEach((node) => expect(node).toBeInstanceOf(FakeBiquadFilterNode));
    expect(f.map((n) => n.frequency.value)).toEqual(EQ_BANDS.map((b) => b.frequency));
    expect(f.map((n) => n.type)).toEqual(EQ_BANDS.map((b) => b.type));
    expect(output().connections).toEqual([]);
  });

  it('Q 1.41 sur les peaking, gains initiaux à 0', () => {
    const f = chain().slice(0, 10) as FakeBiquadFilterNode[];
    f.forEach((n) => {
      if (n.type === 'peaking') expect(n.Q.value).toBe(1.41);
      expect(n.gain.value).toBe(0);
    });
    expect(eq.gains).toEqual(new Array(10).fill(0));
    expect(eq.bypassed).toBe(false);
  });

  it('setGain applique et borne la valeur', () => {
    const f = chain().slice(0, 10) as FakeBiquadFilterNode[];
    eq.setGain(3, 4.5);
    eq.setGain(0, 30);
    eq.setGain(9, -30);
    eq.setGain(5, NaN);
    expect(f[3].gain.value).toBe(4.5);
    expect(f[0].gain.value).toBe(12);
    expect(f[9].gain.value).toBe(-12);
    expect(f[5].gain.value).toBe(0);
    expect(eq.gains).toEqual([12, 0, 0, 4.5, 0, 0, 0, 0, 0, -12]);
  });

  it('setGain ignore les index hors [0, 9] ou non entiers', () => {
    eq.setGain(-1, 5);
    eq.setGain(10, 5);
    eq.setGain(1.5, 5);
    eq.setGain(NaN, 5);
    expect(eq.gains).toEqual(new Array(10).fill(0));
    expect(filters().every((f) => f.gain.value === 0)).toBe(true);
  });

  it('gains renvoie une copie', () => {
    const g = eq.gains as number[];
    g[0] = 99;
    expect(eq.gains[0]).toBe(0);
    expect(eq.gains).not.toBe(eq.gains);
  });

  it('setGains applique les 10 valeurs (bornées)', () => {
    eq.setGains([1, 2, 3, 4, 5, 6, 7, 8, 9, 20, 99]);
    expect(eq.gains).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
    const f = chain().slice(0, 10) as FakeBiquadFilterNode[];
    expect(f.map((n) => n.gain.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 12]);
  });

  it('bypass : filtres à 0, valeurs conservées, réappliquées en sortie de bypass', () => {
    const f = chain().slice(0, 10) as FakeBiquadFilterNode[];
    eq.setGains([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    eq.setBypassed(true);
    expect(eq.bypassed).toBe(true);
    expect(f.every((n) => n.gain.value === 0)).toBe(true);
    expect(eq.gains).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    eq.setGain(0, -6);
    expect(f[0].gain.value).toBe(0);
    expect(eq.gains[0]).toBe(-6);

    eq.setBypassed(false);
    expect(f.map((n) => n.gain.value)).toEqual([-6, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('dispose déconnecte input, filtres et output', () => {
    const external = ctx.createGain();
    eq.output.connect(external as unknown as AudioNode);
    eq.dispose();
    expect(input().connections).toEqual([]);
    expect(output().connections).toEqual([]);
    expect(filters().every((f) => f.connections.length === 0)).toBe(true);
  });
});
