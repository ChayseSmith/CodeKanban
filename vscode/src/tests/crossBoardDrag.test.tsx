// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Provider } from 'jotai';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CrossBoardColumns } from '../kanban/pages/CrossBoardColumns';
import { newCard } from '../kanban/models/kanban';
import { crossBoardPreferenceKey } from '../preferenceScopes';
const state = vi.hoisted(() => ({
  handlers: {} as Record<string, Function>,
  drops: new Map<string, { isDropDisabled: boolean }>(),
  hover: '',
  postMessage: vi.fn(),
  preferenceKeys: [] as string[],
  dragging: '',
}));
vi.mock('../vscode', () => ({ vscode: { postMessage: state.postMessage } }));
vi.mock('react-beautiful-dnd', () => ({
  DragDropContext: (props: Record<string, any>) => {
    state.handlers = props;
    return props.children;
  },
  Droppable: (props: Record<string, any>) => {
    state.drops.set(props.droppableId, props);
    return props.children(
      { innerRef: () => {}, droppableProps: {}, placeholder: null },
      { isDraggingOver: state.hover === props.droppableId }
    );
  },
  Draggable: (props: Record<string, any>) =>
    props.children({ innerRef: () => {}, draggableProps: {}, dragHandleProps: {} }, { isDragging: state.dragging === props.draggableId }),
}));
vi.mock('../kanban/navigationStore', () => ({
  usePreferenceSessions: () => [{ keys: state.preferenceKeys }, vi.fn()],
  useBoardNavigation: () => [
    {
      navigation: {
        sourceBoards: ['Alpha', 'Beta'].map((name) => ({
          id: name,
          label: name,
          text: JSON.stringify({
            lists: [
              { id: 'first', title: 'First', color: '#ff0000', cards: [{ ...newCard(name, 'first'), title: name }] },
              {
                id: 'done',
                title: 'Done',
                color: '#0000ff',
                cards: [{ ...newCard(`done-${name}`, 'done'), title: `Done ${name}` }],
              },
            ],
            archive: { lists: [], cards: [] },
            settings: { labels: [] },
          }),
        })),
      },
      loading: false,
    },
  ],
}));
const dragged = JSON.stringify(['Alpha', 'first', 'Alpha']);
const start = () => act(() => state.handlers.onDragStart({ draggableId: dragged }));
beforeEach(() => {
  state.postMessage.mockClear();
  state.preferenceKeys = [];
  state.hover = '';
  state.dragging = '';
  state.drops.clear();
  render(
    <Provider>
      <CrossBoardColumns />
    </Provider>
  );
});
afterEach(cleanup);
it.each([false, true])('accepts a column-header drop and highlights it (collapsed: %s)', (collapsed) => {
  if (collapsed) fireEvent.click(within(screen.getByRole('region', { name: 'Done column' })).getAllByRole('button')[0]);
  start();
  const destinationId = JSON.stringify(['done', '']);
  expect(state.drops.get(destinationId)?.isDropDisabled).toBe(false);
  act(() => state.handlers.onDragUpdate({ destination: { droppableId: destinationId, index: 0 } }));
  expect(getComputedStyle(screen.getByRole('region', { name: 'Done column' })).boxShadow).not.toBe('none');
  act(() =>
    state.handlers.onDragEnd({
      draggableId: dragged,
      source: { droppableId: JSON.stringify(['first', 'Alpha']), index: 0 },
      destination: { droppableId: destinationId, index: 0 },
    })
  );
  expect(state.postMessage).toHaveBeenLastCalledWith({
    type: 'move-source-column',
    targetId: 'Alpha',
    listId: 'first',
    cardId: 'Alpha',
    archived: false,
    column: 'done',
    index: 1,
  });
  expect(getComputedStyle(screen.getByRole('region', { name: 'Done column' })).boxShadow).toBe('none');
});
it('accepts collapsed source groups and prevents drops into another board group', () => {
  const group = screen.getByRole('region', { name: 'Alpha in Done' });
  fireEvent.click(within(group).getAllByRole('button')[0]);
  start();
  const id = JSON.stringify(['done', 'Alpha']);
  expect(state.drops.get(id)?.isDropDisabled).toBe(false);
  expect(state.drops.get(JSON.stringify(['done', 'Beta']))?.isDropDisabled).toBe(true);
  state.hover = id;
  act(() => state.handlers.onDragUpdate({ destination: { droppableId: id, index: 0 } }));
  expect(getComputedStyle(group).boxShadow).not.toBe('none');
  act(() =>
    state.handlers.onDragEnd({
      draggableId: dragged,
      source: { droppableId: JSON.stringify(['first', 'Alpha']), index: 0 },
      destination: { droppableId: id, index: 0 },
    })
  );
  expect(state.postMessage.mock.calls.at(-1)![0]).toMatchObject({ targetId: 'Alpha', column: 'done', index: 1 });
});
it('clears hover on cancellation without moving an item', () => {
  start();
  act(() => state.handlers.onDragUpdate({ destination: { droppableId: JSON.stringify(['done', 'Alpha']), index: 0 } }));
  act(() => state.handlers.onDragEnd({ draggableId: dragged, destination: null }));
  expect(state.postMessage).not.toHaveBeenCalled();
  expect(getComputedStyle(screen.getByRole('region', { name: 'Done column' })).boxShadow).toBe('none');
});
it('allows moving a filtered item to a column with no matching items', () => {
  fireEvent.change(screen.getByLabelText('Search cross-board work items'), { target: { value: 'First' } });
  expect(screen.getByRole('region', { name: 'Done column' })).toBeTruthy();
  start();
  const destinationId = JSON.stringify(['done', '']);
  expect(state.drops.get(destinationId)?.isDropDisabled).toBe(false);
  act(() => state.handlers.onDragEnd({
    draggableId: dragged,
    source: { droppableId: JSON.stringify(['first', 'Alpha']), index: 0 },
    destination: { droppableId: destinationId, index: 0 },
  }));
  expect(state.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ column: 'done', index: 1 }));
});
it('allows moving an item between columns while sorted by user preference', () => {
  fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'userPreference' } });
  start();
  const destination = JSON.stringify(['done', 'Alpha']);
  expect(state.drops.get(destination)?.isDropDisabled).toBe(false);
  act(() => state.handlers.onDragEnd({
    draggableId: dragged,
    source: { droppableId: JSON.stringify(['first', 'Alpha']), index: 0 },
    destination: { droppableId: destination, index: 0 },
  }));
  expect(state.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ column: 'done', index: 1 }));
});
it('does not change the underlying order when dropping within a filtered column', () => {
  fireEvent.change(screen.getByLabelText('Search cross-board work items'), { target: { value: 'First' } });
  start();
  act(() => state.handlers.onDragEnd({
    draggableId: dragged,
    source: { droppableId: JSON.stringify(['first', 'Alpha']), index: 0 },
    destination: { droppableId: JSON.stringify(['first', '']), index: 0 },
  }));
  expect(state.postMessage).not.toHaveBeenCalled();
});
it('toggles board groups and translates a flat drop to the source board order', () => {
  const toggle = screen.getByRole('checkbox', { name: 'Group by Board' });
  expect((toggle as HTMLInputElement).checked).toBe(true);
  expect(screen.getByRole('region', { name: 'Alpha in Done' })).toBeTruthy();
  fireEvent.click(toggle);
  expect(screen.queryByRole('region', { name: 'Alpha in Done' })).toBeNull();
  expect(screen.getByText('Done Alpha')).toBeTruthy();
  start();
  const destinationId = JSON.stringify(['done', '*']);
  expect(state.drops.get(destinationId)?.isDropDisabled).toBe(false);
  act(() =>
    state.handlers.onDragEnd({
      draggableId: dragged,
      source: { droppableId: JSON.stringify(['first', '*']), index: 0 },
      destination: { droppableId: destinationId, index: 2 },
    })
  );
  expect(state.postMessage.mock.calls.at(-1)![0]).toMatchObject({ targetId: 'Alpha', column: 'done', index: 1 });
  fireEvent.click(toggle);
  expect(screen.getByRole('region', { name: 'Alpha in Done' })).toBeTruthy();
});

