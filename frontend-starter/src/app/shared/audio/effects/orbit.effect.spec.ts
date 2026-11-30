import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ORBIT_DEFAULT_MIX, ORBIT_PARAMS, OrbitEffect } from './orbit.effect';
import { orbitPosition } from './orbit';
import {
  FakeAudioContext,
  FakeGainNode,
  FakeOscillatorNode,
  FakePannerNode,
} from '../../testing/fake-audio-context';

describe('OrbitEffect', () => {
  let ctx: FakeAudioContext;
  let fx: OrbitEffect;
  const oscs = () => ctx.createdNodes.filter((n) => n instanceof FakeOscillatorNode) as FakeOscillatorNode[];
  const oscX = () => oscs().find((o) => o.periodicWave === null) as FakeOscillatorNode;
  const oscZ = () => oscs().find((o) => o.periodicWave !== null) as FakeOscillatorNode;
  const gainX = () => oscX().connections[0] as FakeGainNode;
  const gainZ = () => oscZ().connections[0] as FakeGainNode;
  const panner = () => ctx.createdNodes.find((n) => n instanceof FakePannerNode) as FakePannerNode;
  const input = () => fx.input as unknown as FakeGainNode;
  const output = () => fx.output as unknown as FakeGainNode;
  /** Position simulée à l'instant t : valeur de base + profondeur × forme d'onde. */
  const simulated = (t: number) => {
    const f = oscX().frequency.value;
    const a = 2 * Math.PI * f * t;
    return {
      x: panner().positionX.value + gainX().gain.value * Math.sin(a),
      z: panner().positionZ.value + gainZ().gain.value * Math.cos(a),
    };
  };

  describe('avec positionX (AudioParam)', () => {
    beforeEach(() => {
      ctx = new FakeAudioContext();
      fx = new OrbitEffect(ctx as unknown as BaseAudioContext);
    });

    it('kind, nom, définitions et mix par défaut', () => {
      expect(fx.kind).toBe('orbit');
      expect(fx.name).toBe('Son 8D');
      expect(fx.paramDefs).toBe(ORBIT_PARAMS);
      const m = Object.fromEntries(ORBIT_PARAMS.map((d) => [d.key, [d.min, d.max, d.defaultValue]]));
      expect(m).toEqual({ rate: [0.02, 1, 0.1], radius: [0.5, 5, 2] });
      expect(ORBIT_DEFAULT_MIX).toBe(1);
      expect(fx.mix).toBe(1);
    });

    it('PannerNode HRTF, inverse, rolloff 1, refDistance = radius, position de base 0', () => {
      expect(ctx.createdNodes.filter((n) => n instanceof FakePannerNode)).toHaveLength(1);
      const p = panner();
      expect(p.panningModel).toBe('HRTF');
      expect(p.distanceModel).toBe('inverse');
      expect(p.rolloffFactor).toBe(1);
      expect(p.refDistance).toBe(2);
      expect(p.positionX.value).toBe(0);
      expect(p.positionY.value).toBe(0);
      expect(p.positionZ.value).toBe(0);
    });

    it('chemin humide input → panner → wetGain → output ; dry 0', () => {
      expect(input().connections).toHaveLength(2);
      expect(input().connections).toContain(panner());
      expect(panner().connections).toHaveLength(1);
      const wet = panner().connections[0] as FakeGainNode;
      expect(wet.connections).toEqual([output()]);
      expect(wet.gain.value).toBeCloseTo(1, 10);
      const dry = input().connections.find((n) => n !== panner()) as FakeGainNode;
      expect(dry.gain.value).toBeCloseTo(0, 10);
    });

    it('deux oscillateurs démarrés : sinus → positionX, cosinus → positionZ, rien vers positionY', () => {
      expect(oscs()).toHaveLength(2);
      expect(oscs().every((o) => o.started && !o.stopped)).toBe(true);
      expect(oscX().type).toBe('sine');
      expect(oscZ().type).toBe('custom');
      expect(Array.from(oscZ().periodicWave!.real)).toEqual([0, 1]);
      expect(Array.from(oscZ().periodicWave!.imag)).toEqual([0, 0]);
      expect(gainX().connections).toEqual([panner().positionX]);
      expect(gainZ().connections).toEqual([panner().positionZ]);
      const targetsY = ctx.createdNodes.some((n) => n.connections.includes(panner().positionY));
      expect(targetsY).toBe(false);
    });

    it('profondeurs : +radius pour X, −radius pour Z ; même fréquence = rate', () => {
      expect(gainX().gain.value).toBe(2);
      expect(gainZ().gain.value).toBe(-2);
      expect(oscX().frequency.value).toBe(0.1);
      expect(oscZ().frequency.value).toBe(0.1);
    });

    it('createPeriodicWave appelé sans normalisation', () => {
      const c = new FakeAudioContext();
      const spy = vi.spyOn(c, 'createPeriodicWave');
      new OrbitEffect(c as unknown as BaseAudioContext).dispose();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0][2]).toEqual({ disableNormalization: true });
    });

    it('les deux oscillateurs démarrent ensemble (quadrature conservée)', () => {
      const c = new FakeAudioContext();
      const startTimes: unknown[] = [];
      const orig = c.createOscillator.bind(c);
      vi.spyOn(c, 'createOscillator').mockImplementation(() => {
        const o = orig();
        o.start = (when?: number) => {
          o.started = true;
          startTimes.push(when);
        };
        return o;
      });
      new OrbitEffect(c as unknown as BaseAudioContext).dispose();
      expect(startTimes).toHaveLength(2);
      expect(startTimes[0]).toBe(startTimes[1]);
    });

    it.each([0, 1.3, 2.5, 5, 7.5, 9.99])(
      't = %s s : la position simulée suit orbitPosition (départ devant, rotation à droite)',
      (t) => {
        const s = simulated(t);
        const e = orbitPosition(t, 0.1, 2);
        expect(s.x).toBeCloseTo(e.x, 10);
        expect(s.z).toBeCloseTo(e.z, 10);
        expect(Math.hypot(s.x, s.z)).toBeCloseTo(2, 10);
      },
    );

    it('distance constante = refDistance → gain de distance inverse constant 1 sur tout le cercle', () => {
      for (let t = 0; t < 10; t += 0.37) {
        const { x, z } = simulated(t);
        const d = Math.hypot(x, z);
        const p = panner();
        const g = p.refDistance / (p.refDistance + p.rolloffFactor * (Math.max(d, p.refDistance) - p.refDistance));
        expect(g).toBeCloseTo(1, 10);
      }
    });

    it('rate : met à jour les deux LFO (même fréquence), borné [0.02, 1]', () => {
      fx.setParam('rate', 0.5);
      expect(oscX().frequency.value).toBe(0.5);
      expect(oscZ().frequency.value).toBe(0.5);
      fx.setParam('rate', 10);
      expect([oscX().frequency.value, oscZ().frequency.value]).toEqual([1, 1]);
      fx.setParam('rate', 0);
      expect([oscX().frequency.value, oscZ().frequency.value]).toEqual([0.02, 0.02]);
      fx.setParam('rate', NaN);
      expect([oscX().frequency.value, oscZ().frequency.value]).toEqual([0.1, 0.1]);
    });

    it('radius : met à jour les deux profondeurs et refDistance, borné [0.5, 5]', () => {
      fx.setParam('radius', 3.5);
      expect(gainX().gain.value).toBe(3.5);
      expect(gainZ().gain.value).toBe(-3.5);
      expect(panner().refDistance).toBe(3.5);
      fx.setParam('radius', 100);
      expect([gainX().gain.value, gainZ().gain.value, panner().refDistance]).toEqual([5, -5, 5]);
      fx.setParam('radius', 0);
      expect([gainX().gain.value, gainZ().gain.value, panner().refDistance]).toEqual([0.5, -0.5, 0.5]);
      fx.setParam('radius', NaN);
      expect([gainX().gain.value, gainZ().gain.value, panner().refDistance]).toEqual([2, -2, 2]);
    });

    it('après changement de rate et radius, la position simulée suit toujours orbitPosition', () => {
      fx.setParam('rate', 0.5);
      fx.setParam('radius', 1.5);
      for (const t of [0, 0.5, 1.1, 1.7]) {
        const s = simulated(t);
        const e = orbitPosition(t, 0.5, 1.5);
        expect(s.x).toBeCloseTo(e.x, 10);
        expect(s.z).toBeCloseTo(e.z, 10);
      }
    });

    it("pas de setInterval quand positionX existe", () => {
      vi.useFakeTimers();
      try {
        const c = new FakeAudioContext();
        const f = new OrbitEffect(c as unknown as BaseAudioContext);
        expect(vi.getTimerCount()).toBe(0);
        f.dispose();
      } finally {
        vi.useRealTimers();
      }
    });

    it('dispose : deux oscillateurs arrêtés, tous les nœuds déconnectés', () => {
      fx.dispose();
      expect(oscs().every((o) => o.stopped)).toBe(true);
      expect(ctx.createdNodes.every((n) => n.connections.length === 0)).toBe(true);
    });
  });

  describe('repli sans positionX (setPosition)', () => {
    let p: FakePannerNode;
    let setPosition: ReturnType<typeof vi.fn>;
    const lastPos = () => {
      const call = setPosition.mock.calls.at(-1)!;
      return { x: call[0] as number, y: call[1] as number, z: call[2] as number };
    };

    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
      ctx = new FakeAudioContext();
      // Dans l'application, les effets ne sont créés qu'une fois le moteur démarré.
      ctx.state = 'running';
      p = new FakePannerNode(ctx);
      const r = p as unknown as Record<string, unknown>;
      delete r['positionX'];
      delete r['positionY'];
      delete r['positionZ'];
      setPosition = vi.fn();
      p.setPosition = setPosition as unknown as FakePannerNode['setPosition'];
      vi.spyOn(ctx, 'createPanner').mockImplementation(() => {
        ctx.createdNodes.push(p);
        return p;
      });
      fx = new OrbitEffect(ctx as unknown as BaseAudioContext);
    });

    afterEach(() => {
      fx.dispose();
      vi.useRealTimers();
    });

    it('position initiale appliquée immédiatement : devant (0, 0, −radius)', () => {
      expect(setPosition).toHaveBeenCalledTimes(1);
      const { x, y, z } = lastPos();
      expect(x).toBeCloseTo(0, 12);
      expect(y).toBe(0);
      expect(z).toBeCloseTo(-2, 12);
    });

    it('contexte suspendu : la rotation se fige, puis reprend sans saut', () => {
      vi.advanceTimersByTime(1000);
      const before = lastPos();
      ctx.state = 'suspended';
      vi.advanceTimersByTime(2000);
      expect(lastPos().x).toBeCloseTo(before.x, 12);
      expect(lastPos().z).toBeCloseTo(before.z, 12);
      ctx.state = 'running';
      vi.advanceTimersByTime(50);
      const step = Math.hypot(lastPos().x - before.x, lastPos().z - before.z);
      expect(step).toBeLessThanOrEqual(2 * Math.PI * 0.1 * 2 * 0.05 + 1e-9);
    });

    it('un setInterval de 50 ms appelle setPosition(orbitPosition(t, rate, radius))', () => {
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(50);
      expect(setPosition).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(49);
      expect(setPosition).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1);
      expect(setPosition).toHaveBeenCalledTimes(3);
      vi.advanceTimersByTime(2500 - 100); // t = 2.5 s : quart de tour → à droite
      const { x, y, z } = lastPos();
      const e = orbitPosition(2.5, 0.1, 2);
      expect(x).toBeCloseTo(e.x, 10);
      expect(y).toBe(0);
      expect(z).toBeCloseTo(e.z, 10);
      expect(x).toBeCloseTo(2, 10);
    });

    it('radius modifié : pris en compte au tick suivant', () => {
      vi.advanceTimersByTime(1000);
      fx.setParam('radius', 4);
      vi.advanceTimersByTime(50);
      const { x, z } = lastPos();
      expect(Math.hypot(x, z)).toBeCloseTo(4, 10);
      expect(p.refDistance).toBe(4);
    });

    it('les LFO ne sont reliés à aucune cible en mode repli', () => {
      const gains = oscs().map((o) => o.connections[0] as FakeGainNode);
      expect(gains.every((g) => g.connections.length === 0)).toBe(true);
    });

    it('rate modifié : pas de saut de phase (déplacement ≤ un pas de 50 ms à 1 Hz)', () => {
      vi.advanceTimersByTime(2500); // à droite (x = 2) avec rate 0.1
      const before = lastPos();
      expect(before.x).toBeCloseTo(2, 10);
      fx.setParam('rate', 0.3);
      vi.advanceTimersByTime(50);
      const after = lastPos();
      // à 1 Hz max, 50 ms ⇒ angle ≤ 2π·0.05 ⇒ corde ≤ 2·r·sin(π·0.05) ≈ 0.31·r
      const maxStep = 2 * 2 * Math.sin(Math.PI * 1 * 0.05);
      expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThanOrEqual(maxStep);
    });

    it('dispose arrête l’intervalle : plus aucun setPosition, LFO arrêtés', () => {
      fx.dispose();
      expect(vi.getTimerCount()).toBe(0);
      const n = setPosition.mock.calls.length;
      vi.advanceTimersByTime(1000);
      expect(setPosition).toHaveBeenCalledTimes(n);
      expect(oscs().every((o) => o.stopped)).toBe(true);
      expect(ctx.createdNodes.every((node) => node.connections.length === 0)).toBe(true);
      expect(() => fx.dispose()).not.toThrow();
    });
  });
});
