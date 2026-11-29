import { type Card, type Kanban } from './models/kanban';
import { vscode } from '../vscode';

type Fields = { checked?: boolean; title?: string };
type Change = { requestId: string; boardId: string; listId: string; cardId: string; taskId: string; fields: Fields };
let currentBoard = '';
let nextId = 0;
const pending = new Map<string, Change>();
const key = (change: Pick<Change, 'boardId' | 'cardId' | 'taskId'>) => JSON.stringify([change.boardId, change.cardId, change.taskId]);
export const setTaskBoard = (boardId?: string) => { currentBoard = boardId ?? ''; };
export function queueTaskUpdate(boardId: string | undefined, listId: string, cardId: string, taskId: string, fields: Fields) {
  const target = boardId ?? currentBoard;
  const change = { requestId: `${Date.now()}-${++nextId}`, boardId: target, listId, cardId, taskId, fields };
  const previous = pending.get(key(change));
  pending.set(key(change), { ...change, fields: { ...previous?.fields, ...fields } });
  vscode.postMessage({ type: 'queue-task-update', ...change });
}
export function acknowledgeTaskUpdates(requests: string[]) {
  const completed = new Set(requests);
  for (const [id, change] of pending) if (completed.has(change.requestId)) pending.delete(id);
}
export function applyPendingCardUpdates(boardId: string, card: Card): Card {
  const updates = [...pending.values()].filter((change) => change.boardId === boardId && change.cardId === card.id);
  if (!updates.length) return card;
  return { ...card, checkboxes: card.checkboxes.map((task) => {
    const change = updates.find((item) => item.taskId === task.id);
    return change ? { ...task, ...change.fields } : task;
  }) };
}
export function applyPendingTaskUpdates(boardId: string | undefined, board: Kanban): Kanban {
  const updates = [...pending.values()].filter((change) => change.boardId === (boardId ?? currentBoard));
  if (!updates.length) return board;
  return { ...board, lists: board.lists.map((list) => ({ ...list, cards: list.cards.map((card) => ({
    ...card, checkboxes: card.checkboxes.map((task) => {
      const change = updates.find((item) => item.cardId === card.id && item.taskId === task.id);
      return change ? { ...task, ...change.fields } : task;
    }),
  })) })) };
}
