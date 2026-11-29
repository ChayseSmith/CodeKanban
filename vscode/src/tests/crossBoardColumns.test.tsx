// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'jotai';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '../kanban/App';
import { newCard, type Kanban } from '../kanban/models/kanban';
import { joinedColumns } from '../kanban/pages/CrossBoardColumns';
const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage }, setMessageBoardId: vi.fn() }));
const board = (name: string): Kanban => ({
  lists: [
    {
      id: 'todo',
      title: ' To Do ',
      color: '#ff0000',
      cards: [
        {
          ...newCard('same-id', 'todo'),
          title: name,
          checkboxes: [{ id: 'task', title: `Task ${name}`, checked: true }],
        },
      ],
    },
    { id: 'done', title: 'Done', color: '#0000ff', cards: [] },
  ],
  archive: { lists: [], cards: [] },
  settings: { labels: [] },
});
const sources = () =>
  ['Alpha', 'Beta'].map((name) => ({
    id: `file:///workspace/${name}.kanban`,
    label: name,
    text: JSON.stringify(board(name)),
  }));
const load = async (entries = sources()) =>
  act(async () =>
    window.dispatchEvent(
      new MessageEvent('message', {
        data: {
          type: 'update',
          title: 'Workspace',
          text: JSON.stringify(board('selected')),
          navigation: {
            mode: 'workspace',
            workspaceBoardId: 'file:///workspace/Alpha.kanban',
            boardId: 'file:///workspace/selected.kanban',
            rootBoardId: '',
            rootLabel: '',
            rootPath: '',
            boards: [],
            workspaceRoots: [],
            workspaceRootId: '',
            masterConfigured: false,
            collapsedLists: {},
            sourceBoards: entries,
          },
        },
      })
    )
  );
beforeEach(async () => {
  Object.assign(window, {
    codeKanbanMode: 'sidebar',
    codeKanbanSection: 'cross-board',
    settings: { showDescription: true, showTaskList: true },
  });
  Object.assign(globalThis, { codeKanbanMode: 'sidebar', settings: window.settings });
  render(
    <Provider>
      <MemoryRouter initialEntries={['/sidebar']}>
        <App />
      </MemoryRouter>
    </Provider>
  );
  await load();
  postMessage.mockClear();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { codeKanbanSection?: string }).codeKanbanSection;
});
it('joins matching names and retains empty columns and both equal-ID cards', () => {
  const joined = joinedColumns(sources());
  expect(joined).toHaveLength(2);
  expect(joined[0].entries.map((entry) => entry.card.title)).toEqual(['Alpha', 'Beta']);
  expect(joined[1].entries).toEqual([]);
  expect(screen.getByLabelText('Work item Alpha')).toBeTruthy();
  expect(screen.getByLabelText('Work item Beta')).toBeTruthy();
});
it('converts a checked task using its source last column and source parent identity', () => {
  fireEvent.contextMenu(within(screen.getByLabelText('Work item Beta')).getByText('Task Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to Work Item' }));
  const message = postMessage.mock.calls.at(-1)![0];
  expect(message.type).toBe('edit-source-board');
  expect(message.boardId).toBe('file:///workspace/Beta.kanban');
  expect(message.baseText).toBe(sources()[1].text);
  expect(message.kanban.lists[1].cards[0]).toMatchObject({ title: 'Task Beta', parentId: 'same-id', listId: 'done' });
  expect(message.kanban.lists[0].cards[0].checkboxes).toEqual([]);
});
it('deletes only the chosen source card even when IDs match', () => {
  fireEvent.contextMenu(screen.getByLabelText('Work item Alpha'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Confirm delete Alpha' }));
  const message = postMessage.mock.calls.at(-1)![0];
  expect(message.boardId).toBe('file:///workspace/Alpha.kanban');
  expect(message.kanban.lists[0].cards).toEqual([]);
  expect(screen.getByLabelText('Work item Beta')).toBeTruthy();
});
it('opens Edit and Move against the source board without using the selected board', () => {
  fireEvent.contextMenu(screen.getByLabelText('Work item Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(postMessage).toHaveBeenLastCalledWith({
    type: 'open-source-work-item',
    targetId: 'file:///workspace/Beta.kanban',
    listId: 'todo',
    cardId: 'same-id',
    archived: false,
  });
  fireEvent.contextMenu(screen.getByLabelText('Work item Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: /Move to board/ }));
  expect(postMessage.mock.calls.at(-1)![0]).toMatchObject({
    type: 'move-source-work-item',
    targetId: 'file:///workspace/Beta.kanban',
  });
});

it('converts a last-column leaf back to a checked task on its source parent', async () => {
  const entries = sources();
  const original = board('Beta');
  original.lists[1].cards.push({ ...newCard('leaf', 'done'), title: 'Leaf Beta', parentId: 'same-id' });
  entries[1].text = JSON.stringify(original);
  await load(entries);
  postMessage.mockClear();
  fireEvent.contextMenu(screen.getByLabelText('Work item Leaf Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Convert to task' }));
  const message = postMessage.mock.calls.at(-1)![0];
  expect(message.boardId).toBe(entries[1].id);
  expect(message.kanban.lists[1].cards).toEqual([]);
  expect(message.kanban.lists[0].cards[0].checkboxes.at(-1)).toMatchObject({ title: 'Leaf Beta', checked: true });
});
it('limits parent selection to the source board', async () => {
  const entries = sources();
  const original = board('Beta');
  original.lists[1].cards.push({ ...newCard('leaf', 'done'), title: 'Leaf Beta' });
  entries[1].text = JSON.stringify(original);
  await load(entries);
  postMessage.mockClear();
  fireEvent.contextMenu(screen.getByLabelText('Work item Leaf Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Set parent...' }));
  const select = screen.getByRole('combobox', { name: 'Parent work item' });
  expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
    'No parent',
    'Beta /  To Do ',
  ]);
  fireEvent.change(select, { target: { value: 'same-id' } });
  const message = postMessage.mock.calls.at(-1)![0];
  expect(message.boardId).toBe(entries[1].id);
  expect(message.kanban.lists[1].cards[0].parentId).toBe('same-id');
});

