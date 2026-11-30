/** Sous-ensemble du contexte 2D utilisé par les fonctions de dessin. */
export type VisualizerContext = Pick<
  CanvasRenderingContext2D,
  'clearRect' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'
> & {
  fillStyle: CanvasRenderingContext2D['fillStyle'];
  strokeStyle: CanvasRenderingContext2D['strokeStyle'];
  lineWidth: number;
};

/** Couleur principale du thème. */
const THEME_COLOR = '#F5A524';
/** Couleur de la ligne de repos (élément éteint). */
const IDLE_COLOR = '#3A4049';

/** Dessine une barre verticale par valeur (dans [0, 1]). */
export function drawSpectrum(
  ctx: VisualizerContext,
  width: number,
  height: number,
  bars: readonly number[],
): void {
  ctx.clearRect(0, 0, width, height);
  if (bars.length === 0) return;
  const slot = width / bars.length;
  const gap = slot > 4 ? 2 : 1;
  const barWidth = Math.max(1, slot - gap);
  ctx.fillStyle = THEME_COLOR;
  for (let i = 0; i < bars.length; i++) {
    const h = Math.max(0, Math.min(1, bars[i])) * height;
    ctx.fillRect(i * slot, height - h, barWidth, h);
  }
}

/** Trace la forme d'onde (octets centrés sur 128). */
export function drawOscilloscope(
  ctx: VisualizerContext,
  width: number,
  height: number,
  timeDomainData: ArrayLike<number>,
): void {
  ctx.clearRect(0, 0, width, height);
  const n = timeDomainData.length;
  if (n === 0) return;
  ctx.strokeStyle = THEME_COLOR;
  ctx.lineWidth = 2;
  ctx.beginPath();
  const step = n > 1 ? width / (n - 1) : 0;
  for (let i = 0; i < n; i++) {
    const y = (timeDomainData[i] / 255) * height;
    if (i === 0) ctx.moveTo(0, y);
    else ctx.lineTo(i * step, y);
  }
  ctx.stroke();
}

/** État à l'arrêt : ligne médiane. */
export function drawIdle(ctx: VisualizerContext, width: number, height: number): void {
  ctx.clearRect(0, 0, width, height);
  ctx.strokeStyle = IDLE_COLOR;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, height / 2);
  ctx.lineTo(width, height / 2);
  ctx.stroke();
}
