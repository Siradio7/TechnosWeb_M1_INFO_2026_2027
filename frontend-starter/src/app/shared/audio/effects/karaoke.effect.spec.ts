import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { KARAOKE_DEFAULT_MIX, KARAOKE_PARAMS, KaraokeEffect } from './karaoke.effect';
import {
  FakeAudioContext,
  FakeAudioNode,
  FakeAudioParam,
  FakeBiquadFilterNode,
  FakeChannelMergerNode,
  FakeChannelSplitterNode,
  FakeGainNode,
} from '../../testing/fake-audio-context';

interface Edge {
  from: FakeAudioNode;
  to: FakeAudioNode | FakeAudioParam;
  out: number;
  in: number;
}

describe('KaraokeEffect', () => {
  let ctx: FakeAudioContext;
  let fx: KaraokeEffect;
  let edges: Edge[];

  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  const splitter = () => ctx.createdNodes.find((n) => n instanceof FakeChannelSplitterNode) as FakeChannelSplitterNode;
  const merger = () => ctx.createdNodes.find((n) => n instanceof FakeChannelMergerNode) as FakeChannelMergerNode;
  const filter = () => ctx.createdNodes.find((n) => n instanceof FakeBiquadFilterNode) as FakeBiquadFilterNode;
  const gains = () => ctx.createdNodes.filter((n) => n instanceof FakeGainNode) as FakeGainNode[];
  const side = () => gains().find((g) => g.connections.length === 2 && g.connections.every((c) => c === merger()) && g !== bassGain())!;
  const bassGain = () => filter().connections[0] as FakeGainNode;
  const bassSum = () => gains().find((g) => g.connections.length === 1 && g.connections[0] === filter())!;
  /** Gains G (+1) et D (−1) : les sorties du séparateur qui alimentent le side. */
  const chanGains = () =>
    splitter().connections.filter((n) => (n as FakeGainNode).connections.includes(side())) as FakeGainNode[];
  /** Passages du morceau d'origine (gain 1 − intensité), reliés directement au merger. */
  const passGains = () =>
    splitter().connections.filter((n) => n !== bassSum() && (n as FakeGainNode).connections.includes(merger())) as FakeGainNode[];
  const wet = () => merger().connections[0] as FakeGainNode;

  beforeEach(() => {
    edges = [];
    const original = FakeAudioNode.prototype.connect;
    vi.spyOn(FakeAudioNode.prototype, 'connect').mockImplementation(function (
      this: FakeAudioNode,
      dest: FakeAudioNode | FakeAudioParam,
      out = 0,
      inp = 0,
    ) {
      edges.push({ from: this, to: dest, out, in: inp });
      return original.call(this, dest);
    } as typeof original);
    ctx = new FakeAudioContext();
    fx = new KaraokeEffect(ctx as unknown as BaseAudioContext);
  });

  afterEach(() => vi.restoreAllMocks());

  it('kind, nom, définitions, mix 1', () => {
    expect(fx.kind).toBe('karaoke');
    expect(fx.name).toBe('Karaoké');
    expect(fx.paramDefs).toBe(KARAOKE_PARAMS);
    const m = Object.fromEntries(KARAOKE_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
    expect(m).toEqual({ bassCutoff: [60, 400, 150], bassLevel: [0, 1, 1], strength: [0, 1, 1] });
    expect(KARAOKE_DEFAULT_MIX).toBe(1);
    expect(fx.mix).toBe(1);
  });

  it('séparateur 2 canaux (explicit), fusionneur 2 entrées', () => {
    expect(splitter().numberOfOutputs).toBe(2);
    expect((splitter() as unknown as { channelCount: number }).channelCount).toBe(2);
    expect((splitter() as unknown as { channelCountMode: string }).channelCountMode).toBe('explicit');
    expect(merger().numberOfInputs).toBe(2);
  });

  it('topologie : input → splitter → (G +1, D −1) → side → merger ; merger → wet → output', () => {
    expect(input().connections).toContain(splitter());
    const [g, d] = chanGains();
    expect(chanGains()).toHaveLength(2);
    expect(g.gain.value).toBe(1);
    expect(d.gain.value).toBe(-1);
    expect(g.connections).toEqual([side()]);
    expect(d.connections).toEqual([side()]);
    expect(side().connections).toEqual([merger(), merger()]);
    expect(merger().connections).toHaveLength(1);
    expect(wet().connections).toEqual([output()]);
    // Passage du morceau d'origine : G et D → gains (1 − intensité) → merger, nuls à intensité 1.
    expect(passGains()).toHaveLength(2);
    for (const p of passGains()) {
      expect(p.connections).toEqual([merger()]);
      expect(p.gain.value).toBe(0);
    }
  });

  it('basses : splitter (G et D) → somme ×0.5 → lowpass → bassLevel → merger, sans inversion', () => {
    expect(splitter().connections.filter((n) => n === bassSum())).toHaveLength(2);
    expect(bassSum().gain.value).toBe(0.5);
    expect(filter().type).toBe('lowpass');
    expect(filter().connections).toEqual([bassGain()]);
    expect(bassGain().connections).toEqual([merger(), merger()]);
    // aucun gain négatif sur le chemin des basses
    for (const n of [bassSum(), bassGain()]) expect(n.gain.value).toBeGreaterThanOrEqual(0);
  });

  it('index de sortie/entrée : G = sortie 0, D = sortie 1, side et basses sur les entrées 0 et 1 du merger', () => {
    const from = (src: FakeAudioNode, to: FakeAudioNode | FakeAudioParam) =>
      edges.filter((e) => e.from === src && e.to === to).map((e) => [e.out, e.in]);
    const [g, d] = chanGains();
    expect(from(splitter(), g)).toEqual([[0, 0]]);
    expect(from(splitter(), d)).toEqual([[1, 0]]);
    expect(from(splitter(), bassSum())).toEqual([[0, 0], [1, 0]]);
    expect(from(side(), merger())).toEqual([[0, 0], [0, 1]]);
    expect(from(bassGain(), merger())).toEqual([[0, 0], [0, 1]]);
  });

  it('valeurs par défaut appliquées : coupure 150 Hz, niveau des basses 1, intensité 1', () => {
    expect(filter().frequency.value).toBe(150);
    expect(bassGain().gain.value).toBe(1);
    expect(side().gain.value).toBe(1);
  });

  it('setParam : coupure, niveau des basses, intensité (bornés)', () => {
    fx.setParam('bassCutoff', 300);
    expect(filter().frequency.value).toBe(300);
    fx.setParam('bassCutoff', 5000);
    expect(filter().frequency.value).toBe(400);
    fx.setParam('bassCutoff', 10);
    expect(filter().frequency.value).toBe(60);
    fx.setParam('bassLevel', 0.4);
    expect(bassGain().gain.value).toBeCloseTo(0.4, 10);
    fx.setParam('bassLevel', 3);
    expect(bassGain().gain.value).toBe(1);
    fx.setParam('strength', 0.25);
    expect(side().gain.value).toBeCloseTo(0.25, 10);
    fx.setParam('strength', -1);
    expect(side().gain.value).toBe(0);
  });

  /**
   * Évalue le graphe (gains linéaires, filtre = passe-tout pour une basse fréquence, coupe pour un aigu)
   * à partir des connexions et index réellement utilisés.
   */
  function render(l: number, r: number, low: boolean): [number, number] {
    const memo = new Map<FakeAudioNode, number[]>();
    const incoming = (n: FakeAudioNode) => edges.filter((e) => e.to === n);
    const outOf = (n: FakeAudioNode): number[] => {
      if (memo.has(n)) return memo.get(n)!;
      let res: number[];
      if (n === input()) res = [l, r];
      else if (n instanceof FakeChannelSplitterNode) res = outOf(incoming(n)[0].from);
      else if (n instanceof FakeChannelMergerNode) {
        res = [0, 0];
        for (const e of incoming(n)) res[e.in] += pick(e);
      } else {
        const sum = incoming(n).reduce((acc, e) => acc + pick(e), 0);
        const g = n instanceof FakeGainNode ? n.gain.value : n instanceof FakeBiquadFilterNode ? (low ? 1 : 0) : 1;
        res = [sum * g];
      }
      memo.set(n, res);
      return res;
    };
    // un nœud mono ne fournit que sa sortie ; un séparateur fournit le canal de l'index de sortie
    const pick = (e: Edge): number => {
      const v = outOf(e.from);
      return e.from instanceof FakeChannelSplitterNode ? v[e.out] : v[0];
    };
    const out = outOf(merger());
    return [out[0], out[1]];
  }

  it('signal : voix centrée (G = D) retirée dans les aigus, basses centrées conservées', () => {
    expect(render(0.5, 0.5, false)).toEqual([0, 0]);
    const [a, b] = render(0.5, 0.5, true);
    expect(a).toBeCloseTo(0.5, 10);
    expect(b).toBeCloseTo(0.5, 10);
  });

  it('signal : contenu latéral (G seul) conservé sur les deux canaux', () => {
    const [a, b] = render(0.6, 0, false);
    expect(a).toBeCloseTo(0.6, 10);
    expect(b).toBeCloseTo(0.6, 10);
  });

  it('signal : intensité 0 → morceau d\'origine intact (sans basses doublées)', () => {
    fx.setParam('strength', 0);
    expect(render(0.6, 0.2, false)).toEqual([0.6, 0.2]);
    expect(render(0.6, 0.2, true)).toEqual([0.6, 0.2]);
  });

  it('signal : intensité 0,5 → moitié morceau d\'origine, moitié version sans voix', () => {
    fx.setParam('strength', 0.5);
    const [a, b] = render(0.6, 0.2, false);
    // 0,5 × origine + 0,5 × side (G − D = 0,4) sur les deux canaux.
    expect(a).toBeCloseTo(0.5 * 0.6 + 0.5 * 0.4, 12);
    expect(b).toBeCloseTo(0.5 * 0.2 + 0.5 * 0.4, 12);
  });

  it('dispose : tous les nœuds déconnectés', () => {
    fx.dispose();
    for (const n of ctx.createdNodes) expect(n.connections).toEqual([]);
  });
});
