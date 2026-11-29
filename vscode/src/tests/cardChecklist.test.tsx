// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'jotai';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Card } from '../kanban/components/Card';
import { actions, selectors } from '../kanban/store';
import { type Kanban } from '../kanban/models/kanban';
vi.mock('../vscode', () => ({ vscode: { postMessage: vi.fn() } }));
const board: Kanban = {
  lists: [
    {
      id: 'list',
      title: 'Active',
      cards: [
        {
          id: 'card',
          listId: 'list',
          title: 'Story',
          description: '',
          dueDate: undefined,
          labels: [],
          comments: [],
          checkboxes: [
            { id: 'a', title: 'Done', checked: true },
            { id: 'b', title: 'Pending', checked: false },
          ],
        },
      ],
    },
  ],
  archive: { cards: [], lists: [] },
  settings: { labels: [] },
};
afterEach(cleanup);
const mount = async (readOnly = false) => {
  let setBoard!: ReturnType<typeof actions.useSetKanban>;
  let current!: Kanban;
  const UI = () => {
    setBoard = actions.useSetKanban();
    current = selectors.useKanban();
    const location = useLocation();
    return (
      <>
        <output data-testid="route">{location.pathname}</output>
        {current.lists[0]?.cards[0] && <Card card={current.lists[0].cards[0]} editable={!readOnly} />}
      </>
    );
  };
  render(
    <Provider>
      <MemoryRouter>
        <UI />
      </MemoryRouter>
    </Provider>
  );
  await act(async () => setBoard(structuredClone(board)));
  return () => current;
};
describe('editor board card checklist', () => {
  it('toggles completion and sorts without navigating the card link or nesting inputs in it', async () => {
    const current = await mount();
    expect(screen.getAllByRole('checkbox').map((input) => input.getAttribute('aria-label'))).toEqual([
      'Complete Pending',
      'Complete Done',
    ]);
    const checkbox = screen.getByRole('checkbox', { name: 'Complete Pending' });
    expect(checkbox.closest('a')).toBeNull();
    fireEvent.click(checkbox);
    expect(current().lists[0].cards[0].checkboxes[1].checked).toBe(true);
    expect(screen.getByTestId('route').textContent).toBe('/');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Complete Done' }));
    expect(current().lists[0].cards[0].checkboxes[0].checked).toBe(false);
  });
  it('shows read-only checkboxes on noneditable archived cards', async () => {
    const current = await mount(true);
    const checkbox = screen.getByRole('checkbox', { name: 'Complete Pending' }) as HTMLInputElement;
    expect(checkbox.disabled).toBe(true);
    fireEvent.click(checkbox);
    expect(current().lists[0].cards[0].checkboxes[1].checked).toBe(false);
  });
});
