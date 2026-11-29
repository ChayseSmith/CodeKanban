import { effectiveDueDate } from './kanban/dueDate';
import { uuid } from './kanban/utils';
import { type Card, type Kanban } from './kanban/models/kanban';
export type AuditEntry = {
  ownerBoardId?: string;
  id: string;
  at: string;
  boardId: string;
  boardLabel: string;
  action: string;
  previousBoardId?: string;
  card?: Card;
  column: string;
};
export type AuditBoard = { id: string; label: string; board: Kanban };
export type AuditState = {
  initialized?: boolean;
  boards: AuditBoard[];
  entries: AuditEntry[];
};
type Item = { card: Card; column: string; listId: string; archived: boolean };
const items = (board: Kanban): Item[] => [
  ...board.lists.flatMap((list) =>
    list.cards.map((card) => ({ card, column: list.title, listId: list.id, archived: false }))
  ),
  ...board.archive.cards.map((card) => ({
    card,
    column:
      board.archive.lists.find((list) => list.id === card.listId)?.title ??
      board.lists.find((list) => list.id === card.listId)?.title ??
      'Archive',
    listId: card.listId,
    archived: true,
  })),
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
export function updateAudit(
  state: AuditState,
  boards: AuditBoard[],
  at = new Date().toISOString(),
  entryLimit = 1000,
  onEntry?: (entry: AuditEntry) => void
): AuditState {
  const entries = [...state.entries];
  const old = new Map(state.boards.map((board) => [board.id, board]));
  const removed: Array<{ board: AuditBoard; item: Item }> = [],
    added: Array<{ board: AuditBoard; item: Item }> = [];
  const append = (board: AuditBoard, item: Item | undefined, action: string, timestamp = at) => {
    const entry: AuditEntry = {
      id: uuid(),
      at: timestamp,
      boardId: board.id,
      boardLabel: board.label,
      action,
      card: item?.card,
      column: item?.column ?? '',
    };
    entries.push(entry);
    if (timestamp === at) onEntry?.(entry);
  };
  for (const board of boards) {
    const previous = old.get(board.id);
    if (!previous) {
      // Existing boards establish a baseline; import the move history already stored on cards.
      for (const item of items(board.board))
        for (const move of item.card.columnHistory ?? [])
          append(
            board,
            item,
            `Moved: ${move.fromColumnTitle} → ${move.toColumnTitle}${move.fromBoard && move.toBoard && move.fromBoard !== move.toBoard ? ' (between boards)' : ''}`,
            move.at
          );
      if (state.initialized || state.boards.length) append(board, undefined, 'Board created / discovered');
      if (state.initialized || state.boards.length)
        for (const item of items(board.board)) append(board, item, 'Created / newly discovered work item');
      continue;
    }
    const beforeItems = items(previous.board),
      afterItems = items(board.board);
    for (const item of beforeItems)
      if (!afterItems.some((candidate) => candidate.card.id === item.card.id)) removed.push({ board, item });
    for (const item of afterItems) {
      const before = beforeItems.find((candidate) => candidate.card.id === item.card.id);
      if (!before) {
        added.push({ board, item });
        continue;
      }
      const actions: string[] = [];
      if (before.archived !== item.archived) actions.push(item.archived ? 'Archived' : 'Restored');
      if (before.listId !== item.listId) actions.push(`Moved: ${before.column} → ${item.column}`);
      const names: Array<[keyof Card, string]> = [
        ['title', 'Title changed'],
        ['description', 'Description changed'],
        ['parentId', 'Parent changed'],
        ['labels', 'Labels changed'],
        ['comments', 'Comments changed'],
        ['reminders', 'Reminders changed'],
        ['storyPoints', 'Story points changed'],
        ['priority', 'Priority changed'],
        ['userPreference', 'User preference changed'],
        ['recurring', 'Recurrence changed'],
        ['iteration', 'Iteration changed'],
        ['difficultyEstimation', 'Difficulty estimation changed'],
        ['adoWorkItem', 'ADO link changed'],
        ['smItem', 'SM item changed'],
      ];
      if (effectiveDueDate(before.card)?.getTime() !== effectiveDueDate(item.card)?.getTime())
        actions.push('Due date changed');
      for (const [key, label] of names) if (!same(before.card[key], item.card[key])) actions.push(label);
      if (!same(before.card.checkboxes, item.card.checkboxes)) {
        const addedTasks = item.card.checkboxes.filter(
          (task) => !before.card.checkboxes.some((old) => old.id === task.id)
        );
        const deletedTasks = before.card.checkboxes.filter(
          (task) => !item.card.checkboxes.some((next) => next.id === task.id)
        );
        const completed = item.card.checkboxes.filter(
          (task) => task.checked && before.card.checkboxes.some((old) => old.id === task.id && !old.checked)
        );
        const reopened = item.card.checkboxes.filter(
          (task) => !task.checked && before.card.checkboxes.some((old) => old.id === task.id && old.checked)
        );
        if (addedTasks.length) actions.push(`Added ${addedTasks.length} task(s)`);
        if (deletedTasks.length) actions.push(`Deleted ${deletedTasks.length} task(s)`);
        if (completed.length) actions.push(`Completed ${completed.length} task(s)`);
        if (reopened.length) actions.push(`Reopened ${reopened.length} task(s)`);
        if (!addedTasks.length && !deletedTasks.length && !completed.length && !reopened.length)
          actions.push('Tasks edited / reordered');
      }
      if (actions.length) append(board, item, actions.join('; '));
    }
    const columnsBefore = previous.board.lists.map(({ cards, ...list }) => list);
    const columnsAfter = board.board.lists.map(({ cards, ...list }) => list);
    if (!same(columnsBefore, columnsAfter) || !same(previous.board.settings, board.board.settings))
      append(board, undefined, 'Board columns / settings changed');
    for (const list of board.board.lists) {
      const before = previous.board.lists.find((old) => old.id === list.id)?.cards.map((card) => card.id);
      const after = list.cards.map((card) => card.id);
      if (before && same([...before].sort(), [...after].sort()) && !same(before, after))
        append(
          board,
          items(board.board).find((item) => item.card.id === after.find((id, index) => before[index] !== id)),
          `Reordered work items in ${list.title}`
        );
    }
  }
  for (const removal of removed) {
    const matches = added.filter((addition) => addition.item.card.id === removal.item.card.id);
    if (matches.length === 1 && removed.filter((other) => other.item.card.id === removal.item.card.id).length === 1) {
      const addition = matches[0];
      append(
        addition.board,
        addition.item,
        `Moved board: ${removal.board.label} / ${removal.item.column} → ${addition.board.label} / ${addition.item.column}`
      );
      entries[entries.length - 1].previousBoardId = removal.board.id;
      added.splice(added.indexOf(addition), 1);
    } else append(removal.board, removal.item, 'Deleted / converted to task');
  }
  for (const addition of added) append(addition.board, addition.item, 'Created / converted to work item');
  for (const previous of state.boards)
    if (!boards.some((board) => board.id === previous.id)) {
      append(previous, undefined, 'Board removed from workspace');
      for (const item of items(previous.board)) append(previous, item, 'Work item no longer available in workspace');
    }
  const limit = Number.isSafeInteger(entryLimit) && entryLimit >= 1 ? entryLimit : 1000;
  const retained = entries.sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).slice(-limit);
  return JSON.parse(JSON.stringify({ initialized: true, boards, entries: retained })) as AuditState;
}

export function auditOwnerBoard(entry: AuditEntry, entries: AuditEntry[]): string {
  let boardId = entry.boardId;
  for (const event of [...entries].sort((a, b) => a.at.localeCompare(b.at))) {
    if (event.at >= entry.at && event.card?.id === entry.card?.id && event.previousBoardId === boardId)
      boardId = event.boardId;
  }
  return boardId;
}
