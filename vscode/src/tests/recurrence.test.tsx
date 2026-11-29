// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  newCard,
  moveCardAcrossList,
  moveAllCardsToList,
  moveCard,
  spawnRecurringIterations,
  fromJson,
  toJson,
  type List,
  type Kanban,
} from '../kanban/models/kanban';
import { RecurrenceField } from '../kanban/components/RecurrenceField';
import { WorkItemReferences } from '../kanban/components/WorkItemReferences';
import { emptyQuery, applyQuery, matchesQuery } from '../kanban/workItemQuery';
vi.mock('../vscode', () => ({ vscode: { postMessage: vi.fn() } }));
afterEach(cleanup);
const fixture = (): List[] => [
  {
    id: 'todo',
    title: 'To Do',
    cards: [
      {
        ...newCard('test', 'todo'),
        title: 'test',
        description: 'Same description',
        recurring: true,
        parentId: 'parent',
        checkboxes: [{ id: 'task', title: 'Repeat task', checked: true }],
        reminders: [{ id: 'alarm', kind: 'duration', at: '2026-12-01T10:00:00Z' }],
        priority: -1,
        difficultyEstimation: 4,
      },
    ],
  },
  { id: 'doing', title: 'Doing', cards: [{ ...newCard('parent', 'doing'), title: 'Parent' }] },
  { id: 'done', title: 'Done', cards: [] },
];
it('creates iterations 1 and 2, keeps the completed originals, and resets tasks with independent identities', () => {
  const original = fixture();
  const first = moveCardAcrossList(original, 'todo', 0, 'done', 0);
  const successor = first[0].cards[0];
  expect(successor).toMatchObject({
    title: 'test',
    description: 'Same description',
    recurring: true,
    iteration: 1,
    parentId: 'parent',
    priority: -1,
    difficultyEstimation: 4,
    checkboxes: [{ title: 'Repeat task', checked: false }],
  });
  expect(successor.id).not.toBe('test');
  expect(successor.checkboxes[0].id).not.toBe('task');
  expect(successor.reminders).toEqual([{ id: expect.any(String), kind: 'duration', at: '2026-12-01T10:00:00Z' }]);
  expect(successor.reminders![0].id).not.toBe('alarm');
  expect(successor.columnHistory).toEqual(first[2].cards[0].columnHistory);
  expect(first[2].cards[0]).toMatchObject({
    id: 'test',
    iteration: 0,
    recurrenceNextId: successor.id,
    checkboxes: [{ checked: true }],
  });
  expect(original[0].cards[0].recurrenceNextId).toBeUndefined();
  const second = moveCardAcrossList(first, 'todo', 0, 'done', 1);
  expect(second[0].cards[0]).toMatchObject({ title: 'test', iteration: 2, recurring: true });
  expect(second[2].cards.map((card) => card.iteration)).toEqual([0, 1]);
});
it('does not create successors for ordinary moves, sorting, reordering, single-column boards, or completed items completed again', async () => {
  const start = fixture();
  const middle = moveCardAcrossList(start, 'todo', 0, 'doing', 0);
  expect(middle.flatMap((list) => list.cards)).toHaveLength(2);
  expect(moveCard(start, 'todo', 0, 0)[0].cards).toHaveLength(1);
  expect(moveCardAcrossList(start, 'todo', 0, 'todo', 0)[0].cards).toHaveLength(1);
  const completed = moveCardAcrossList(start, 'todo', 0, 'done', 0);
  const board: Kanban = { lists: completed, archive: { lists: [], cards: [] }, settings: { labels: [] } };
  const decoded = await fromJson(toJson(board));
  const reopened = moveCardAcrossList(decoded.lists, 'done', 0, 'doing', 0);
  const again = moveCardAcrossList(reopened, 'doing', 0, 'done', 0);
  expect(again[0].cards).toHaveLength(1);
  expect(spawnRecurringIterations([start[0]], new Set(['test']))[0].cards).toHaveLength(1);
  start[0].cards[0].recurring = false;
  expect(moveCardAcrossList(start, 'todo', 0, 'done', 0)[0].cards).toHaveLength(0);
});
it('copies descendants and archived child relations without moving the original family', () => {
  const start = fixture();
  start[1].cards.push(
    { ...newCard('child', 'doing'), title: 'Child', parentId: 'test' },
    { ...newCard('grandchild', 'doing'), title: 'Grandchild', parentId: 'child' }
  );
  const archived = [{ ...newCard('archived', 'done'), title: 'Archived child', parentId: 'test' }];
  const result = moveCardAcrossList(start, 'todo', 0, 'done', 0, archived);
  const [root, child, archivedChild, grandchild] = result[0].cards;
  expect(root).toMatchObject({ title: 'test', iteration: 1, parentId: 'parent' });
  expect(child).toMatchObject({ title: 'Child', parentId: root.id, iteration: 1 });
  expect(archivedChild).toMatchObject({ title: 'Archived child', parentId: root.id, iteration: 1 });
  expect(grandchild).toMatchObject({ title: 'Grandchild', parentId: child.id, iteration: 1 });
  expect(result[1].cards.find((card) => card.id === 'child')!.parentId).toBe('test');
  expect(archived[0].parentId).toBe('test');
});
it('copies all descendant data and advances non-recurring child iterations with the parent', () => {
  const start = fixture();
  const originalChild = {
    ...newCard('child', 'doing'), title: 'Child', parentId: 'test', recurring: false, iteration: 3,
    description: 'Child details', deadline: '2027-01-02', storyPoints: 5, priority: 2,
    userPreference: 12, difficultyEstimation: 8, adoWorkItem: 123, smItem: 'RITM123',
    labels: [{ id: 'label', title: 'Label', color: '#61bd4f' as const }],
    checkboxes: [{ id: 'task', title: 'Done task', checked: true }, { id: 'task2', title: 'Open task', checked: false }],
    comments: [{ id: 'comment', comment: 'Keep this' }],
    reminders: [{ id: 'reminder', kind: 'scheduled' as const, at: '2027-01-02T12:00:00Z', notifiedAt: '2027-01-01T12:00:00Z' }],
    bookmarks: [{ id: 'bookmark', uri: 'file:///example', line: 2, character: 3, title: 'Reference' }],
    columnHistory: [{ at: '2026-01-01', fromColumnId: 'todo', fromColumnTitle: 'To Do', toColumnId: 'doing', toColumnTitle: 'Doing' }],
  };
  start[1].cards.push(originalChild, { ...newCard('grandchild', 'doing'), title: 'Grandchild', parentId: 'child' });
  const first = moveCardAcrossList(start, 'todo', 0, 'done', 0);
  const [parent, child, grandchild] = first[0].cards;
  expect(child).toMatchObject({ ...originalChild, id: expect.any(String), listId: 'todo', parentId: parent.id, iteration: 4,
    checkboxes: [{ id: expect.any(String), title: 'Done task', checked: false }, { id: expect.any(String), title: 'Open task', checked: false }],
    comments: [{ id: expect.any(String), comment: 'Keep this' }],
    reminders: [{ ...originalChild.reminders[0], id: expect.any(String) }],
    bookmarks: [{ ...originalChild.bookmarks[0], id: expect.any(String) }],
  });
  expect(child.id).not.toBe(originalChild.id);
  expect(child.checkboxes[0].id).not.toBe('task');
  expect(child.comments[0].id).not.toBe('comment');
  expect(child.reminders![0].id).not.toBe('reminder');
  expect(child.bookmarks![0].id).not.toBe('bookmark');
  expect(grandchild).toMatchObject({ parentId: child.id, iteration: 1, listId: 'todo' });
  expect(first[1].cards.find((card) => card.id === 'child')).toEqual(originalChild);
  const second = moveCardAcrossList(first, 'todo', 0, 'done', 1);
  expect(second[0].cards.filter((card) => card.title === 'Child').map((card) => card.iteration)).toEqual([4, 5]);
  const newParent = second[0].cards.find((card) => card.title === 'test')!;
  const newChild = second[0].cards.find((card) => card.title === 'Child' && card.iteration === 5)!;
  expect(newChild.parentId).toBe(newParent.id);
});

