/** Un pas d'historique : état avant/après et description lisible. */
export interface HistoryEntry<T> {
  before: T;
  after: T;
  label: string;
  /** Clé de regroupement (par défaut le libellé). */
  key?: string;
}

/** Nombre de pas conservés par défaut. */
export const HISTORY_LIMIT = 50;
/** Fenêtre de regroupement des mouvements continus (ms). */
export const HISTORY_GROUP_MS = 400;

/**
 * Pile Annuler/Rétablir bornée, indépendante d'Angular.
 * Deux changements consécutifs de même clé (même potard, même bande…) à moins de `groupMs` l'un de l'autre forment un seul pas
 * (un geste de potard = un pas).
 */
export class UndoHistory<T> {
  private undoStack: HistoryEntry<T>[] = [];
  private redoStack: HistoryEntry<T>[] = [];
  private lastAt = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly limit = HISTORY_LIMIT,
    private readonly groupMs = HISTORY_GROUP_MS,
  ) {}

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get size(): number {
    return this.undoStack.length;
  }

  /** Enregistre un changement ; vide la pile Rétablir. */
  record(before: T, after: T, label: string, now: number, key: string = label): void {
    const top = this.undoStack.at(-1);
    if (top && (top.key ?? top.label) === key && now - this.lastAt < this.groupMs) {
      top.after = after;
    } else {
      this.undoStack.push({ before, after, label, key });
      if (this.undoStack.length > this.limit) {
        this.undoStack.shift();
      }
    }
    this.lastAt = now;
    this.redoStack = [];
  }

  /** Dépile le dernier pas (à restaurer : `before`), ou null. */
  undo(): HistoryEntry<T> | null {
    const entry = this.undoStack.pop() ?? null;
    if (entry) {
      this.redoStack.push(entry);
    }
    this.lastAt = Number.NEGATIVE_INFINITY;
    return entry;
  }

  /** Rejoue le dernier pas annulé (à restaurer : `after`), ou null. */
  redo(): HistoryEntry<T> | null {
    const entry = this.redoStack.pop() ?? null;
    if (entry) {
      this.undoStack.push(entry);
    }
    this.lastAt = Number.NEGATIVE_INFINITY;
    return entry;
  }

  /** Vide les deux piles. */
  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.lastAt = Number.NEGATIVE_INFINITY;
  }
}
