// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DeadlineField, localDeadline } from '../kanban/components/DeadlineField';
import { DeadlineSummary } from '../kanban/components/DeadlineField';
import { newCard, fromJson, toJson, type Kanban } from '../kanban/models/kanban';
import { applyQuery, emptyQuery, matchesQuery } from '../kanban/workItemQuery';
import { updateAudit } from '../auditHistory';
vi.mock('../vscode', () => ({ vscode: { postMessage: vi.fn() } }));
afterEach(cleanup);
it('round trips an optional deadline and keeps older boards and explicit null empty', async () => {
  const board: Kanban = {
    lists: [{ id: 'doing', title: 'Doing', cards: [{ ...newCard('card', 'doing'), title: 'Story' }] }],
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  };
  expect((await fromJson(toJson(board))).lists[0].cards[0].deadline).toBeUndefined();
  const deadline = new Date(2026, 11, 10, 15, 30).toISOString();
  board.lists[0].cards[0].deadline = deadline;
  expect((await fromJson(toJson(board))).lists[0].cards[0].deadline).toBe(deadline);
  const json = JSON.parse(toJson(board));
  json.lists[0].cards[0].deadline = null;
  expect((await fromJson(JSON.stringify(json))).lists[0].cards[0].deadline).toBeUndefined();
});
it('shows a saved deadline on cards and hides empty deadlines', () => {
  const deadline = '2026-12-10T22:30:00.000Z';
  const view = render(<DeadlineSummary value={deadline} />);
  expect(screen.getByText('Due date:')).toBeTruthy();
  expect(view.container.querySelector('time')!.dateTime).toBe(deadline);
  view.rerender(<DeadlineSummary />);
  expect(view.container.textContent).toBe('');
});
it('displays the instant in local time and prevents archived edits', () => {
  const onChange = vi.fn();
  const value = new Date(2026, 11, 10, 15, 30).toISOString();
  render(<DeadlineField value={value} onChange={onChange} readOnly />);
  const input = screen.getByLabelText('Due date') as HTMLInputElement;
  expect(input.disabled).toBe(true);
  expect(input.value).toBe('2026-12-10T15:30');
  expect(screen.queryByRole('button', { name: 'Clear due date' })).toBeNull();
  expect(localDeadline(undefined)).toBe('');
  expect(localDeadline('invalid')).toBe('');
});
it('supports search, date comparisons, empty checks, chronological sorting, and audit changes', () => {
  const card = { ...newCard('one', 'doing'), title: 'Story', deadline: '2026-12-10T22:30:00.000Z' };
  expect(matchesQuery({ card }, { ...emptyQuery(), search: '2026-12-10' })).toBe(true);
  expect(
    matchesQuery(
      { card },
      { ...emptyQuery(), rules: [{ field: 'dueDate', operator: 'eq', value: '2026-12-10T15:30:00-07:00' }] }
    )
  ).toBe(true);
  const rows = [
    card,
    { ...card, id: 'two', deadline: '2026-12-01T22:30:00.000Z' },
    { ...card, id: 'empty', deadline: undefined },
  ];
  expect(applyQuery(rows, (card) => ({ card }), { ...emptyQuery(), sort: 'dueDate' }).map((card) => card.id)).toEqual([
    'two',
    'one',
    'empty',
  ]);
  expect(
    matchesQuery({ card: rows[2] }, { ...emptyQuery(), rules: [{ field: 'dueDate', operator: 'empty', value: '' }] })
  ).toBe(true);
  const board: Kanban = {
    lists: [{ id: 'doing', title: 'Doing', cards: [card] }],
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  };
  const before = updateAudit({ boards: [], entries: [] }, [{ id: 'board', label: 'Board', board }]);
  const changed = { ...board, lists: [{ ...board.lists[0], cards: [{ ...card, deadline: rows[1].deadline }] }] };
  expect(updateAudit(before, [{ id: 'board', label: 'Board', board: changed }]).entries.at(-1)).toMatchObject({
    action: 'Due date changed',
    card: { deadline: rows[1].deadline },
  });
});

it('filters overdue and missing dates across legacy and current fields', () => {
  const past = new Date(Date.now() - 60000);
  const future = new Date(Date.now() + 60000);
  const rule = (operator: 'overdue' | 'empty') => ({
    ...emptyQuery(),
    rules: [{ field: 'dueDate' as const, operator, value: '' }],
  });
  const base = newCard('one', 'doing');
  expect(matchesQuery({ card: { ...base, dueDate: past } }, rule('overdue'))).toBe(true);
  expect(matchesQuery({ card: { ...base, deadline: past.toISOString() } }, rule('overdue'))).toBe(true);
  expect(matchesQuery({ card: { ...base, dueDate: future } }, rule('overdue'))).toBe(false);
  expect(matchesQuery({ card: base }, rule('empty'))).toBe(true);
  expect(matchesQuery({ card: { ...base, deadline: past.toISOString() } }, rule('empty'))).toBe(false);
});
