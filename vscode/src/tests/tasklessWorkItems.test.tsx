// @vitest-environment jsdom
import * as React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'jotai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TasklessWorkItems } from '../kanban/pages/TasklessWorkItems';
import { useBoardNavigation } from '../kanban/navigationStore';
import { indexWorkItems } from '../boardCatalog';
import { buildInitialKanban } from '../buildInitialKanban';
const { postMessage } = vi.hoisted(() => ({ postMessage: vi.fn() }));
vi.mock('../vscode', () => ({ vscode: { postMessage } }));
const board = buildInitialKanban(['Active']);
const card = (id: string, title: string, checked?: boolean) => ({
  id,
  listId: board.lists[0].id,
  title,
  description: 'Search description',
  dueDate: undefined,
  labels: [],
  comments: [],
  checkboxes: checked === undefined ? [] : [{ id: 'task', title: 'Existing task', checked }],
});
board.lists[0].cards = [card('zero', 'No tasks'), card('done', 'All done', true), card('pending', 'Pending', false)];
board.archive.cards = [card('archive', 'Archived')];
const catalog = indexWorkItems('file:///workspace/.todo.kanban', '.todo.kanban', board);
let setNavigation: ReturnType<typeof useBoardNavigation>[1];
const Harness = () => {
  const [, set] = useBoardNavigation();
  setNavigation = set;
  React.useEffect(
    () =>
      set({
        loading: false,
        navigation: {
          mode: 'workspace',
          boardId: 'file:///workspace/.todo.kanban',
          rootBoardId: '',
          rootLabel: 'Root',
          rootPath: '/',
          boards: [],
          workspaceRoots: [],
          workspaceRootId: '',
          masterConfigured: true,
          collapsedLists: {},
          catalog,
          catalogBoardCount: 2,
        },
      }),
    []
  );
  return <TasklessWorkItems />;
};
beforeEach(() => {
  postMessage.mockClear();
  render(
    <Provider>
      <Harness />
    </Provider>
  );
});
afterEach(cleanup);
describe('Taskless Work Items', () => {
  it('lists zero-task and completed-only stories with source grouping and excludes pending stories', () => {
    expect(screen.getByRole('button', { name: 'No tasks' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'All done' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Pending' })).toBeNull();
    expect((screen.getByRole('button', { name: 'Archived' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getAllByText(/\.todo.kanban \/ Active/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'All done' } });
    expect(screen.queryByRole('button', { name: 'No tasks' })).toBeNull();
  });
  it('discards all draft tasks on Cancel without sending any save', () => {
    fireEvent.click(screen.getByRole('button', { name: 'No tasks' }));
    fireEvent.change(screen.getByLabelText('Task 1'), { target: { value: 'Discard this' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another task' }));
    fireEvent.change(screen.getByLabelText('Task 2'), { target: { value: 'Discard too' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(postMessage).not.toHaveBeenCalled();
    expect(screen.queryByRole('form')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'No tasks' }));
    expect((screen.getByLabelText('Task 1') as HTMLInputElement).value).toBe('');
    expect(screen.queryByLabelText('Task 2')).toBeNull();
  });
  it('submits multiple tasks as a single batch, retains them on failure, and clears them on success', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'All done' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByRole('alert').textContent).toContain('at least one');
    fireEvent.change(screen.getByLabelText('Task 1'), { target: { value: ' First task ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another task' }));
    fireEvent.change(screen.getByLabelText('Task 2'), { target: { value: 'Second task' } });
    expect(postMessage).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    const message = postMessage.mock.calls.at(-1)![0];
    expect(message).toMatchObject({ type: 'add-catalog-tasks', cardId: 'done', titles: ['First task', 'Second task'] });
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'task-batch-result', requestId: message.requestId, success: false, error: 'Save failed' },
        })
      )
    );
    expect((screen.getByLabelText('Task 2') as HTMLInputElement).value).toBe('Second task');
    expect(screen.getByRole('alert').textContent).toBe('Save failed');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    const retry = postMessage.mock.calls.at(-1)![0];
    await act(async () =>
      window.dispatchEvent(
        new MessageEvent('message', { data: { type: 'task-batch-result', requestId: retry.requestId, success: true } })
      )
    );
    expect(screen.queryByRole('form')).toBeNull();
  });
  it('adds another draft row on Enter without submitting tasks', () => {
    fireEvent.click(screen.getByRole('button', { name: 'No tasks' }));
    const first = screen.getByLabelText('Task 1');
    fireEvent.change(first, { target: { value: 'First task' } });
    fireEvent.keyDown(first, { key: 'Enter' });
    expect(screen.getByLabelText('Task 2')).toBe(document.activeElement);
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('keeps drafts when the shared catalog refreshes during editing', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'No tasks' }));
    fireEvent.change(screen.getByLabelText('Task 1'), { target: { value: 'Still here' } });
    await act(async () => setNavigation((state) => ({ ...state, navigation: { ...state.navigation!, catalog: [] } })));
    expect((screen.getByLabelText('Task 1') as HTMLInputElement).value).toBe('Still here');
  });
});
