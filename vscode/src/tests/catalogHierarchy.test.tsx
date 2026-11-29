// @vitest-environment jsdom
import * as React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { CatalogHierarchy, CatalogTasks } from '../kanban/components/CatalogHierarchy';
import { type WorkItem } from '../boardCatalog';

afterEach(cleanup);
const item = (boardId: string, listId: string, id: string): WorkItem => ({
  boardId,
  boardLabel: 'Board',
  listId,
  listTitle: 'Column',
  archived: false,
  card: {
    id,
    listId,
    title: id,
    description: '',
    labels: [],
    comments: [],
    dueDate: undefined,
    checkboxes: [
      { id: 'one', title: 'First', checked: true },
      { id: 'two', title: 'Second', checked: false },
    ],
  },
});
it('groups by board and column identity even when labels match, with independent collapse state', () => {
  const items = [item('a', 'x', 'A'), item('a', 'x', 'B'), item('a', 'y', 'C'), item('b', 'x', 'D')];
  const view = <CatalogHierarchy items={items}>{(entry) => <span>{entry.card.title}</span>}</CatalogHierarchy>;
  const { container, rerender } = render(view);
  expect(screen.getAllByText('Board')).toHaveLength(2);
  expect(screen.getAllByText('Column')).toHaveLength(3);
  const groups = [...container.querySelectorAll('details')];
  expect(groups.every((group) => group.open)).toBe(true);
  fireEvent.click(screen.getAllByText('Column')[0]);
  expect(groups[1].open).toBe(false);
  expect(groups[2].open).toBe(true);
  rerender(<CatalogHierarchy items={[...items]}>{(entry) => <span>{entry.card.title}</span>}</CatalogHierarchy>);
  expect(groups[1].open).toBe(false);
  fireEvent.click(screen.getAllByText('Board')[0]);
  expect(groups[0].open).toBe(false);
  expect(groups[3].open).toBe(true);
});
it('shows completed/total task counts and only collapses multiple tasks', () => {
  const entry = item('a', 'x', 'A');
  const { container, rerender } = render(
    <CatalogTasks item={entry}>
      <span>Task content</span>
    </CatalogTasks>
  );
  fireEvent.click(screen.getByText('Tasks (1/2)'));
  expect(container.querySelector('details')!.open).toBe(false);
  rerender(
    <CatalogTasks item={{ ...entry, card: { ...entry.card, checkboxes: [entry.card.checkboxes[0]] } }}>
      <span>Task content</span>
    </CatalogTasks>
  );
  expect(container.querySelector('details')).toBeNull();
  expect(screen.getByText('Task content')).toBeTruthy();
});