it('collapses source groups independently and expands both levels when revealing a related item', () => {
  const group = screen.getByRole('region', { name: 'Alpha in To Do' });
  const toggle = within(group).getAllByRole('button')[0];
  fireEvent.click(toggle);
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByLabelText('Work item Alpha')).toBeNull();
  expect(screen.getByLabelText('Work item Beta')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'To Do (2)' }));
  expect(screen.queryByLabelText('Work item Beta')).toBeNull();
  act(() =>
    window.dispatchEvent(
      new CustomEvent('code-kanban-reveal-source-card', { detail: { boardId: sources()[0].id, cardId: 'same-id' } })
    )
  );
  expect(screen.getByLabelText('Work item Alpha')).toBeTruthy();
  expect(
    within(screen.getByRole('region', { name: 'Alpha in To Do' }))
      .getAllByRole('button')[0]
      .getAttribute('aria-expanded')
  ).toBe('true');
});

it('collapses all columns and nested source groups from the section toolbar action', () => {
  act(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'collapse-all-columns' } })));
  expect(screen.queryByLabelText('Work item Alpha')).toBeNull();
  expect(screen.queryByLabelText('Work item Beta')).toBeNull();
  const column = screen.getByRole('region', { name: 'To Do column' });
  const toggle = within(column).getAllByRole('button')[0];
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(toggle);
  const group = screen.getByRole('region', { name: 'Alpha in To Do' });
  expect(within(group).getAllByRole('button')[0].getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByLabelText('Work item Alpha')).toBeNull();
});

it('keeps empty unified columns while hiding their empty source-board groups', () => {
  expect(screen.getByRole('region', { name: 'Done column' })).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'Alpha in Done' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'Beta in Done' })).toBeNull();
  expect(screen.getByRole('region', { name: 'Alpha in To Do' })).toBeTruthy();
});

