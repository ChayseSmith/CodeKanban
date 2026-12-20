import { describe, it, expect } from 'vitest';
import {
  canonical,
  encode,
  decode,
  fromExtension,
  toExtension,
  Replica,
  DELETED,
  recordId,
  role,
} from '../cloud/model';
import { planHierarchy, migrationScope } from '../cloud/hierarchy';
const native = () => ({
  id: 'board',
  name: 'Board',
  parent: '',
  unknownBoard: { keep: true },
  templateData: { settings: { labels: [] }, archive: { lists: [], cards: [] } },
  columns: [
    {
      id: 'todo',
      name: 'To Do',
      color: '#6366f1',
      unknownColumn: 'keep',
      cards: [
        {
          id: 'one',
          title: 'First',
          description: 'Description',
          points: '3',
          priority: '2',
          difficulty: '1',
          ado: '42',
          sm: 'ticket',
          userPreference: 4,
          labels: 'urgent',
          commentsText: 'A comment',
          tasks: [{ id: 'task', title: 'Task', done: false, extra: 'keep' }],
          createdAt: 100,
          columnEnteredAt: 200,
          automationColor: '#ff0000',
          buttons: [{ id: 'button', label: 'Run' }],
          reminders: [
            {
              id: 'reminder',
              kind: 'scheduled',
              at: 2000000000000,
              originDeviceId: 'phone',
              soundUri: 'content://alarm',
              fullScreen: true,
            },
          ],
          templateData: { extraExtensionData: 'keep' },
        },
      ],
    },
  ],
});
describe('Android-compatible cloud data', () => {
  it('keeps Android comments as individual entries across extension edits', async () => {
    const previous = native();
    const card = previous.columns[0].cards[0];
    const comments = [{ id: 'a', comment: 'Line one\nLine two', createdAt: 42 }, { id: 'b', comment: 'Second' }];
    Object.assign(card, { comments, commentsText: 'Line one\nLine two\nSecond' });
    const { fromJson } = await import('../kanban/models/kanban');
    const extension = await fromJson(JSON.stringify(toExtension(previous)));
    expect(extension.lists[0].cards[0].comments).toEqual(comments);
    extension.lists[0].cards[0].comments = [{ id: 'a', comment: 'Edited\nMultiline' }];
    const updated = fromExtension(extension, previous, 'extension');
    expect(updated.columns[0].cards[0].comments).toEqual([{ id: 'a', comment: 'Edited\nMultiline', createdAt: 42 }]);
    expect(toExtension(updated).lists[0].cards[0].comments).toEqual(updated.columns[0].cards[0].comments);
  });
  it('preserves resource tags through extension decoding and edits', async () => {
    const tags = [{ id: 'review', name: 'Review', description: 'Needs review', color: '#123456', updatedAt: 42 }];
    const board = { ...native(), tags };
    const column = { ...board.columns[0], tags };
    const card = { ...column.cards[0], tags };
    const previous = { ...board, columns: [{ ...column, cards: [card] }] };
    const { fromJson } = await import('../kanban/models/kanban');
    const extension = await fromJson(JSON.stringify(toExtension(previous)));
    expect(extension.tags).toEqual(tags);
    expect(extension.lists[0].tags).toEqual(tags);
    expect(extension.lists[0].cards[0].tags).toEqual(tags);

    delete extension.tags;
    delete extension.lists[0].tags;
    delete extension.lists[0].cards[0].tags;
    extension.lists[0].cards[0].title = 'Edited by an older extension';
    const updated = fromExtension(extension, previous, 'extension');
    expect(updated.tags).toEqual(tags);
    expect(updated.columns[0].tags).toEqual(tags);
    expect(updated.columns[0].cards[0]).toMatchObject({ tags, title: 'Edited by an older extension' });
  });
  it('saves board settings other than labels', () => {
    const board = native(),
      source = toExtension(board);
    source.settings.skipDefaultLayoutPrompt = true;
    expect(fromExtension(source, board, 'desktop').templateData.settings.skipDefaultLayoutPrompt).toBe(true);
  });

  it('uses Android record IDs and wire structure', () => {
    const records = encode(native());
    expect(recordId('item', 'board', 'one')).toHaveLength(64);
    expect(decode(records)).toEqual([native()]);
    expect(
      Object.values(records)
        .map((json) => JSON.parse(json).kind)
        .sort()
    ).toEqual(['board', 'column', 'item']);
  });
  it('round-trips an unchanged Android board without creating unrelated edits', () => {
    const board = native();
    expect(encode(fromExtension(toExtension(board), board, 'desktop'))).toEqual(encode(board));
  });
  it('preserves native-only metadata when editing one work item', () => {
    const board = native();
    const source = toExtension(board);
    source.lists[0].cards[0].title = 'Changed';
    const saved = fromExtension(source, board, 'desktop');
    const card = saved.columns[0].cards[0];
    expect(card).toMatchObject({
      title: 'Changed',
      createdAt: 100,
      columnEnteredAt: 200,
      automationColor: '#ff0000',
      buttons: [{ id: 'button', label: 'Run' }],
    });
    expect(card.tasks[0].extra).toBe('keep');
    expect(card.reminders[0]).toMatchObject({ originDeviceId: 'phone', soundUri: 'content://alarm', fullScreen: true });
    expect(card.templateData.extraExtensionData).toBe('keep');
    expect(saved.unknownBoard).toEqual({ keep: true });
    expect(saved.columns[0].unknownColumn).toBe('keep');
  });
  it('keeps native alarm/button fields through archive and restore', () => {
    const board = native();
    let source = toExtension(board);
    const item = source.lists[0].cards.pop();
    source.archive.cards.push(item);
    const archived = fromExtension(source, board, 'desktop');
    source = toExtension(archived);
    source.lists[0].cards.push(source.archive.cards.pop());
    const restored = fromExtension(source, archived, 'desktop');
    expect(restored.columns[0].cards[0].reminders[0].soundUri).toBe('content://alarm');
    expect(restored.columns[0].cards[0].buttons).toEqual(board.columns[0].cards[0].buttons);
  });
  it('projects a mobile archive and restores the same native work item', () => {
    const board = native();
    const card = board.columns[0].cards.pop()!;
    const archived = {
      ...board,
      vscodeArchivedNative: {
        one: {
          card: { ...card, archiveHistory: [{ action: 'Archived', at: 123 }] },
          column: 'todo',
          projectNative: true,
        },
      },
      templateData: {
        ...board.templateData,
        archive: { lists: [], cards: [{ id: 'one', listId: 'todo', title: 'First' }] },
      },
    };
    const source = toExtension(decode(encode(archived))[0]);
    expect(source.lists[0].cards).toEqual([]);
    expect(source.archive.cards[0]).toMatchObject({ id: 'one', listId: 'todo', description: 'Description' });
    source.lists[0].cards.push(source.archive.cards.pop());
    const restored = fromExtension(source, archived, 'desktop', 456);
    expect(restored.vscodeArchivedNative).toBeUndefined();
    expect(restored.columns[0].cards[0]).toMatchObject({
      id: 'one',
      createdAt: 100,
      buttons: card.buttons,
      archiveHistory: [{ action: 'Archived', at: 123 }, { action: 'Restored', at: 456 }],
    });
  });
  it('never rewrites an untouched second item while editing the first', () => {
    const board = native();
    board.columns[0].cards.push({ ...board.columns[0].cards[0], id: 'two' });
    const source = toExtension(board);
    source.lists[0].cards[0].description = 'Updated';
    const saved = fromExtension(source, board, 'desktop');
    expect(saved.columns[0].cards[1]).toEqual(board.columns[0].cards[1]);
  });
  it('keeps migration timestamps deterministic across retries', () => {
    const source = toExtension(native()),
      base = { id: 'new', name: 'New', parent: '', columns: [] };
    expect(fromExtension(source, base, 'desktop', 123)).toEqual(fromExtension(source, base, 'desktop', 123));
  });
});
describe('durable per-record outbox', () => {
  it('merges unrelated remote record changes without replacing local edits', () => {
    const board = native();
    board.columns[0].cards.push({ ...board.columns[0].cards[0], id: 'two' });
    const before = encode(board),
      replica = new Replica();
    replica.receive(before);
    const next = structuredClone(board);
    next.columns[0].cards[0].title = 'Local';
    const remote = structuredClone(board);
    remote.columns[0].cards[1].title = 'Remote';
    replica.receive(encode(remote));
    replica.edit(before, encode(next));
    const result = decode(replica.records)[0];
    expect(result.columns[0].cards.map((card: any) => card.title)).toEqual(['Local', 'Remote']);
    expect(Object.keys(replica.pending)).toHaveLength(1);
  });
  it('rejects a conflicting edit without modifying the outbox', () => {
    const board = native(),
      replica = new Replica(),
      before = encode(board);
    replica.receive(before);
    const remote = structuredClone(board);
    remote.columns[0].cards[0].title = 'Remote';
    replica.receive(encode(remote));
    const next = structuredClone(board);
    next.columns[0].cards[0].title = 'Local';
    expect(() => replica.edit(before, encode(next))).toThrow('changed in the cloud');
    expect(replica.pending).toEqual({});
  });
  it('keeps an edit made while an earlier version is uploading', () => {
    const board = native(),
      replica = new Replica();
    replica.receive(encode(board));
    const first = structuredClone(board);
    first.columns[0].cards[0].title = 'First edit';
    replica.edit(encode(board), encode(first));
    const id = recordId('item', 'board', 'one'),
      sent = structuredClone(replica.pending[id]);
    const second = structuredClone(first);
    second.columns[0].cards[0].title = 'Second edit';
    replica.edit(encode(first), encode(second));
    replica.acknowledged(id, sent);
    expect(replica.pending[id].base).toBe(sent.json);
    expect(Replica.read(replica.json()).pending[id].json).toContain('Second edit');
  });
  it('rejects deleting a column that gained an unseen cloud item', () => {
    const board = native(),
      replica = new Replica(),
      before = encode(board);
    replica.receive(before);
    const remote = structuredClone(board);
    remote.columns[0].cards.push({ ...remote.columns[0].cards[0], id: 'new' });
    replica.receive(encode(remote));
    const after = structuredClone(board);
    after.columns = [];
    expect(() => replica.edit(before, encode(after))).toThrow('gained a work item');
  });
});
describe('workspace migration hierarchy', () => {
  const entries = [
    { id: 'root', relativePath: '.todo.kanban', exists: true },
    { id: 'parent', relativePath: 'project/.todo.kanban', exists: true },
    { id: 'child', relativePath: 'project/gap/nested/.todo.kanban', exists: true },
    { id: 'peer', relativePath: 'project/other.kanban', exists: true },
    { id: 'outside', relativePath: 'projects/.todo.kanban', exists: true },
  ];
  it('uses nearest ancestors, same-folder hubs and whole path boundaries', () => {
    const plan = planHierarchy(entries, Object.fromEntries(entries.map((entry) => [entry.id, entry.id])));
    expect(plan.find((entry) => entry.id === 'child')?.parent).toBe('parent');
    expect(plan.find((entry) => entry.id === 'peer')?.parent).toBe('parent');
    expect(plan.find((entry) => entry.id === 'outside')?.parent).toBe('root');
    expect(
      migrationScope(plan, 'parent')
        .map((entry) => entry.id)
        .sort()
    ).toEqual(['child', 'parent', 'peer', 'root']);
    expect(plan.find((entry) => entry.id === 'child')?.name).toBe('gap / nested');
  });
  it('creates a stable workspace container when no root board file exists', () => {
    const plan = planHierarchy(
      [
        { id: 'missing', relativePath: '.todo.kanban', exists: false },
        { id: 'child', relativePath: 'nested/.todo.kanban', exists: true },
      ],
      { missing: 'root', child: 'child' }
    );
    expect(plan.find((entry) => entry.id === 'child')?.parent).toBe('root');
    expect(plan.find((entry) => entry.id === 'missing')?.exists).toBe(false);
  });
  it('includes descendants below a folder whose hub has a custom filename', () => {
    const plan = planHierarchy([
      { id: 'a', relativePath: 'folder/custom.kanban', exists: true },
      { id: 'b', relativePath: 'folder/sub/.todo.kanban', exists: true },
    ]);
    expect(migrationScope(plan, 'a').some((entry) => entry.id === 'b')).toBe(true);
  });
});
it('honors nested read/write/none overrides without giving a collaborator owner privileges', () => {
  const metadata = new Map<string, any>([
    ['root', { ownerId: 'owner', ancestors: [], grants: { user: 'write' } }],
    ['child', { ownerId: 'owner', ancestors: ['root'], grants: { user: 'read' } }],
    ['grand', { ownerId: 'owner', ancestors: ['root', 'child'], grants: { user: 'write' } }],
  ]);
  expect(role('user', 'child', metadata)).toBe('read');
  expect(role('user', 'grand', metadata)).toBe('write');
  expect(role('owner', 'child', metadata)).toBe('owner');
  metadata.get('child').grants.user = 'none';
  expect(role('user', 'grand', metadata)).toBe('write');
});
