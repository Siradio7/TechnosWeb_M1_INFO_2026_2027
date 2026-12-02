/** Palette accordée au thème « studio sombre ». */
const PALETTE = ['#F5A524', '#FFC35C', '#E0567A', '#6D5BFF', '#2DD4BF', '#1E3A8A', '#3B0A45'] as const;

/** Hachage FNV-1a 32 bits (déterministe, non signé). */
function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Style d'une pochette générée : fond CSS et couleur d'accent. */
export interface CoverStyle {
  background: string;
  accent: string;
}

/**
 * Calcule de façon déterministe le fond d'une pochette à partir d'une graine (id du morceau) :
 * une recette parmi six (conique, radiale, linéaire) à 2–3 couleurs de la palette, angle dérivé du hachage.
 */
export function coverStyle(seed: string): CoverStyle {
  const h = fnv1a(seed);
  const pick = (shift: number) => PALETTE[(h >>> shift) % PALETTE.length];
  const a = pick(0);
  let b = pick(5);
  if (b === a) b = PALETTE[(PALETTE.indexOf(a) + 3) % PALETTE.length];
  let c = pick(10);
  if (c === a || c === b) c = PALETTE[(PALETTE.indexOf(b) + 2) % PALETTE.length];
  const angle = (h >>> 15) % 360;
  const x = 20 + ((h >>> 3) % 60);
  const y = 20 + ((h >>> 9) % 60);
  const recipes = [
    `conic-gradient(from ${angle}deg at ${x}% ${y}%, ${a}, ${b}, ${c}, ${a})`,
    `radial-gradient(circle at ${x}% ${y}%, ${a} 0%, ${b} 55%, ${c} 100%)`,
    `linear-gradient(${angle}deg, ${a}, ${b})`,
    `linear-gradient(${angle}deg, ${a} 0%, ${b} 50%, ${c} 100%)`,
    `radial-gradient(circle at ${x}% ${y}%, ${a} 0%, transparent 60%), linear-gradient(${angle}deg, ${b}, ${c})`,
    `conic-gradient(from ${angle}deg, ${a}, ${b}, ${a})`,
  ];
  return { background: recipes[(h >>> 20) % recipes.length], accent: a };
}
