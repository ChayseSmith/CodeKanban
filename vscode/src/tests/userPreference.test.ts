import { expect, it, vi } from 'vitest';
import { rankPreferences, runUserPreference } from '../userPreference';
import { buildInitialKanban } from '../buildInitialKanban';
import * as mock from './vscodeMock';

const make = (title: string, rank = 0) => ({
  title,
  rank,
  boardId: 'file:///board.kanban',
  listId: 'list',
  cardId: title,
  column: 'To Do',
});
function comparer(order: string[], calls: string[]) {
  return async (a: ReturnType<typeof make>, b: ReturnType<typeof make>) => {
    calls.push([a.title, b.title].sort().join(''));
    return order.indexOf(a.title) < order.indexOf(b.title) ? a : b;
  };
}
it('merge sorts new items and merges new items into an existing ranked sequence', async () => {
  const items = ['A', 'B', 'C', 'D', 'E'].map((title) => make(title));
  const calls: string[] = [];
  const result = await rankPreferences(items, comparer(['D', 'E', 'C', 'B', 'A'], calls));
  expect(Object.fromEntries(items.map((item) => [item.title, result!.get(item)]))).toEqual({
    A: 5,
    B: 4,
    C: 3,
    D: 1,
    E: 2,
  });
  const next = [make('A', 5), make('B', 4), make('C', 3), make('F'), make('G')];
  const merged = await rankPreferences(next, comparer(['G', 'F', 'C', 'B', 'A'], []));
  expect(Object.fromEntries(next.map((item) => [item.title, merged!.get(item)]))).toEqual({
    A: 7,
    B: 6,
    C: 5,
    F: 4,
    G: 3,
  });
});
it('compares duplicate existing ranks only and cascades displaced ranks', async () => {
  const items = [make('A', 1), make('B', 2), make('C', 5), make('D', 2), make('E', 3), make('F', 6)];
  const calls: string[] = [];
  const result = await rankPreferences(items, comparer(['A', 'B', 'D', 'E', 'C', 'F'], calls));
  expect(calls).toEqual(['BD']);
  expect(Object.fromEntries(items.map((item) => [item.title, result!.get(item)]))).toEqual({
    A: 1,
    B: 2,
    C: 5,
    D: 3,
    E: 4,
    F: 6,
  });
});
it('preserves rank gaps and returns no result on cancellation', async () => {
  const items = [make('A', 3), make('B', 10), make('C')];
  const result = await rankPreferences(items, comparer(['A', 'C', 'B'], []));
  expect(items.map((item) => result!.get(item))).toEqual([3, 10, 4]);
  expect(await rankPreferences(items, async () => undefined)).toBeUndefined();
});

function sessionState() {
  const values = new Map<string, unknown>();
  return { values, memento: { get: (key: string) => values.get(key), update: async (key: string, value: unknown) => { values.set(key, value); } } };
}
function boardFile(id: string, rank: number) {
  const board = buildInitialKanban(['Doing']);
  board.lists[0].cards.push({ id, listId: board.lists[0].id, title: id, description: '', labels: [], checkboxes: [], comments: [], userPreference: rank });
  return JSON.stringify(board);
}
it('writes preference results in the background without opening editors or applying workspace edits', async () => {
  vi.clearAllMocks();
  mock.files.clear();
  mock.workspace.textDocuments = [];
  const ids = ['file:///first.kanban', 'file:///second.kanban'];
  ids.forEach((id, index) => mock.files.set(id, boardFile(id, index + 1)));
  const { memento } = sessionState();
  expect(await runUserPreference(ids.map((boardId) => ({ boardId })), true, memento as never)).toBe(true);
  expect(mock.workspace.openTextDocument).not.toHaveBeenCalled();
  expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  expect(mock.workspace.fs.writeFile).toHaveBeenCalledTimes(2);
  expect(ids.map((id) => JSON.parse(mock.files.get(id)!).lists[0].cards[0].userPreference)).toEqual([0, 0]);
});
it('does not overwrite an open board with unsaved changes', async () => {
  vi.clearAllMocks();
  mock.files.clear();
  const id = 'file:///dirty.kanban';
  const text = boardFile(id, 1);
  mock.files.set(id, text);
  mock.workspace.textDocuments = [{ uri: mock.Uri.parse(id), getText: () => text, isDirty: true } as never];
  const { memento } = sessionState();
  await expect(runUserPreference([{ boardId: id }], false, memento as never)).rejects.toThrow('unsaved changes');
  expect(mock.files.get(id)).toBe(text);
  expect(mock.workspace.fs.writeFile).not.toHaveBeenCalled();
  mock.workspace.textDocuments = [];
});
it('reports partially saved boards and retains progress when a background write fails', async () => {
  vi.clearAllMocks();
  mock.files.clear();
  mock.workspace.textDocuments = [];
  const ids = ['file:///first.kanban', 'file:///second.kanban'];
  ids.forEach((id, index) => mock.files.set(id, boardFile(id, index + 1)));
  const { memento, values } = sessionState();
  const write = mock.workspace.fs.writeFile.getMockImplementation()!;
  mock.workspace.fs.writeFile.mockImplementationOnce(write).mockRejectedValueOnce(new Error('disk failure'));
  await expect(runUserPreference(ids.map((boardId) => ({ boardId })), false, memento as never))
    .rejects.toThrow(/Some boards were saved.*first.kanban.*disk failure/);
  expect(Object.keys(values.get('code-kanban.preference-progress') as object)).toHaveLength(1);
  expect(JSON.parse(mock.files.get(ids[0])!).lists[0].cards[0].userPreference).toBe(1);
  expect(JSON.parse(mock.files.get(ids[1])!).lists[0].cards[0].userPreference).toBe(2);
});
