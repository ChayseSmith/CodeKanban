import { expect, it } from 'vitest';
import { updateAudit, auditOwnerBoard, type AuditBoard, type AuditState } from '../auditHistory';
import { newCard } from '../kanban/models/kanban';
const source = (id = 'board'): AuditBoard => ({
  id,
  label: id,
  board: {
    lists: [
      { id: 'first', title: 'First', cards: [{ ...newCard('card', 'first'), title: 'Story' }] },
      { id: 'last', title: 'Last', cards: [] },
    ],
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  },
});
const empty: AuditState = { boards: [], entries: [] };
it('baselines existing boards without inventing creation timestamps and imports stored moves', () => {
  const board = source();
  board.board.lists[0].cards[0].columnHistory = [
    { at: '2026-11-01T12:00:00Z', fromColumnId: 'a', fromColumnTitle: 'A', toColumnId: 'b', toColumnTitle: 'B' },
  ];
  const state = updateAudit(empty, [board]);
  expect(state.entries).toHaveLength(1);
  expect(state.entries[0].at).toBe('2026-11-01T12:00:00Z');
  expect(updateAudit(state, [board]).entries).toHaveLength(1);
});
it('records edits, task completion, parent changes, moves, archive and deletion with preserved snapshots', () => {
  let board = source();
  let state = updateAudit(empty, [board]);
  board = structuredClone(board);
  board.board.lists[0].cards[0].title = 'New title';
  board.board.lists[0].cards[0].checkboxes.push({ id: 'task', title: 'Task', checked: false });
  state = updateAudit(state, [board], '2026-11-12T10:00:00Z');
  expect(state.entries[0].action).toContain('Title changed');
  expect(state.entries[0].action).toContain('Added 1 task');
  board.board.lists[0].cards[0].checkboxes[0].checked = true;
  state = updateAudit(state, [board]);
  expect(state.entries.at(-1)!.action).toContain('Completed 1 task');
  expect(state.entries[0].card!.checkboxes[0].checked).toBe(false);
  const card = board.board.lists[0].cards.pop()!;
  card.listId = 'last';
  board.board.lists[1].cards.push(card);
  state = updateAudit(state, [board]);
  expect(state.entries.at(-1)!.action).toContain('Moved: First');
  board.board.archive.cards.push(board.board.lists[1].cards.pop()!);
  state = updateAudit(state, [board]);
  expect(state.entries.at(-1)!.action).toContain('Archived');
  board.board.archive.cards = [];
  state = updateAudit(state, [board]);
  expect(state.entries.at(-1)!.card!.title).toBe('New title');
});
it('combines a transfer between boards into one move event and does not confuse duplicate IDs', () => {
  const first = source('first'),
    second = source('second');
  second.board.lists[0].cards = [];
  const state = updateAudit(empty, [first, second]);
  second.board.lists[0].cards.push(first.board.lists[0].cards.pop()!);
  const after = updateAudit(state, [first, second]);
  expect(after.entries).toHaveLength(1);
  expect(after.entries[0].action).toContain('Moved board:');
  expect(after.entries[0].boardId).toBe('second');
});

it('persists the baseline and journal across reloads and records the first new board in an empty workspace', () => {
  const baseline = JSON.parse(JSON.stringify(updateAudit(empty, [])));
  const next = updateAudit(baseline, [source()]);
  expect(next.entries.some((entry) => entry.action.includes('Board created'))).toBe(true);
  const saved = JSON.parse(JSON.stringify(next));
  expect(updateAudit(saved, [source()]).entries).toEqual(next.entries);
});

it('follows a moved item to its current board even if other boards reuse its ID', () => {
  const first = source('first'),
    second = source('second');
  second.board.lists[0].cards = [];
  let state = updateAudit(empty, [first, second]);
  first.board.lists[0].cards[0].title = 'Edited';
  state = updateAudit(state, [first, second], '2026-11-12T10:00:00Z');
  const event = state.entries[0];
  second.board.lists[0].cards.push(first.board.lists[0].cards.pop()!);
  state = updateAudit(state, [first, second], '2026-11-12T11:00:00Z');
  expect(auditOwnerBoard(event, state.entries)).toBe('second');
});

it('caps the global journal at 1000 by default, retaining the newest timestamps across boards', () => {
  const entries = Array.from({ length: 1100 }, (_, index) => ({
    id: String(index),
    at: new Date(index * 1000).toISOString(),
    boardId: index % 2 ? 'a' : 'b',
    boardLabel: 'Board',
    action: 'Changed',
    column: 'First',
  })).reverse();
  const state = updateAudit({ initialized: true, boards: [], entries }, []);
  expect(state.entries).toHaveLength(1000);
  expect(state.entries[0].id).toBe('100');
  expect(state.entries.at(-1)!.id).toBe('1099');
  expect(entries).toHaveLength(1100);
  const reduced = updateAudit(state, [], undefined, 2);
  expect(reduced.entries.map((entry) => entry.id)).toEqual(['1098', '1099']);
  expect(updateAudit(reduced, [], undefined, 2000).entries).toHaveLength(2);
});
it('caps newly recorded changes without truncating per-story history', () => {
  const board = source();
  board.board.lists[0].cards[0].columnHistory = Array.from({ length: 10 }, (_, index) => ({
    at: new Date(index * 1000).toISOString(),
    fromColumnId: 'first',
    fromColumnTitle: 'First',
    toColumnId: 'last',
    toColumnTitle: 'Last',
  }));
  const initial = updateAudit(empty, [board], undefined, 2);
  const changed = structuredClone(board);
  changed.board.lists[0].cards[0].title = 'Updated';
  const result = updateAudit(initial, [changed], '2026-11-13T12:00:00Z', 2);
  expect(result.entries).toHaveLength(2);
  expect(result.entries.at(-1)!.action).toContain('Title changed');
  expect(result.boards[0].board.lists[0].cards[0].columnHistory).toHaveLength(10);
});

it('emits all new log events before retention truncation and skips imported historical moves', () => {
  const board = source();
  board.board.lists[0].cards[0].columnHistory = [
    {
      at: '2026-11-01T00:00:00Z',
      fromColumnId: 'first',
      fromColumnTitle: 'First',
      toColumnId: 'last',
      toColumnTitle: 'Last',
    },
  ];
  const collected: string[] = [];
  const baseline = updateAudit(empty, [board], '2026-11-13T00:00:00Z', 1, (entry) => collected.push(entry.action));
  expect(collected).toEqual([]);
  const changed = structuredClone(board);
  changed.board.lists[0].cards.push(
    { ...newCard('second', 'first'), title: 'Second' },
    { ...newCard('third', 'first'), title: 'Third' }
  );
  const state = updateAudit(baseline, [changed], '2026-11-13T01:00:00Z', 1, (entry) => collected.push(entry.action));
  expect(state.entries).toHaveLength(1);
  expect(collected).toHaveLength(2);
});