it('offers preference actions for the whole cross-board column and its board group', () => {
  const column = screen.getByRole('region', { name: 'Done column' });
  fireEvent.contextMenu(within(column).getAllByRole('button')[0]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Start User Preference' }));
  expect(state.postMessage).toHaveBeenLastCalledWith({
    type: 'user-preference',
    preferenceColumn: 'done',
    scopes: [
      { boardId: 'Alpha', listIds: ['done'] },
      { boardId: 'Beta', listIds: ['done'] },
    ],
  });
  const group = screen.getByRole('region', { name: 'Alpha in Done' });
  fireEvent.contextMenu(within(group).getAllByRole('button')[0]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Clear User Preference' }));
  expect(state.postMessage).toHaveBeenLastCalledWith({
    type: 'clear-user-preference',
    scopes: [{ boardId: 'Alpha', listIds: ['done'] }],
  });
});

it('offers Resume User Preference for a saved cross-board column session', () => {
  cleanup();
  state.preferenceKeys = [crossBoardPreferenceKey('', 'done')];
  render(<Provider><CrossBoardColumns /></Provider>);
  const column = screen.getByRole('region', { name: 'Done column' });
  fireEvent.contextMenu(within(column).getAllByRole('button')[0]);
  expect(screen.getByRole('menuitem', { name: 'Resume User Preference' })).toBeTruthy();
});

it.each([true, false])('raises the source column for a dragged story (grouped: %s)', (grouped) => {
  cleanup();
  state.dragging = dragged;
  render(<Provider><CrossBoardColumns /></Provider>);
  if (!grouped) fireEvent.click(screen.getByRole('checkbox', { name: 'Group by Board' }));
  const item = document.querySelector('[data-source-board="Alpha"][data-source-card="Alpha"]')!;
  expect(item.getAttribute('data-dragging')).toBe('true');
  const column = screen.getByRole('region', { name: 'First column' });
  expect(getComputedStyle(column).zIndex).toBe('100');
});

it('keeps each cross-board column header sticky within its column', () => {
  const column = screen.getByRole('region', { name: 'Done column' });
  const header = column.querySelector('[data-column-drop]')!;
  expect(getComputedStyle(header).position).toBe('sticky');
  expect(getComputedStyle(header).top).toBe('-8px');
  expect(header.parentElement).toBe(column);
});

it('styles column and board group headers as full-width transparent section controls', () => {
  const column = screen.getByRole('region', { name: 'Done column' });
  const group = screen.getByRole('region', { name: 'Alpha in Done' });
  for (const header of [within(column).getAllByRole('button')[0], within(group).getAllByRole('button')[0]]) {
    const style = getComputedStyle(header);
    expect(style.display).toBe('flex');
    expect(style.width).toBe('100%');
    expect(style.backgroundColor).toBe('rgba(0, 0, 0, 0)');
    expect(style.borderTopWidth).toBe('0px');
  }
});
