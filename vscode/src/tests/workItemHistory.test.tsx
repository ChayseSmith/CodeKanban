// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import {
  newCard,
  recordColumnMove,
  moveCardAcrossList,
  moveCard,
  moveAllCardsToList,
  fromJson,
  type Kanban,
} from '../kanban/models/kanban';
import { WorkItemHistory } from '../kanban/components/WorkItemHistory';
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const lists = () => [
  { id: 'first', title: 'First', cards: [{ ...newCard('card', 'stale'), title: 'Story' }] },
  { id: 'last', title: 'Last', cards: [] },
];
it('records source and destination column names and a timestamp on normal column moves', () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-12T12:00:00Z'));
  const original = lists();
  const result = moveCardAcrossList(original, 'first', 0, 'last', 0);
  expect(result[1].cards[0].columnHistory).toEqual([
    {
      at: '2026-11-12T12:00:00.000Z',
      fromColumnId: 'first',
      fromColumnTitle: 'First',
      toColumnId: 'last',
      toColumnTitle: 'Last',
    },
  ]);
  expect(original[0].cards[0].columnHistory).toBeUndefined();
});
it('keeps only the ten newest move entries, with historical names preserved after renames', () => {
  let card = { ...newCard('card', 'first'), title: 'Story' };
  for (let i = 0; i < 11; i++)
    card = recordColumnMove(card, { id: `from${i}`, title: `Old ${i}` }, { id: `to${i}`, title: `New ${i}` });
  expect(card.columnHistory).toHaveLength(10);
  expect(card.columnHistory![0].toColumnTitle).toBe('New 1');
  expect(card.columnHistory!.at(-1)!.toColumnTitle).toBe('New 10');
});
it('records bulk moves but does not record in-column reordering', () => {
  const original = lists();
  const reordered = moveCard(original, 'first', 0, 0);
  expect(reordered[0].cards[0].columnHistory).toBeUndefined();
  const moved = moveAllCardsToList(original, original[0], original[1]);
  expect(moved[1].cards[0].columnHistory).toHaveLength(1);
  expect(moveAllCardsToList(original, original[0], original[0])).toBe(original);
});
it('persists history through board decoding and accepts old boards without it', async () => {
  const board: Kanban = { lists: lists(), archive: { lists: [], cards: [] }, settings: { labels: [] } };
  expect((await fromJson(JSON.stringify(board))).lists[0].cards[0].columnHistory).toBeUndefined();
  board.lists = moveCardAcrossList(board.lists, 'first', 0, 'last', 0);
  expect((await fromJson(JSON.stringify(board))).lists[1].cards[0].columnHistory).toEqual(
    board.lists[1].cards[0].columnHistory
  );
});
it('shows a collapsed history with newest moves first and an empty-state message for old cards', () => {
  const card = recordColumnMove(
    { ...newCard('card', 'first'), title: 'Story' },
    { id: 'first', title: 'First' },
    { id: 'last', title: 'Last' }
  );
  const view = render(<WorkItemHistory card={card} />);
  const summary = screen.getByText('Work item history (1)');
  expect((summary.parentElement as HTMLDetailsElement).open).toBe(false);
  fireEvent.click(summary);
  expect((summary.parentElement as HTMLDetailsElement).open).toBe(true);
  expect(screen.getByText(/First/).textContent).toContain('Last');
  view.rerender(<WorkItemHistory card={{ ...newCard('old', 'first'), title: 'Old' }} />);
  expect(screen.getByText('No column moves recorded.')).toBeTruthy();
});
