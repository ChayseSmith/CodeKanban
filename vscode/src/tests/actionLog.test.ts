import { beforeEach, expect, it, vi } from 'vitest';
import { ActionLog, SavedBoardLog, actionLogUri, auditLogDetails, configuredMasterBoard } from '../actionLog';
import { appendFile } from 'node:fs/promises';
import * as mock from './vscodeMock';
vi.mock('node:fs/promises', () => ({ appendFile: vi.fn(async () => undefined) }));
const master = mock.Uri.parse('file:///workspace/.master.kanban');
beforeEach(() => {
  vi.mocked(appendFile).mockReset().mockResolvedValue(undefined);
  for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
});
it('writes ordered JSON lines beside the master with timestamps and escaped titles', async () => {
  const logger = new ActionLog();
  const uri = actionLogUri(master as never);
  expect(uri.toString()).toBe('file:///workspace/.master.kanban.log');
  void logger.write(master as never, [{ event: 'action-start', workItem: { id: 'id', title: 'First\nSecond' } }]);
  await logger.write(master as never, [{ event: 'action-finished', durationMs: 12 }]);
  const calls = vi.mocked(appendFile).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][0]).toBe(uri.fsPath);
  const first = JSON.parse(String(calls[0][1]));
  expect(first.workItem.title).toBe('First\nSecond');
  expect(Number.isFinite(Date.parse(first.timestamp))).toBe(true);
  expect(String(calls[0][1]).trim().split('\n')).toHaveLength(1);
  expect(JSON.parse(String(calls[1][1])).event).toBe('action-finished');
});
it('does nothing without a master and recovers after an append failure', async () => {
  const report = vi.fn(),
    logger = new ActionLog(report);
  await logger.write(undefined, [{ event: 'ignored' }]);
  expect(appendFile).not.toHaveBeenCalled();
  vi.mocked(appendFile).mockRejectedValueOnce(new Error('Denied'));
  await logger.write(master as never, [{ event: 'failed' }]);
  expect(report).toHaveBeenCalledTimes(1);
  await logger.write(master as never, [{ event: 'recovered' }]);
  expect(appendFile).toHaveBeenCalledTimes(2);
});
it('records concise work-item, column, and transfer context without full snapshots', () => {
  const result = auditLogDetails({
    id: 'event',
    at: '2026-11-13T12:00:00Z',
    boardId: 'new',
    boardLabel: 'Team',
    action: 'Moved board',
    previousBoardId: 'old',
    column: 'Done',
    card: {
      id: 'card',
      title: 'Story',
      listId: 'done',
      parentId: 'parent',
      description: 'Private details',
      labels: [],
      checkboxes: [],
      comments: [],
      dueDate: undefined,
    },
  });
  expect(result).toMatchObject({
    board: { uri: 'new', name: 'Team' },
    previousBoard: 'old',
    column: { id: 'done', name: 'Done' },
    workItem: { id: 'card', title: 'Story', parentId: 'parent' },
  });
  expect(JSON.stringify(result)).not.toContain('Private details');
});
it('resolves a configured master URI and supports an unconfigured master', () => {
  expect(configuredMasterBoard()).toBeUndefined();
  mock.configuration['code-kanban.master-board'] = master.toString();
  expect(configuredMasterBoard()?.toString()).toBe(master.toString());
});

it('logs a shared-board edit only in the saving window, including manual JSON saves', async () => {
  const writer = { write: vi.fn(async () => undefined) };
  const first = new SavedBoardLog(() => master as never, writer),
    second = new SavedBoardLog(() => master as never, writer);
  const board = {
    lists: [
      {
        id: 'first',
        title: 'First',
        cards: [
          { id: 'card', title: 'Original', listId: 'first', description: '', labels: [], comments: [], checkboxes: [] },
        ],
      },
    ],
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  };
  const doc = (value: typeof board, isDirty = false) => ({
    uri: master as never,
    getText: () => JSON.stringify(value),
    isDirty,
  });
  first.opened(doc(board));
  second.opened(doc(board));
  const changed = structuredClone(board);
  changed.lists[0].cards[0].title = 'Changed';
  await first.saved(doc(changed));
  expect(writer.write).toHaveBeenCalledTimes(1);
  second.externallyReloaded(doc(changed), true);
  await second.saved(doc(changed));
  expect(writer.write).toHaveBeenCalledTimes(1);
  await first.saved(doc(changed));
  expect(writer.write).toHaveBeenCalledTimes(1);
  const next = structuredClone(changed);
  next.lists[0].cards[0].title = 'Changed again';
  second.externallyReloaded(doc(next, true), true);
  await second.saved(doc(next));
  expect(writer.write).toHaveBeenCalledTimes(2);
  expect(writer.write.mock.calls[1][1][0]).toMatchObject({
    event: 'board-change',
    workItem: { id: 'card', title: 'Changed again' },
  });
});
it('identifies separate logger sessions sharing the same destination', async () => {
  const a = new ActionLog(),
    b = new ActionLog();
  await a.write(master as never, [{ event: 'load' }]);
  await b.write(master as never, [{ event: 'load' }]);
  const records = vi.mocked(appendFile).mock.calls.map((call) => JSON.parse(String(call[1])));
  expect(records[0].sessionId).not.toBe(records[1].sessionId);
});
