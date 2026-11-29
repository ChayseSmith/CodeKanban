import { expect, it, vi } from 'vitest';
import { AuditJournal } from '../auditJournal';
import { type AuditEntry } from '../auditHistory';
const entry = (id: string, at: string): AuditEntry => ({
  id,
  at,
  boardId: 'board',
  boardLabel: 'Board',
  column: 'First',
  action: 'Changed',
});
const storage = () => {
  const values = new Map<string, unknown>();
  return {
    values,
    get: vi.fn(<T>(key: string) => values.get(key) as T | undefined),
    update: vi.fn(async (key: string, value: unknown) => {
      if (value === undefined) values.delete(key);
      else values.set(key, structuredClone(value));
    }),
  };
};
it('does not read saved entry snapshots or legacy history until load is requested', async () => {
  const state = storage();
  const old = entry('old', '2026-11-12T00:00:00Z');
  state.values.set('code-kanban.audit-history', { boards: [], entries: [old] });
  const journal = new AuditJournal(state);
  await journal.append([entry('new', '2026-11-13T00:00:00Z')], 1000);
  expect(state.get.mock.calls.map(([key]) => key)).toEqual(['code-kanban.audit-journal']);
  expect(journal.loadedEntries).toBeUndefined();
  expect((await journal.load(1000)).map((row) => row.id)).toEqual(['old', 'new']);
  expect(state.values.has('code-kanban.audit-history')).toBe(false);
  const reloaded = new AuditJournal(state);
  state.get.mockClear();
  await reloaded.append([entry('newest', '2026-11-14T00:00:00Z')], 1000);
  expect(state.get).not.toHaveBeenCalled();
  expect((await reloaded.load(1000)).map((row) => row.id)).toEqual(['old', 'new', 'newest']);
});
it('enforces the global cap without loading old snapshots and keeps the loaded view current', async () => {
  const state = storage(),
    journal = new AuditJournal(state);
  await journal.append(
    [entry('a', '2026-11-11T00:00:00Z'), entry('b', '2026-11-12T00:00:00Z'), entry('c', '2026-11-13T00:00:00Z')],
    2
  );
  expect((await journal.load(2)).map((row) => row.id)).toEqual(['b', 'c']);
  state.get.mockClear();
  await journal.append([entry('d', '2026-11-14T00:00:00Z')], 1);
  expect(state.get).not.toHaveBeenCalled();
  expect(journal.loadedEntries?.map((row) => row.id)).toEqual(['d']);
  expect(state.values.has('code-kanban.audit-journal.entry.b')).toBe(false);
  expect(state.values.has('code-kanban.audit-journal.entry.c')).toBe(false);
});

it('loads only the requested board snapshots while tracking owners across later transfers', async () => {
  const state = storage(),
    journal = new AuditJournal(state);
  const card = {
    id: 'card',
    title: 'Story',
    listId: 'first',
    description: '',
    labels: [],
    checkboxes: [],
    comments: [],
    dueDate: undefined,
  };
  await journal.append(
    [
      { ...entry('a', '2026-11-11T00:00:00Z'), boardId: 'a', card },
      { ...entry('b', '2026-11-12T00:00:00Z'), boardId: 'b', previousBoardId: 'a', card },
      { ...entry('c', '2026-11-13T00:00:00Z'), boardId: 'c', previousBoardId: 'b', card },
    ],
    1000
  );
  state.get.mockClear();
  const active = await journal.load(1000, 'a');
  expect(active.map((row) => row.id)).toEqual(['a', 'b']);
  expect(active[0].ownerBoardId).toBe('c');
  expect(state.get.mock.calls.some(([key]) => key.endsWith('.entry.c'))).toBe(false);
  expect((await journal.load(1000)).map((row) => row.id)).toEqual(['a', 'b', 'c']);
});

it('does not duplicate historical imports during migration and preserves the original saved snapshot', async () => {
  const state = storage(),
    journal = new AuditJournal(state);
  const original = { ...entry('original', '2026-11-12T00:00:00Z'), boardLabel: 'Original snapshot' };
  state.values.set('code-kanban.audit-history', { boards: [], entries: [original] });
  await journal.append([{ ...original, id: 'imported', boardLabel: 'Current snapshot' }], 1000);
  const loaded = await journal.load(1000);
  expect(loaded).toHaveLength(1);
  expect(loaded[0].boardLabel).toBe('Original snapshot');
  await journal.append([{ ...original, id: 'reimported' }], 1000);
  expect(journal.loadedEntries).toHaveLength(1);
});