it('handles bulk completion without creating a recurring child twice', () => {
  const start = fixture();
  start[0].cards.push({ ...newCard('child', 'todo'), title: 'Child', parentId: 'test', recurring: true });
  const result = moveAllCardsToList(start, start[0], start[2]);
  expect(result[0].cards.map((card) => card.title)).toEqual(['test', 'Child']);
  expect(result[0].cards[1].parentId).toBe(result[0].cards[0].id);
  expect(result[2].cards.map((card) => card.recurrenceNextId)).toEqual(result[0].cards.map((card) => card.id));
  expect(spawnRecurringIterations(result, new Set(['test', 'child']))).toBe(result);
});
it('edits the recurring checkbox and shows iteration 0 then the saved iteration on the card', () => {
  const onChange = vi.fn();
  const view = render(
    <>
      <RecurrenceField card={{}} onChange={onChange} />
      <WorkItemReferences card={{ recurring: true }} />
    </>
  );
  const checkbox = screen.getByRole('checkbox', { name: 'Recurring' });
  expect((checkbox as HTMLInputElement).checked).toBe(false);
  fireEvent.click(checkbox);
  expect(onChange).toHaveBeenCalledWith({ recurring: true, iteration: 0 });
  expect(screen.getByText('Iteration: 0')).toBeTruthy();
  view.rerender(
    <>
      <RecurrenceField card={{ recurring: true, iteration: 2 }} onChange={onChange} />
      <WorkItemReferences card={{ recurring: true, iteration: 2 }} />
    </>
  );
  expect(screen.getByLabelText('Iteration').textContent).toBe('2');
  expect(screen.getByText('Iteration: 2')).toBeTruthy();
});
it('supports numeric iteration filtering and sorting and loads older boards', async () => {
  const card = { ...fixture()[0].cards[0], iteration: 2 };
  expect(
    matchesQuery({ card }, { ...emptyQuery(), rules: [{ field: 'iteration', operator: 'gte', value: '2' }] })
  ).toBe(true);
  expect(
    matchesQuery({ card }, { ...emptyQuery(), rules: [{ field: 'recurring', operator: 'eq', value: 'yes' }] })
  ).toBe(true);
  const cards = [card, { ...card, iteration: 10 }];
  expect(
    applyQuery(cards, (card) => ({ card }), { ...emptyQuery(), sort: 'iteration', direction: 'desc' })[0].iteration
  ).toBe(10);
  const board: Kanban = {
    lists: [{ id: 'old', title: 'Old', cards: [{ ...newCard('old', 'old'), title: 'Old' }] }],
    archive: { cards: [], lists: [] },
    settings: { labels: [] },
  };
  expect((await fromJson(toJson(board))).lists[0].cards[0].recurring).toBeUndefined();
});
