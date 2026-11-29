import { describe, expect, it } from 'vitest';
import { deleteActiveCard, fromJson, type Card, type Kanban } from '../kanban/models/kanban';

const card = (id: string): Card => ({
  id,
  // Existing boards may contain a stale listId. Use the containing list instead.
  listId: 'old-list-id',
  title: id,
  description: 'Keep this description',
  dueDate: undefined,
  labels: [],
  checkboxes: [{ id: 'task', title: 'Keep this task', checked: true }],
  comments: [{ id: 'comment', comment: 'Keep this comment' }],
});

describe('sidebar card deletion', () => {
  const board: Kanban = {
    lists: [
      { id: 'active', title: 'Active', cards: [card('remove'), card('keep')] },
      { id: 'other', title: 'Other', cards: [card('remove')] },
    ],
    archive: { cards: [card('archived')], lists: [] },
    settings: { labels: [] },
  };

  it('persists only the confirmed card deletion and preserves other data', async () => {
    const updated = { ...board, lists: deleteActiveCard(board.lists, 'active', 'remove') };
    const reloaded = await fromJson(JSON.stringify(updated));

    expect(reloaded.lists[0].cards.map((item) => item.id)).toEqual(['keep']);
    expect(reloaded.lists[0].cards[0]).toEqual(card('keep'));
    expect(reloaded.lists[1]).toEqual(board.lists[1]);
    expect(reloaded.archive).toEqual(board.archive);
    expect(reloaded.settings).toEqual(board.settings);
    expect(board.lists[0].cards).toHaveLength(2);
  });

  it('leaves cards intact when the requested list or card no longer exists', () => {
    expect(deleteActiveCard(board.lists, 'missing', 'remove')).toEqual(board.lists);
    expect(deleteActiveCard(board.lists, 'active', 'missing')).toEqual(board.lists);
  });
});
