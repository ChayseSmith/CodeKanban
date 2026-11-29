import { convertWorkItemToTask, canConvertWorkItemToTask } from '../kanban/models/parent';
import { expect, it } from 'vitest';
import { fromJson, newCard, type Kanban } from '../kanban/models/kanban';
import { canParent, setParent, detachChildren } from '../kanban/models/parent';
const card = (id: string, parentId?: string) => ({ ...newCard(id, 'one'), title: id, parentId });
const lists = [{ id: 'one', title: 'One', cards: [card('a'), card('b', 'a'), card('c', 'b')] }];
it('sets and clears parents without changing other fields', () => {
  const updated = setParent(lists, 'c', 'a');
  expect(updated[0].cards[2]).toEqual({ ...lists[0].cards[2], parentId: 'a' });
  expect(setParent(updated, 'c')[0].cards[2].parentId).toBeUndefined();
  expect(lists[0].cards[2].parentId).toBe('b');
});
it('rejects self, descendants, missing targets and existing cycles', () => {
  for (const parentId of ['a', 'b', 'c', 'missing']) expect(setParent(lists, 'a', parentId)).toBe(lists);
  expect(canParent([{ ...lists[0], cards: [card('a'), card('b', 'c'), card('c', 'b')] }], 'a', 'b')).toBe(false);
});
it('detaches active and archived children when their parent leaves the board', () => {
  const board: Kanban = { lists, archive: { lists: [], cards: [card('archived', 'a')] }, settings: { labels: [] } };
  const result = detachChildren(board, 'a');
  expect(result.lists[0].cards[1].parentId).toBeUndefined();
  expect(result.lists[0].cards[2].parentId).toBe('b');
  expect(result.archive.cards[0].parentId).toBeUndefined();
});
it('round-trips parent IDs and accepts old boards with no parent', async () => {
  const board = { lists, archive: { lists: [], cards: [] }, settings: { labels: [] } };
  expect((await fromJson(JSON.stringify(board))).lists[0].cards[1].parentId).toBe('a');
  expect((await fromJson(JSON.stringify(board))).lists[0].cards[0].parentId).toBeUndefined();
});

it.each([false, true])(
  'converts a leaf work item with checked state based on its actual last-column position (%s)',
  (inLastColumn) => {
    const board: Kanban = {
      lists: [
        { id: 'one', title: 'One', cards: [card('parent')] },
        { id: 'two', title: 'Two', cards: [card('child', 'parent')] },
      ],
      archive: { lists: [], cards: [] },
      settings: { labels: [] },
    };
    if (!inLastColumn) board.lists.push({ id: 'last', title: 'Last', cards: [] });
    const result = convertWorkItemToTask(board, 'child');
    expect(result.lists[1].cards).toEqual([]);
    expect(result.lists[0].cards[0].checkboxes).toMatchObject([{ title: 'child', checked: inLastColumn }]);
    expect(board.lists[1].cards).toHaveLength(1);
    expect(convertWorkItemToTask(result, 'child')).toBe(result);
  }
);
it('rejects conversion with tasks, active or archived children, or no active parent', () => {
  const board: Kanban = {
    lists: [{ id: 'one', title: 'One', cards: [card('parent'), card('child', 'parent')] }],
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  };
  const variants = Array.from({ length: 5 }, () => structuredClone(board));
  variants[0].lists[0].cards[1].checkboxes.push({ id: 'done', title: 'Done', checked: true });
  variants[1].lists[0].cards.push(card('grandchild', 'child'));
  variants[2].archive.cards.push(card('grandchild', 'child'));
  variants[3].lists[0].cards[1].parentId = undefined;
  variants[4].lists[0].cards.shift();
  for (const variant of variants) {
    expect(canConvertWorkItemToTask(variant, 'child')).toBe(false);
    expect(convertWorkItemToTask(variant, 'child')).toBe(variant);
  }
});
