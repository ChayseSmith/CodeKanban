// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuditHistory, filterAudit } from '../kanban/pages/AuditHistory';
import { newCard } from '../kanban/models/kanban';
const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage } }));
vi.mock('../kanban/navigationStore', () => ({
  useBoardNavigation: () => [
    {
      loading: false,
      navigation: {
        auditEntries: [
          {
            id: 'event',
            at: '2026-11-12T12:00:00Z',
            boardId: 'old',
            boardLabel: 'Old board',
            column: 'First',
            action: 'Moved',
            card: { ...newCard('card', 'first'), title: 'Story' },
          },
        ],
        catalog: [{ boardId: 'new', card: { ...newCard('card', 'last'), title: 'Story' } }],
      },
    },
  ],
}));
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 10, 12, 18, 23, 45, 678));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('defaults to local midnight through the exact opening time', () => {
  render(<AuditHistory />);
  const start = screen.getByLabelText('Start time') as HTMLInputElement;
  const end = screen.getByLabelText('End time') as HTMLInputElement;
  expect(new Date(start.value).getTime()).toBe(new Date(2026, 10, 12).getTime());
  expect(new Date(end.value).getTime()).toBe(Date.now());
});
it('filters inclusive times and search text', () => {
  const rows = [
    { id: 'a', at: '2026-11-12T12:00:00Z', boardId: 'board', boardLabel: 'Team', action: 'Changed', column: 'Done' },
  ];
  expect(filterAudit(rows, '2026-11-12T11:59:00Z', '2026-11-12T12:00:00Z', 'team')).toHaveLength(1);
  expect(filterAudit(rows, '2026-11-12T12:01:00Z', '', '')).toEqual([]);
  expect(filterAudit(rows, '', '2026-11-12T11:59:59.999Z', '')).toEqual([]);
});
it('renders compact work item snapshots and reveals their current owner', () => {
  render(<AuditHistory />);
  fireEvent.click(screen.getByRole('button', { name: 'Reveal Story' }));
  expect(postMessage).toHaveBeenCalledWith({ type: 'reveal-audit-item', entryId: 'event' });
  fireEvent.click(screen.getByText('Search, filters and sorting'));
  fireEvent.change(screen.getByLabelText('Search audit history'), { target: { value: 'missing' } });
  expect(screen.queryByRole('button', { name: 'Reveal Story' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByRole('button', { name: 'Reveal Story' })).toBeTruthy();
});

it('exports only the entries matching the visible filters in the selected format', () => {
  render(<AuditHistory />);
  fireEvent.click(screen.getByRole('button', { name: 'Export JSON' }));
  expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'export-audit', format: 'json', entries: [expect.objectContaining({ id: 'event' })] }));
  fireEvent.change(screen.getByLabelText('Search audit history'), { target: { value: 'missing' } });
  fireEvent.click(screen.getByRole('button', { name: 'Export CSV' }));
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'export-audit', format: 'csv', entries: [] });
});

it('defaults to active-board scope and requests all boards only when checked', () => {
  render(<AuditHistory />);
  const toggle = screen.getByRole('checkbox', { name: 'All boards accessible to this workspace' }) as HTMLInputElement;
  expect(toggle.checked).toBe(false);
  fireEvent.click(toggle);
  expect(postMessage).toHaveBeenCalledWith({ type: 'set-audit-scope', allBoards: true });
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(postMessage).toHaveBeenCalledWith({ type: 'refresh-audit' });
});

it('combines historical field filters, numeric sorting, and inclusive time bounds', () => {
  const entries = [
    {
      id: 'a',
      at: '2026-11-12T12:00:00Z',
      boardId: 'board',
      boardLabel: 'Team',
      action: 'Changed',
      column: 'Done',
      card: { ...newCard('a', 'done'), title: 'First', priority: 10, difficultyEstimation: 0, adoWorkItem: 456 },
    },
    {
      id: 'b',
      at: '2026-11-12T11:00:00Z',
      boardId: 'board',
      boardLabel: 'Team',
      action: 'Changed',
      column: 'Done',
      card: { ...newCard('b', 'done'), title: 'Second', priority: 2, difficultyEstimation: 0 },
    },
    {
      id: 'c',
      at: '2026-11-12T10:00:00Z',
      boardId: 'board',
      boardLabel: 'Team',
      action: 'Changed',
      column: 'Done',
      card: { ...newCard('c', 'done'), title: 'Third', priority: -1 },
    },
  ];
  expect(filterAudit(entries, '', '', '456').map((entry) => entry.id)).toEqual(['a']);
  const query = {
    search: '',
    rules: [{ field: 'difficultyEstimation' as const, operator: 'eq' as const, value: '0' }],
    sort: 'priority' as const,
    direction: 'asc' as const,
  };
  expect(filterAudit(entries, '', '', '', query).map((entry) => entry.id)).toEqual(['b', 'a']);
  expect(
    filterAudit(entries, '2026-11-12T12:00:00Z', '2026-11-12T12:00:00Z', '', query).map((entry) => entry.id)
  ).toEqual(['a']);
});
it('exposes the historical numeric fields in filter and sort controls and retains time inputs', () => {
  render(<AuditHistory />);
  fireEvent.click(screen.getByText('Search, filters and sorting'));
  fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));
  fireEvent.change(screen.getByLabelText('Filter field 1'), { target: { value: 'priority' } });
  fireEvent.change(screen.getByLabelText('Filter value 1'), { target: { value: '2' } });
  expect(screen.getByRole('button', { name: 'Reveal Story' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Filter value 1'), { target: { value: '3' } });
  expect(screen.queryByRole('button', { name: 'Reveal Story' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect((screen.getByLabelText('Start time') as HTMLInputElement).value).toBe('');
  expect((screen.getByLabelText('End time') as HTMLInputElement).value).toBe('');
  expect(screen.getByRole('button', { name: 'Reveal Story' })).toBeTruthy();
});
