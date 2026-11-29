import { type Card, type Kanban } from './kanban/models/kanban';

export type WorkItem = {
  boardId: string;
  boardLabel: string;
  listId: string;
  listTitle: string;
  card: Card;
  archived: boolean;
};
export type CardTarget = { listId: string; cardId: string; archived: boolean; reveal?: boolean };
export type SidebarSections = { board: boolean; tasks: boolean };

export function indexWorkItems(boardId: string, boardLabel: string, board: Kanban): WorkItem[] {
  const active = board.lists.flatMap((list) =>
    list.cards.map((card) => ({
      boardId,
      boardLabel,
      listId: list.id,
      listTitle: list.title,
      card,
      archived: false,
    }))
  );
  return [
    ...active,
    ...board.archive.cards.map((card) => ({
      boardId,
      boardLabel,
      listId: card.listId,
      listTitle:
        board.lists.find((list) => list.id === card.listId)?.title ??
        board.archive.lists.find((list) => list.id === card.listId)?.title ??
        'Archive',
      card,
      archived: true,
    })),
  ];
}

export const workItemKey = (item: WorkItem) => JSON.stringify([item.boardId, item.listId, item.card.id, item.archived]);

const fieldValues = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return Object.values(value).map(fieldValues).join(' ');
  return String(value);
};

export function searchWorkItems(items: WorkItem[], query: string): WorkItem[] {
  const terms = query.normalize('NFKC').toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = fieldValues(item).normalize('NFKC').toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

export function sortedWorkItems(items: WorkItem[]): WorkItem[] {
  return [...items].sort(
    (a, b) =>
      a.card.title.localeCompare(b.card.title, undefined, { numeric: true, sensitivity: 'base' }) ||
      a.boardLabel.localeCompare(b.boardLabel) ||
      workItemKey(a).localeCompare(workItemKey(b))
  );
}

export function tasklessWorkItems(items: WorkItem[]): WorkItem[] {
  return sortedWorkItems(items).filter((item) => !item.card.checkboxes.some((task) => !task.checked));
}

export function groupedTasks(items: WorkItem[]) {
  return sortedWorkItems(items)
    .filter((item) => item.card.checkboxes.length > 0)
    .map((item) => ({
      item,
      tasks: item.card.checkboxes
        .map((task, order) => ({ ...task, order }))
        .sort((a, b) => Number(a.checked) - Number(b.checked) || a.order - b.order),
    }));
}
