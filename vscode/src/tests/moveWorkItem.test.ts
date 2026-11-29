import { beforeEach, describe, expect, it, vi } from 'vitest';
import { transferWorkItem, moveWorkItem } from '../moveWorkItem';
import { buildInitialKanban } from '../buildInitialKanban';
import { fromJson } from '../kanban/models/kanban';
import * as mock from './vscodeMock';

const source = mock.Uri.parse('file:///workspace/source.kanban');
const destination = mock.Uri.parse('file:///workspace/destination.kanban');
const read = (uri: mock.Uri) => JSON.parse(mock.files.get(uri.toString())!);
const transfer = () => transferWorkItem(source as never, destination as never, 'doing', 'card');

describe('moving work items between boards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.files.clear();
    const board = buildInitialKanban(['Doing']);
    board.lists[0].id = 'doing';
    board.lists[0].cards = [
      {
        id: 'card',
        listId: 'doing',
        title: 'Story',
        description: 'Details',
        dueDate: undefined,
        labels: [{ id: 'label', title: 'Important', color: '#61bd4f' }],
        checkboxes: [{ id: 'task', title: 'Keep task', checked: true }],
        comments: [{ id: 'comment', comment: 'Keep comment' }],
        adoWorkItem: 123671,
        smItem: 'RITM8176321',
        reminders: [{ id: 'reminder', kind: 'duration', at: '2026-12-01T12:00:00Z' }],
      },
    ];
    mock.files.set(source.toString(), JSON.stringify({ ...board, custom: 'keep source' }));
    mock.files.set(
      destination.toString(),
      JSON.stringify({ ...buildInitialKanban(['Backlog', 'Doing']), custom: 'keep destination' })
    );
    mock.save.mockResolvedValue(true);
    mock.window.showQuickPick.mockResolvedValue(undefined);
    mock.window.showOpenDialog.mockResolvedValue(undefined);
  });
  function addFamily() {
    const board = read(source);
    const original = board.lists[0].cards[0];
    board.lists.push({
      id: 'planned',
      title: 'Planned',
      cards: [
        { ...original, id: 'child', listId: 'planned', parentId: 'card' },
        { ...original, id: 'grandchild', listId: 'planned', parentId: 'child' },
      ],
    });
    board.lists[0].cards.push({ ...original, id: 'unrelated' });
    board.archive.cards.push({ ...original, id: 'archived-child', parentId: 'card' });
    mock.files.set(source.toString(), JSON.stringify(board));
    mock.files.set(destination.toString(), JSON.stringify(buildInitialKanban(['Planned', 'Doing'])));
  }
  it('creates a successor on the destination board when a transfer moves a recurring item into its last column', async () => {
    const original = read(source);
    original.lists.push({ id: 'done', title: 'Done', cards: [] });
    original.lists[0].cards[0].recurring = true;
    mock.files.set(source.toString(), JSON.stringify(original));
    const target = buildInitialKanban(['Backlog', 'Doing']);
    mock.files.set(destination.toString(), JSON.stringify(target));
    await transfer();
    const saved = read(destination);
    expect(saved.lists[0].cards[0]).toMatchObject({
      title: 'Story',
      description: 'Details',
      iteration: 1,
      recurring: true,
      checkboxes: [{ title: 'Keep task', checked: false }],
    });
    expect(saved.lists[1].cards[0]).toMatchObject({
      id: 'card',
      iteration: 0,
      recurrenceNextId: saved.lists[0].cards[0].id,
    });
    expect(read(source).lists[0].cards).toHaveLength(0);
    expect((await fromJson(JSON.stringify(saved))).lists[0].cards[0].iteration).toBe(1);
  });

  it('creates one new iteration of the whole family when a recurring parent transfers into the last column', async () => {
    addFamily();
    const board = read(source);
    board.lists[0].cards.find((card: { id: string }) => card.id === 'card').recurring = true;
    mock.files.set(source.toString(), JSON.stringify(board));
    await transfer();
    const target = read(destination);
    const successors = target.lists[0].cards.filter((card: { iteration?: number }) => card.iteration === 1);
    expect(successors).toHaveLength(4);
    const parent = successors.find((card: { title: string; parentId?: string }) => !card.parentId);
    const children = successors.filter((card: { parentId?: string }) => card.parentId === parent.id);
    expect(children).toHaveLength(2);
    const child = children.find((card: { id: string; title: string }) =>
      successors.some((candidate: { parentId?: string }) => candidate.parentId === card.id));
    expect(child).toBeDefined();
    expect(successors.filter((card: { parentId?: string }) => card.parentId === child.id)).toHaveLength(1);
    expect(successors.every((card: { listId: string }) => card.listId === target.lists[0].id)).toBe(true);
  });

  it('moves every descendant to its matching column, preserves links and keeps archived children archived', async () => {
    addFamily();
    await transfer();
    const target = read(destination);
    expect(target.lists[0].cards).toMatchObject([
      { id: 'child', parentId: 'card', listId: target.lists[0].id },
      { id: 'grandchild', parentId: 'child', listId: target.lists[0].id },
    ]);
    expect(target.lists[1].cards).toMatchObject([{ id: 'card' }]);
    expect(target.archive.cards).toMatchObject([{ id: 'archived-child', parentId: 'card' }]);
    expect(read(source).lists[0].cards.map((card: { id: string }) => card.id)).toEqual(['unrelated']);
    expect(read(source).lists[1].cards).toEqual([]);
    expect(read(source).archive.cards).toEqual([]);
    for (const card of [...target.lists.flatMap((list: { cards: unknown[] }) => list.cards), ...target.archive.cards]) {
      expect(card.columnHistory.at(-1)).toMatchObject({
        fromBoard: source.toString(),
        toBoard: destination.toString(),
      });
    }
  });
  it('offers the root parent for a nested child and moves the whole family when accepted', async () => {
    addFamily();
    mock.window.showInformationMessage.mockResolvedValueOnce('Move root and all children');
    await transferWorkItem(source as never, destination as never, 'planned', 'grandchild');
    expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
      expect.stringContaining('root parent "Story"'),
      expect.anything(),
      'Move root and all children',
      'Move this item and children'
    );
    expect(read(destination).lists.flatMap((list: { cards: unknown[] }) => list.cards)).toHaveLength(3);
    expect(read(destination).archive.cards).toHaveLength(1);
  });
  it('can move only a child subtree, detaching its root and preserving descendant links', async () => {
    addFamily();
    mock.window.showInformationMessage.mockResolvedValueOnce('Move this item and children');
    await transferWorkItem(source as never, destination as never, 'planned', 'child');
    const moved = read(destination).lists[0].cards;
    expect(moved[0]).toMatchObject({ id: 'child' });
    expect(moved[0].parentId).toBeUndefined();
    expect(moved[1]).toMatchObject({ id: 'grandchild', parentId: 'child' });
    expect(read(source).lists[0].cards.map((card: { id: string }) => card.id)).toEqual(['card', 'unrelated']);
  });
  it('does not change either board when the parent prompt is canceled', async () => {
    addFamily();
    const before = new Map(mock.files);
    mock.window.showInformationMessage.mockResolvedValueOnce(undefined);
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Destination', uri: destination } as never);
    expect(await moveWorkItem(source as never, 'planned', 'child')).toBe(false);
    expect(mock.files).toEqual(before);
    expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  });
  it('falls back independently for a descendant whose column is missing', async () => {
    addFamily();
    mock.files.set(destination.toString(), JSON.stringify(buildInitialKanban(['Inbox', 'Doing'])));
    await transfer();
    expect(read(destination).lists[0].cards.map((card: { id: string }) => card.id)).toEqual(['child', 'grandchild']);
    expect(read(destination).lists[1].cards[0].id).toBe('card');
  });
  it('moves a deeply nested family without losing any parent links', async () => {
    const board = read(source);
    const original = board.lists[0].cards[0];
    for (let index = 0; index < 1200; index++) {
      board.lists[0].cards.push({
        ...original,
        id: `nested-${index}`,
        parentId: index === 0 ? 'card' : `nested-${index - 1}`,
      });
    }
    mock.files.set(source.toString(), JSON.stringify(board));
    mock.window.showInformationMessage.mockResolvedValueOnce('Move root and all children');
    await transferWorkItem(source as never, destination as never, 'doing', 'nested-1199');
    const moved = read(destination).lists[1].cards;
    expect(moved).toHaveLength(1201);
    expect(moved[1200]).toMatchObject({ id: 'nested-1199', parentId: 'nested-1198' });
    expect(read(source).lists[0].cards).toEqual([]);
  });
  it('preserves edits made while the parent prompt is open', async () => {
    addFamily();
    const changed = read(source);
    changed.lists[0].cards[0].title = 'Edited while prompting';
    const changedText = JSON.stringify(changed);
    const beforeDestination = mock.files.get(destination.toString());
    mock.window.showInformationMessage.mockImplementationOnce(async () => {
      mock.files.set(source.toString(), changedText);
      return 'Move root and all children';
    });
    await expect(transferWorkItem(source as never, destination as never, 'planned', 'child')).rejects.toThrow(
      'changed during the move'
    );
    expect(mock.files.get(source.toString())).toBe(changedText);
    expect(mock.files.get(destination.toString())).toBe(beforeDestination);
    expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  });
  it('rejects a descendant collision without changing either board', async () => {
    addFamily();
    const target = read(destination);
    target.archive.cards.push({ ...read(source).lists[1].cards[1] });
    mock.files.set(destination.toString(), JSON.stringify(target));
    const before = new Map(mock.files);
    await expect(transfer()).rejects.toThrow('already contains');
    expect(mock.files).toEqual(before);
    expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  });
  it('rejects cyclic parent links without hanging or changing either board', async () => {
    addFamily();
    const board = read(source);
    board.lists[0].cards[0].parentId = 'grandchild';
    mock.files.set(source.toString(), JSON.stringify(board));
    const before = new Map(mock.files);
    await expect(transfer()).rejects.toThrow('cycle');
    expect(mock.files).toEqual(before);
  });
  it.each([1, 2])('restores the entire family when save %s fails', async (saveNumber) => {
    addFamily();
    const before = new Map(mock.files);
    if (saveNumber === 2) mock.save.mockResolvedValueOnce(true);
    mock.save.mockResolvedValueOnce(false);
    await expect(transfer()).rejects.toThrow('Could not save');
    expect(mock.files).toEqual(before);
  });
  it('moves to the matching column, retains the item and metadata, and imports its labels', async () => {
    const original = read(source).lists[0].cards[0];
    await transfer();
    const target = read(destination);
    expect(read(source).lists[0].cards).toEqual([]);
    expect(target.lists[0].cards).toEqual([]);
    expect(target.lists[1].cards).toMatchObject([{ ...original, listId: target.lists[1].id }]);
    expect(target.lists[1].cards[0].columnHistory[0]).toMatchObject({
      fromColumnTitle: 'Doing',
      toColumnTitle: 'Doing',
      fromBoard: source.toString(),
      toBoard: destination.toString(),
    });
    expect(target.settings.labels).toContainEqual(original.labels[0]);
    expect(target.custom).toBe('keep destination');
    expect(read(source).custom).toBe('keep source');
    const decoded = await fromJson(mock.files.get(destination.toString())!);
    expect(decoded.lists[1].cards[0]).toMatchObject({ adoWorkItem: 123671, smItem: 'RITM8176321' });
  });
  it('matches the column name when source and destination column orders are reversed', async () => {
    const original = read(source);
    original.lists[0].title = 'Planned';
    original.lists.unshift({ id: 'intend', title: 'Intend', cards: [] });
    mock.files.set(source.toString(), JSON.stringify(original));
    mock.files.set(destination.toString(), JSON.stringify(buildInitialKanban(['Planned', 'Intend'])));
    await transfer();
    const target = read(destination);
    expect(target.lists[0].cards[0]).toMatchObject({ title: 'Story', listId: target.lists[0].id });
    expect(target.lists[1].cards).toEqual([]);
  });
  it('uses the first column when the destination has no exact name match', async () => {
    mock.files.set(destination.toString(), JSON.stringify(buildInitialKanban(['Inbox', 'Done'])));
    await transfer();
    expect(read(destination).lists[0].cards[0].title).toBe('Story');
    expect(read(destination).lists[1].cards).toHaveLength(0);
  });
  it('appends to existing destination cards', async () => {
    const target = read(destination);
    target.lists[1].cards.push({ ...read(source).lists[0].cards[0], id: 'other', listId: target.lists[1].id });
    mock.files.set(destination.toString(), JSON.stringify(target));
    await transfer();
    expect(read(destination).lists[1].cards.map((item: { id: string }) => item.id)).toEqual(['other', 'card']);
  });
  it.each(['empty', 'invalid', 'duplicate', 'same', 'removed'])(
    'leaves the source intact for a %s destination or item',
    async (kind) => {
      const before = mock.files.get(source.toString());
      if (kind === 'empty')
        mock.files.set(destination.toString(), JSON.stringify({ ...buildInitialKanban(['Placeholder']), lists: [] }));
      if (kind === 'invalid') mock.files.set(destination.toString(), 'invalid');
      if (kind === 'duplicate') mock.files.set(destination.toString(), before!);
      await expect(
        kind === 'same'
          ? transferWorkItem(source as never, source as never, 'doing', 'card')
          : kind === 'removed'
            ? transferWorkItem(source as never, destination as never, 'doing', 'missing')
            : transfer()
      ).rejects.toThrow();
      expect(mock.files.get(source.toString())).toBe(before);
      expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
    }
  );
  it.each([1, 2])('restores both documents when save %s fails', async (saveNumber) => {
    const before = new Map(mock.files);
    if (saveNumber === 2) mock.save.mockResolvedValueOnce(true);
    mock.save.mockResolvedValueOnce(false);
    await expect(transfer()).rejects.toThrow('Could not save');
    expect(mock.files).toEqual(before);
  });
  it('does not change either board when destination selection is canceled', async () => {
    const before = new Map(mock.files);
    expect(await moveWorkItem(source as never, 'doing', 'card')).toBe(false);
    expect(mock.files).toEqual(before);
  });
  it('uses the selected board from the picker', async () => {
    mock.window.showQuickPick.mockResolvedValueOnce({ label: 'Destination', uri: destination } as never);
    expect(await moveWorkItem(source as never, 'doing', 'card')).toBe(true);
    expect(read(source).lists[0].cards).toHaveLength(0);
  });
});
