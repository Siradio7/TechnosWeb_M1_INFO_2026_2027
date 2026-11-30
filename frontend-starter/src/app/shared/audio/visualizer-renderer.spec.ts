import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VisualizerContext, drawIdle, drawOscilloscope, drawSpectrum } from './visualizer-renderer';

type MockCtx = VisualizerContext & {
  clearRect: ReturnType<typeof vi.fn>;
  fillRect: ReturnType<typeof vi.fn>;
  beginPath: ReturnType<typeof vi.fn>;
  moveTo: ReturnType<typeof vi.fn>;
  lineTo: ReturnType<typeof vi.fn>;
  stroke: ReturnType<typeof vi.fn>;
};

const makeCtx = (): MockCtx =>
  ({
    clearRect: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 0,
  }) as unknown as MockCtx;

const order = (fn: ReturnType<typeof vi.fn>) => fn.mock.invocationCallOrder[0];

describe('visualizer-renderer', () => {
  let ctx: MockCtx;
  beforeEach(() => (ctx = makeCtx()));

  describe('drawSpectrum', () => {
    it('efface puis dessine une barre par valeur, hauteur = valeur × height', () => {
      drawSpectrum(ctx, 300, 100, [0, 0.5, 1]);
      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 300, 100);
      expect(ctx.fillRect.mock.calls).toEqual([
        [0, 100, 98, 0],
        [100, 50, 98, 50],
        [200, 0, 98, 100],
      ]);
      expect(order(ctx.clearRect)).toBeLessThan(order(ctx.fillRect));
      expect(ctx.fillStyle).not.toBe('');
    });

    it('borne les valeurs hors [0, 1]', () => {
      drawSpectrum(ctx, 200, 80, [-1, 2]);
      expect(ctx.fillRect.mock.calls).toEqual([
        [0, 80, 98, 0],
        [100, 0, 98, 80],
      ]);
    });

    it('48 barres sur un canevas étroit : largeur minimale 1, 48 rectangles', () => {
      drawSpectrum(ctx, 40, 50, new Array(48).fill(0.5));
      expect(ctx.fillRect).toHaveBeenCalledTimes(48);
      for (const [, , w] of ctx.fillRect.mock.calls) expect(w).toBeGreaterThanOrEqual(1);
    });

    it('aucune valeur → efface seulement', () => {
      drawSpectrum(ctx, 300, 100, []);
      expect(ctx.clearRect).toHaveBeenCalledTimes(1);
      expect(ctx.fillRect).not.toHaveBeenCalled();
    });

    it('canevas de taille 0 : pas d’exception', () => {
      expect(() => drawSpectrum(ctx, 0, 0, [0.5, 1])).not.toThrow();
    });
  });

  describe('drawOscilloscope', () => {
    it('efface puis trace une ligne passant par chaque échantillon', () => {
      drawOscilloscope(ctx, 100, 255, [0, 128, 255]);
      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 100, 255);
      expect(ctx.beginPath).toHaveBeenCalledTimes(1);
      expect(ctx.moveTo.mock.calls).toEqual([[0, 0]]);
      expect(ctx.lineTo.mock.calls).toEqual([
        [50, 128],
        [100, 255],
      ]);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
      expect(order(ctx.clearRect)).toBeLessThan(order(ctx.beginPath));
      expect(order(ctx.lineTo)).toBeLessThan(order(ctx.stroke));
      expect(ctx.lineWidth).toBeGreaterThan(0);
    });

    it('2048 échantillons → 1 moveTo + 2047 lineTo, dernier point au bord droit', () => {
      const d = new Uint8Array(2048).fill(128);
      drawOscilloscope(ctx, 600, 160, d);
      expect(ctx.moveTo).toHaveBeenCalledTimes(1);
      expect(ctx.lineTo).toHaveBeenCalledTimes(2047);
      expect(ctx.lineTo.mock.calls[2046][0]).toBeCloseTo(600, 9);
    });

    it('un seul échantillon : pas de NaN', () => {
      drawOscilloscope(ctx, 100, 100, [255]);
      expect(ctx.moveTo).toHaveBeenCalledWith(0, 100);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
    });

    it('aucun échantillon → efface seulement', () => {
      drawOscilloscope(ctx, 100, 100, []);
      expect(ctx.clearRect).toHaveBeenCalledTimes(1);
      expect(ctx.stroke).not.toHaveBeenCalled();
    });
  });

  describe('drawIdle', () => {
    it('efface puis trace la ligne médiane', () => {
      drawIdle(ctx, 200, 100);
      expect(ctx.clearRect).toHaveBeenCalledWith(0, 0, 200, 100);
      expect(ctx.moveTo).toHaveBeenCalledWith(0, 50);
      expect(ctx.lineTo).toHaveBeenCalledWith(200, 50);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
      expect(order(ctx.clearRect)).toBeLessThan(order(ctx.stroke));
    });
  });
});
