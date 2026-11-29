import { afterEach, describe, expect, it, vi } from 'vitest';
import { addEditorSelection, appendSelection, selectionLines, timestampTitle } from '../selectionWorkItems';
import { buildInitialKanban } from '../buildInitialKanban';
import { window } from './vscodeMock';

afterEach(() => {
  window.activeTextEditor = undefined;
  vi.clearAllMocks();
});

describe('editor selection commands', () => {
  it('splits line endings, trims whitespace, and skips empty lines', () => {
    expect(selectionLines(' One\r\n\r\n Two \nThree\rFour')).toEqual(['One', 'Two', 'Three', 'Four']);
  });
  it('adds separate cards to the named default and falls back to the first column', () => {
    const board = buildInitialKanban(['First', 'Inbox']);
    appendSelection(board, ['One', 'Two'], ' inbox ');
    expect(board.lists[1].cards.map((card) => card.title)).toEqual(['One', 'Two']);
    expect(new Set(board.lists[1].cards.map((card) => card.id)).size).toBe(2);
    appendSelection(board, ['Fallback'], 'Missing');
    expect(board.lists[0].cards[0].title).toBe('Fallback');
  });
  it('creates one titled card with unchecked tasks in the column identified by ID', () => {
    const board = buildInitialKanban(['First', 'Inbox']);
    appendSelection(board, ['One', 'Two'], board.lists[1].id, 'My tasks');
    expect(board.lists[1].cards).toHaveLength(1);
    expect(board.lists[1].cards[0]).toMatchObject({
      title: 'My tasks',
      listId: board.lists[1].id,
      checkboxes: [
        { title: 'One', checked: false },
        { title: 'Two', checked: false },
      ],
    });
  });
  it('creates a parent and a child per selected line in the first column despite another default column', () => {
    const board = buildInitialKanban(['First', 'Inbox']);
    expect(appendSelection(board, ['One', 'Two', 'One'], 'Inbox', 'Parent', true)).toBe(4);
    const [parent, ...children] = board.lists[0].cards;
    expect(parent.title).toBe('Parent');
    expect(parent.parentId).toBeUndefined();
    expect(children.map((card) => card.title)).toEqual(['One', 'Two', 'One']);
    expect(
      children.every(
        (card) => card.parentId === parent.id && card.listId === board.lists[0].id && !card.checkboxes.length
      )
    ).toBe(true);
    expect(new Set(board.lists[0].cards.map((card) => card.id)).size).toBe(4);
    expect(board.lists[1].cards).toEqual([]);
  });
  it('uses a preselected date/time prompt for parented work items and trims the confirmed title', async () => {
    window.activeTextEditor = { document: { getText: () => ' One\n\n Two ' }, selection: {} };
    window.showInputBox.mockResolvedValueOnce(' Parent title ');
    const add = vi.fn();
    await addEditorSelection('parented', async () => add);
    const options = window.showInputBox.mock.calls[0][0] as { title: string; value: string; valueSelection: number[] };
    expect(options.title).toBe('Add Selection as Parented Work Items');
    expect(options.value).toMatch(/^\d{2}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(options.valueSelection).toEqual([0, options.value.length]);
    expect(add).toHaveBeenCalledWith(['One', 'Two'], 'Parent title');
  });
  it('creates nothing when the parent title prompt is cancelled or blank', async () => {
    window.activeTextEditor = { document: { getText: () => 'One' }, selection: {} };
    const add = vi.fn();
    for (const value of [undefined, '   ']) {
      window.showInputBox.mockResolvedValueOnce(value);
      await addEditorSelection('parented', async () => add);
    }
    expect(add).not.toHaveBeenCalled();
  });
  it('formats a local timestamp and preselects the entire suggested title', async () => {
    expect(timestampTitle(new Date(2026, 0, 2, 3, 4, 5))).toBe('01-02-26 03:04:05');
    window.activeTextEditor = { document: { getText: () => 'One\nTwo' }, selection: {} };
    window.showInputBox.mockResolvedValueOnce('My title');
    const add = vi.fn();
    await addEditorSelection(true, async () => add);
    const options = window.showInputBox.mock.calls[0][0] as { value: string; valueSelection: number[] };
    expect(options.valueSelection).toEqual([0, options.value.length]);
    expect(add).toHaveBeenCalledWith(['One', 'Two'], 'My title');
  });
  it('does not write when the title prompt is cancelled or the selection is empty', async () => {
    window.activeTextEditor = { document: { getText: () => 'One' }, selection: {} };
    window.showInputBox.mockResolvedValueOnce(undefined);
    const add = vi.fn();
    const capture = vi.fn(async () => add);
    await addEditorSelection(true, capture);
    expect(add).not.toHaveBeenCalled();
    window.activeTextEditor = undefined;
    capture.mockClear();
    await addEditorSelection(false, capture);
    expect(capture).not.toHaveBeenCalled();
  });
});
