/** Formate une vitesse de lecture à la française (ex. « ×0,85 »). */
export function formatRate(rate: number): string {
  return `×${rate.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}`;
}