it('offers only source columns and moves the correct equal-ID item with history', async () => {
  const entries = sources();
  const beta = board('Beta');
  beta.lists[1].title = 'Beta complete';
  entries[1].text = JSON.stringify(beta);
  await load(entries);
  postMessage.mockClear();
  fireEvent.contextMenu(screen.getByLabelText('Work item Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Move to column…' }));
  const select = screen.getByRole('combobox', { name: 'Destination column' });
  expect([...select.querySelectorAll('option')].map((option) => option.textContent)).toEqual([
    ' To Do  (current)',
    'Beta complete',
  ]);
  fireEvent.change(select, { target: { value: 'done' } });
  expect(postMessage).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Move' }));
  const message = postMessage.mock.calls.at(-1)![0];
  expect(message).toMatchObject({ type: 'edit-source-board', boardId: entries[1].id, baseText: entries[1].text });
  expect(message.kanban.lists[0].cards).toEqual([]);
  expect(message.kanban.lists[1].cards[0]).toMatchObject({ id: 'same-id', title: 'Beta', listId: 'done' });
  expect(message.kanban.lists[1].cards[0].columnHistory).toHaveLength(1);
  expect(screen.getByLabelText('Work item Alpha')).toBeTruthy();
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('cancels column selection without edits, including Escape and the current column', () => {
  const open = () => {
    fireEvent.contextMenu(screen.getByLabelText('Work item Alpha'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Move to column…' }));
  };
  open();
  fireEvent.change(screen.getByRole('combobox', { name: 'Destination column' }), { target: { value: 'done' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  open();
  fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
  open();
  fireEvent.click(screen.getByRole('button', { name: 'Move' }));
  expect(postMessage).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
});

it('searches added fields and combines numeric filtering with sorting within source columns', async () => {
  const entries = sources();
  const data = board('Alpha');
  data.lists[0].cards[0].priority = 10;
  data.lists[0].cards[0].smItem = 'RITM-SEARCH';
  data.lists[0].cards.push({ ...newCard('second', 'todo'), title: 'Second', priority: -1, difficultyEstimation: 0 });
  entries[0].text = JSON.stringify(data);
  await load(entries);
  fireEvent.click(screen.getByText('Search, filters and sorting'));
  fireEvent.change(screen.getByLabelText('Search cross-board work items'), { target: { value: 'RITM-SEARCH' } });
  expect(screen.getByLabelText('Work item Alpha')).toBeTruthy();
  expect(screen.queryByLabelText('Work item Beta')).toBeNull();
  expect(screen.getByRole('region', { name: 'Done column' })).toBeTruthy();
  expect(screen.getByRole('region', { name: 'To Do column' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Search cross-board work items'), { target: { value: 'no matching items' } });
  expect(screen.getByRole('region', { name: 'To Do column' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
  expect(screen.getByRole('region', { name: 'Done column' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'priority' } });
  expect(screen.getByRole('region', { name: 'Done column' })).toBeTruthy();
  const group = screen.getByRole('region', { name: 'Alpha in To Do' });
  expect(
    [...group.querySelectorAll('[data-source-card]')].map((element) => element.getAttribute('data-source-card'))
  ).toEqual(['second', 'same-id']);
  fireEvent.click(screen.getByRole('button', { name: 'Add filter' }));
  fireEvent.change(screen.getByLabelText('Filter field 1'), { target: { value: 'difficultyEstimation' } });
  fireEvent.change(screen.getByLabelText('Filter value 1'), { target: { value: '0' } });
  expect(screen.getByLabelText('Work item Second')).toBeTruthy();
  expect(screen.queryByLabelText('Work item Alpha')).toBeNull();
  expect(postMessage.mock.calls.some(([message]) => message.type === 'edit-source-board')).toBe(false);
});

it.each([true, false])('reapplies user preference sorting after a card moves into a column (grouped: %s)', async (grouped) => {
  const entries = sources();
  const data = board('Moved');
  data.lists[0].cards[0].userPreference = 2;
  data.lists[1].cards = [
    { ...newCard('low', 'done'), title: 'Low', userPreference: 1 },
    { ...newCard('high', 'done'), title: 'High', userPreference: 3 },
  ];
  entries[0].text = JSON.stringify(data);
  await load(entries);
  if (!grouped) fireEvent.click(screen.getByRole('checkbox', { name: 'Group by Board' }));
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'userPreference' } });

  // The host saves the move and sends an updated board, placing the card last in the underlying list.
  const moved = data.lists[0].cards.pop()!;
  moved.listId = 'done';
  data.lists[1].cards.push(moved);
  entries[0].text = JSON.stringify(data);
  await load(structuredClone(entries));
  const destination = grouped
    ? screen.getByRole('region', { name: 'Alpha in Done' })
    : screen.getByRole('region', { name: 'Done column' });
  const ids = () => [...destination.querySelectorAll('[data-source-board="file:///workspace/Alpha.kanban"][data-source-card]')]
    .map((element) => element.getAttribute('data-source-card'));
  expect(ids()).toEqual(['low', 'same-id', 'high']);
  fireEvent.change(screen.getByLabelText('Sort direction'), { target: { value: 'desc' } });
  expect(ids()).toEqual(['high', 'same-id', 'low']);
});

it('offers a new window only for a different workspace board', () => {
  fireEvent.contextMenu(screen.getByLabelText('Work item Alpha'));
  expect(screen.queryByRole('menuitem', { name: 'Open in new window' })).toBeNull();
  fireEvent.contextMenu(screen.getByLabelText('Work item Beta'));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Open in new window' }));
  expect(postMessage).toHaveBeenLastCalledWith({ type: 'open-source-window', targetId: 'file:///workspace/Beta.kanban', listId: 'todo', cardId: 'same-id', archived: false });
});
