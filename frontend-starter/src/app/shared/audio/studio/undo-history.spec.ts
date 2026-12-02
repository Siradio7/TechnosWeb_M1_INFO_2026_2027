import { describe, expect, it } from 'vitest';
import { UndoHistory } from './undo-history';

describe('UndoHistory', () => {
  it('annule puis rétablit ; vide au départ', () => {
    const h = new UndoHistory<number>();
    expect(h.canUndo).toBe(false);
    expect(h.undo()).toBeNull();
    h.record(0, 1, 'a', 0);
    expect(h.canUndo).toBe(true);
    expect(h.undo()!.before).toBe(0);
    expect(h.canRedo).toBe(true);
    expect(h.redo()!.after).toBe(1);
    expect(h.canRedo).toBe(false);
  });

  it('regroupe les changements de même libellé dans la fenêtre (un geste = un pas)', () => {
    const h = new UndoHistory<number>(50, 400);
    h.record(0, 1, 'potard', 0);
    h.record(1, 2, 'potard', 100);
    h.record(2, 3, 'potard', 450); // 350 ms après le précédent
    expect(h.size).toBe(1);
    expect(h.undo()).toMatchObject({ before: 0, after: 3, label: 'potard' });
  });

  it('nouveau pas après la fenêtre ou avec un autre libellé', () => {
    const h = new UndoHistory<number>(50, 400);
    h.record(0, 1, 'a', 0);
    h.record(1, 2, 'a', 500);
    h.record(2, 3, 'b', 550);
    expect(h.size).toBe(3);
  });

  it('un nouvel enregistrement vide Rétablir ; après annulation, pas de fusion', () => {
    const h = new UndoHistory<number>(50, 400);
    h.record(0, 1, 'a', 0);
    h.undo();
    h.record(0, 5, 'a', 10);
    expect(h.canRedo).toBe(false);
    expect(h.size).toBe(1);
    expect(h.undo()!.after).toBe(5);
  });

  it('borne la pile en oubliant les plus anciens pas', () => {
    const h = new UndoHistory<number>(3, 0);
    for (let i = 0; i < 5; i++) h.record(i, i + 1, 'x', i * 10);
    expect(h.size).toBe(3);
    h.undo();
    h.undo();
    expect(h.undo()!.before).toBe(2);
    expect(h.canUndo).toBe(false);
  });
});
