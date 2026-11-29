// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../kanban/App';
import { newCard } from '../kanban/models/kanban';
const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../kanban/assets/icon.svg', () => ({ default: () => null }));
vi.mock('../vscode', () => ({ vscode: { postMessage }, setMessageBoardId: vi.fn() }));
beforeEach(async () => {
  Object.assign(window, { codeKanbanMode: 'editor', settings: { showDescription: true, showTaskList: true } });
  Object.assign(globalThis, { codeKanbanMode: 'editor', settings: window.settings });
  render(
    <Provider>
      <MemoryRouter>
        <App />
      </MemoryRouter>
    </Provider>
  );
  const cards = [
    {
      ...newCard('one', 'todo'),
      title: 'One',
      priority: 10,
      difficultyEstimation: 0,
      adoWorkItem: 81234,
      smItem: 'RITM55',
    },
    { ...newCard('two', 'todo'), title: 'Two', priority: -1, difficultyEstimation: 4 },
  ];
  await act(async () =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'update',
          title: 'Team',
          text: JSON.stringify({
            lists: [{ id: 'todo', title: 'To do', cards }],
            archive: { lists: [], cards: [] },
            settings: { labels: [] },
          }),
        },
      })
    )
  );
  postMessage.mockClear();
});
afterEach(cleanup);
it('searches reference fields from the full board header and clears its visible search text', () => {
  expect((screen.getByText('Search, filters and sorting').parentElement as HTMLDetailsElement).open).toBe(false);
  fireEvent.click(screen.getByText('Search, filters and sorting'));
  const search = screen.getByLabelText('Search board work items');
  fireEvent.change(search, { target: { value: '81234 RITM55' } });
  expect(document.querySelector('[data-story-id="one"]')).toBeTruthy();
  expect(document.querySelector('[data-story-id="two"]')).toBeNull();
  fireEvent.change(search, { target: { value: 'no matching items' } });
  expect(screen.queryByText('To do')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByText('To do')).toBeTruthy();
  expect((search as HTMLInputElement).value).toBe('');
  expect(document.querySelector('[data-story-id="two"]')).toBeTruthy();
  expect(postMessage.mock.calls.some(([message]) => message.type === 'edit')).toBe(false);
});
it('sorts numeric values and combines filters without changing the saved board', () => {
  fireEvent.click(screen.getByText('Search, filters and sorting'));
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'priority' } });
  expect(
    [...document.querySelectorAll('[data-story-id]')].map((element) => element.getAttribute('data-story-id'))
  ).toEqual(['two', 'one']);
  fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));
  fireEvent.change(screen.getByLabelText('Filter field 1'), { target: { value: 'difficultyEstimation' } });
  fireEvent.change(screen.getByLabelText('Filter value 1'), { target: { value: '0' } });
  expect(document.querySelector('[data-story-id="one"]')).toBeTruthy();
  expect(document.querySelector('[data-story-id="two"]')).toBeNull();
  expect(postMessage.mock.calls.some(([message]) => message.type === 'edit')).toBe(false);
});
