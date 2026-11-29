import { afterEach, expect, it, vi } from 'vitest';
import { TaskUpdateBatch, saveTaskChanges, canRebaseTaskChanges, type TaskChange } from '../taskUpdateBatch';
import { buildInitialKanban } from '../buildInitialKanban';
import * as mock from './vscodeMock';
afterEach(() => { vi.useRealTimers(); });
const change = (taskId: string, checked: boolean, requestId = taskId): TaskChange => ({
  requestId, boardId: 'file:///workspace/batch.kanban', listId: 'todo', cardId: 'card', taskId, fields: { checked },
});
it('coalesces rapid task updates for four seconds and flushes on demand', async () => {
  vi.useFakeTimers();
  const apply = vi.fn(async (_changes: TaskChange[]) => undefined);
  const queue = new TaskUpdateBatch(apply);
  queue.add(change('one', false));
  await vi.advanceTimersByTimeAsync(3000);
  queue.add(change('two', false));
  await vi.advanceTimersByTimeAsync(3999);
  expect(apply).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(apply).toHaveBeenCalledTimes(1);
  expect(apply.mock.calls[0][0]).toHaveLength(2);
  queue.add(change('one', true));
  await queue.flush();
  expect(apply).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(5000);
  expect(apply).toHaveBeenCalledTimes(2);
});
it('applies a burst in one file edit against the latest board state', async () => {
  vi.clearAllMocks();
  const id = 'file:///workspace/batch.kanban';
  const board = buildInitialKanban(['Todo']);
  board.lists[0].id = 'todo';
  board.lists[0].cards.push({ id: 'card', listId: 'todo', title: 'Latest title', description: 'Preserve me', dueDate: undefined,
    labels: [], comments: [], checkboxes: [{ id: 'one', title: 'First', checked: true }, { id: 'two', title: 'Second', checked: true }] });
  mock.files.set(id, JSON.stringify(board));
  await saveTaskChanges([change('one', false), change('two', false), change('one', true, 'later')]);
  const saved = JSON.parse(mock.files.get(id)!);
  expect(saved.lists[0].cards[0]).toMatchObject({ title: 'Latest title', description: 'Preserve me',
    checkboxes: [{ id: 'one', checked: true }, { id: 'two', checked: false }] });
  expect(mock.workspace.applyEdit).toHaveBeenCalledTimes(1);
  expect(mock.save).toHaveBeenCalledTimes(1);
});

it('rebases a following source edit only when saved task changes are retained', () => {
  const base = buildInitialKanban(['Todo']);
  base.lists[0].cards.push({ id: 'card', listId: base.lists[0].id, title: 'Story', description: '', dueDate: undefined,
    labels: [], comments: [], checkboxes: [{ id: 'task', title: 'Task', checked: true }] });
  const current = structuredClone(base);
  current.lists[0].cards[0].checkboxes[0].checked = false;
  const proposed = structuredClone(current);
  proposed.lists[0].cards[0].description = 'New description';
  expect(canRebaseTaskChanges(JSON.stringify(base), JSON.stringify(current), proposed)).toBe(true);
  proposed.lists[0].cards[0].checkboxes[0].checked = true;
  expect(canRebaseTaskChanges(JSON.stringify(base), JSON.stringify(current), proposed)).toBe(false);
  proposed.lists[0].cards[0].checkboxes[0].checked = false;
  current.lists[0].cards[0].title = 'Someone else changed this';
  expect(canRebaseTaskChanges(JSON.stringify(base), JSON.stringify(current), proposed)).toBe(false);
});
it('retains failed task changes for a later retry', async () => {
  const apply = vi.fn().mockRejectedValueOnce(new Error('save failed')).mockResolvedValueOnce(undefined);
  const queue = new TaskUpdateBatch(apply);
  queue.add(change('one', false));
  await expect(queue.flush()).rejects.toThrow('save failed');
  queue.add(change('two', false));
  await queue.flush();
  expect(apply.mock.calls[1][0]).toHaveLength(2);
});

it('preserves change order if a second flush occurs while the first save is running', async () => {
  let release!: () => void;
  const firstSave = new Promise<void>((resolve) => { release = resolve; });
  const apply = vi.fn().mockImplementationOnce(() => firstSave).mockResolvedValue(undefined);
  const queue = new TaskUpdateBatch(apply);
  queue.add(change('one', false, 'first'));
  const first = queue.flush();
  queue.add(change('one', true, 'second'));
  const second = queue.flush();
  expect(apply).toHaveBeenCalledTimes(1);
  release();
  await Promise.all([first, second]);
  expect(apply.mock.calls.map(([batch]) => batch[0].requestId)).toEqual(['first', 'second']);
});
it('keeps newer task changes after an in-flight save fails', async () => {
  let reject!: (error: Error) => void;
  const firstSave = new Promise<void>((_resolve, fail) => { reject = fail; });
  const apply = vi.fn().mockImplementationOnce(() => firstSave).mockResolvedValue(undefined);
  const queue = new TaskUpdateBatch(apply);
  queue.add(change('one', false, 'first'));
  const first = queue.flush();
  queue.add(change('one', true, 'second'));
  const second = queue.flush();
  reject(new Error('failed'));
  await Promise.allSettled([first, second]);
  expect(apply).toHaveBeenCalledTimes(1);
  await queue.flush();
  expect(apply.mock.calls[1][0].map((item: TaskChange) => item.requestId)).toEqual(['first', 'second']);
});
