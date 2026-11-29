import { uuid } from '../utils';
import { type Card, type Kanban, type List } from './kanban';

export function canParent(lists: List[], cardId: string, parentId: string): boolean {
  const cards = lists.flatMap((list) => list.cards);
  const visited = new Set([cardId]);
  let current: string | undefined = parentId;
  while (current) {
    if (visited.has(current)) return false;
    visited.add(current);
    const matches = cards.filter((card) => card.id === current);
    if (matches.length !== 1) return false;
    current = matches[0].parentId;
  }
  return true;
}

export function setParent(lists: List[], cardId: string, parentId?: string): List[] {
  if (parentId && !canParent(lists, cardId, parentId)) return lists;
  if (lists.flatMap((list) => list.cards).filter((card) => card.id === cardId).length !== 1) return lists;
  return lists.map((list) => ({
    ...list,
    cards: list.cards.map((card) => (card.id === cardId ? { ...card, parentId } : card)),
  }));
}

export function detachChildren(board: Kanban, parentId: string): Kanban {
  const detach = (card: Card) => (card.parentId === parentId ? { ...card, parentId: undefined } : card);
  return {
    ...board,
    lists: board.lists.map((list) => ({ ...list, cards: list.cards.map(detach) })),
    archive: { ...board.archive, cards: board.archive.cards.map(detach) },
  };
}

export function canConvertWorkItemToTask(board: Kanban, cardId: string): boolean {
  const active = board.lists.flatMap((list) => list.cards);
  const matches = active.filter((card) => card.id === cardId);
  const card = matches[0];
  return (
    matches.length === 1 &&
    !!card.parentId &&
    card.parentId !== card.id &&
    active.filter((parent) => parent.id === card.parentId).length === 1 &&
    card.checkboxes.length === 0 &&
    ![...active, ...board.archive.cards].some((child) => child.parentId === cardId)
  );
}

export function convertWorkItemToTask(board: Kanban, cardId: string): Kanban {
  if (!canConvertWorkItemToTask(board, cardId)) return board;
  const card = board.lists.flatMap((list) => list.cards).find((card) => card.id === cardId)!;
  const task = {
    id: uuid(),
    title: card.title,
    checked: board.lists[board.lists.length - 1].cards.some((item) => item.id === cardId),
  };
  return {
    ...board,
    lists: board.lists.map((list) => ({
      ...list,
      cards: list.cards
        .filter((item) => item.id !== cardId)
        .map((item) => (item.id === card.parentId ? { ...item, checkboxes: [...item.checkboxes, task] } : item)),
    })),
  };
}
