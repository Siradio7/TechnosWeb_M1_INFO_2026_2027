import { RepeatMode } from '../../shared/services/player.service';

/** Libellé accessible du mode de répétition (barre de lecture et vue « En cours » mobile). */
export function repeatLabel(r: RepeatMode): string {
  return r === 'off'
    ? 'Répétition : désactivée'
    : r === 'all'
      ? 'Répétition : toute la file'
      : 'Répétition : ce morceau';
}
