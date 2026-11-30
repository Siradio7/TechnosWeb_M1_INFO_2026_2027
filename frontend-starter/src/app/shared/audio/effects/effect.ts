/** Contrat commun à tous les effets du pédalier. */
export interface AudioEffect {
  /** Identifiant unique de l'instance. */
  readonly id: string;
  /** Nom affiché. */
  readonly name: string;
  /** Point d'entrée du signal. */
  readonly input: AudioNode;
  /** Point de sortie du signal. */
  readonly output: AudioNode;
  /** Déconnecte et libère tous les nœuds internes. */
  dispose(): void;
}

/** Fabrique un effet dans un contexte donné (temps réel ou OfflineAudioContext pour l'export). */
export type AudioEffectFactory = (ctx: BaseAudioContext) => AudioEffect;
