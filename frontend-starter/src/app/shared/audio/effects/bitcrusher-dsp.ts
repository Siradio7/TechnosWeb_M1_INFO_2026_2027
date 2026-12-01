/**
 * Traitement numérique du bitcrusher.
 * Ces fonctions sont PURES et AUTONOMES : leur code source est injecté tel quel dans
 * l'AudioWorklet via `Function.prototype.toString()`. Elles ne doivent donc référencer
 * aucun symbole extérieur à leur propre corps (pas d'import, pas d'appel à une autre fonction
 * du module : la quantification est passée en paramètre à `crushBlock`).
 */

/**
 * Quantifie un échantillon sur `bits` bits (bornés à [1, 16]) dans [−1, 1] ; NaN → 0.
 * Grille symétrique « mid-tread » : 0 est un niveau exact, donc le silence reste silencieux
 * (pas de décalage continu ni de claquement), et 1 bit donne les trois niveaux −1, 0 et 1.
 */
export function quantize(sample: number, bits: number): number {
  if (Number.isNaN(sample) || Number.isNaN(bits)) {
    return 0;
  }
  const b = Math.min(16, Math.max(1, Math.round(bits)));
  const half = Math.max(1, Math.pow(2, b - 1));
  const s = Math.min(1, Math.max(-1, sample));
  const q = Math.round(s * half) / half;
  // `+ 0` évite de renvoyer −0.
  return Math.min(1, Math.max(-1, q)) + 0;
}

/**
 * Réduit la résolution d'un bloc : maintien d'échantillon (un nouvel échantillon tous les
 * `downsample` échantillons, borné à [1, 64]) puis quantification par `q`.
 * `state` conserve l'échantillon maintenu et le compteur d'un bloc à l'autre.
 */
export function crushBlock(
  input: Float32Array,
  output: Float32Array,
  bits: number,
  downsample: number,
  state: { hold: number; counter: number },
  q: (s: number, b: number) => number,
): void {
  const ds = Number.isNaN(downsample) ? 1 : Math.min(64, Math.max(1, Math.round(downsample)));
  const n = Math.min(input.length, output.length);
  for (let i = 0; i < n; i++) {
    if (state.counter <= 0 || state.counter >= ds) {
      state.hold = q(input[i], bits);
      state.counter = 0;
    }
    state.counter++;
    output[i] = state.hold;
  }
}

/** Construit le code source JavaScript du processeur AudioWorklet du bitcrusher. */
export function buildBitcrusherWorkletSource(): string {
  return `
const quantize = (${quantize.toString()});
const crushBlock = (${crushBlock.toString()});
class BitcrusherProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits', minValue: 1, maxValue: 16, defaultValue: 8, automationRate: 'k-rate' },
      { name: 'downsample', minValue: 1, maxValue: 64, defaultValue: 4, automationRate: 'k-rate' },
    ];
  }
  constructor() {
    super();
    this.states = [];
    this.alive = true;
    // Message « stop » envoyé par l'effet libéré : process() renvoie false et le navigateur libère le processeur.
    this.port.onmessage = (e) => { if (e.data === 'stop') this.alive = false; };
  }
  process(inputs, outputs, parameters) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    const bits = parameters.bits[0];
    const ds = parameters.downsample[0];
    for (let c = 0; c < output.length; c++) {
      const out = output[c];
      const inp = input[c] || input[0];
      if (!inp) { out.fill(0); continue; }
      if (!this.states[c]) this.states[c] = { hold: 0, counter: 0 };
      crushBlock(inp, out, bits, ds, this.states[c], quantize);
    }
    return this.alive;
  }
}
registerProcessor('sillon-bitcrusher', BitcrusherProcessor);
`;
}
