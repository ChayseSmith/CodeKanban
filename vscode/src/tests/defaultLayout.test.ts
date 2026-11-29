import { beforeEach, expect, it, vi } from 'vitest';
import { ensureDefaultLayout, matchesDefaultLayout, migrateDefaultLayout } from '../defaultLayout';
import { buildInitialKanban } from '../buildInitialKanban';
import { fromJson, newCard } from '../kanban/models/kanban';
import * as mock from './vscodeMock';
const uri = mock.Uri.parse('file:///workspace/board.kanban');
const template = () => {
  const board = buildInitialKanban(['Planned', 'Intend']);
  board.lists[0].color = '#123456';
  board.lists[0].cards.push({ ...newCard('template', board.lists[0].id), title: 'Do not import' });
  return board;
};
const original = () => {
  const board = buildInitialKanban(['Intend', 'Planned', 'Other']);
  board.lists.forEach((list, index) => {
    list.id = `column-${index}`;
    list.cards.push({ ...newCard(`card-${index}`, list.id), title: list.title });
  });
  board.lists[1].cards[0].parentId = 'card-0';
  board.lists[1].cards.push({ ...newCard('stale', 'missing'), title: 'Stale' });
  board.archive.cards.push({ ...newCard('archived', 'old'), title: 'Archived' });
  return board;
};
beforeEach(() => {
  vi.clearAllMocks();
  mock.files.clear();
  for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
  mock.configuration['code-kanban.default-template'] = template();
  mock.files.set(uri.toString(), JSON.stringify(original()));
  mock.save.mockResolvedValue(true);
  mock.window.showInformationMessage.mockResolvedValue(undefined);
});
it('compares only column layout and colors, ignoring IDs and work items', () => {
  const first = template(),
    second = template();
  second.lists[0].cards = [];
  expect(matchesDefaultLayout(first, second)).toBe(true);
  second.lists.reverse();
  expect(matchesDefaultLayout(first, second)).toBe(false);
  second.lists.reverse();
  second.lists[0].color = '#654321';
  expect(matchesDefaultLayout(first, second)).toBe(false);
});
it('migrates by name, repairs stale and unmatched items, preserves archives, and ignores template items', () => {
  const board = original(),
    before = JSON.stringify(board);
  const migrated = migrateDefaultLayout(board, template());
  expect(migrated.lists.map((list) => [list.id, list.title, list.color])).toEqual([
    ['column-1', 'Planned', '#123456'],
    ['column-0', 'Intend', undefined],
  ]);
  expect(migrated.lists[0].cards.map((card) => card.id)).toEqual(['card-1', 'stale', 'card-2']);
  expect(migrated.lists[0].cards.every((card) => card.listId === 'column-1')).toBe(true);
  expect(migrated.lists[0].cards[0].parentId).toBe('card-0');
  expect(migrated.archive).toEqual(board.archive);
  expect(JSON.stringify(board)).toBe(before);
});
it('saves No as a flag that survives normal decoding and suppresses later prompts', async () => {
  mock.window.showInformationMessage.mockResolvedValue('No');
  const doc = await mock.workspace.openTextDocument(uri);
  await ensureDefaultLayout(doc as never);
  expect(mock.window.showInformationMessage).toHaveBeenCalledWith(
    "This board doesn't match the default.",
    { modal: true, detail: 'Should I migrate to use default settings?' },
    'Yes',
    'No'
  );
  const decoded = await fromJson(doc.getText());
  expect(decoded.settings.skipDefaultLayoutPrompt).toBe(true);
  expect(decoded.lists.map((list) => list.title)).toEqual(['Intend', 'Planned', 'Other']);
  await ensureDefaultLayout(doc as never);
  expect(mock.window.showInformationMessage).toHaveBeenCalledTimes(1);
  await ensureDefaultLayout(doc as never, true);
  expect(JSON.parse(doc.getText()).lists.map((list: { title: string }) => list.title)).toEqual(['Planned', 'Intend']);
  expect(JSON.parse(doc.getText()).settings.skipDefaultLayoutPrompt).toBe(false);
});
it('applies Yes and leaves matching boards or dismissed prompts untouched', async () => {
  const doc = await mock.workspace.openTextDocument(uri);
  expect(await ensureDefaultLayout(doc as never)).toBe(false);
  expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  mock.window.showInformationMessage.mockResolvedValue('Yes');
  expect(await ensureDefaultLayout(doc as never)).toBe(true);
  expect(matchesDefaultLayout(JSON.parse(doc.getText()), template())).toBe(true);
  mock.window.showInformationMessage.mockClear();
  expect(await ensureDefaultLayout(doc as never)).toBe(false);
  expect(mock.window.showInformationMessage).not.toHaveBeenCalled();
});
it('rejects empty templates and restores the document on save failure', async () => {
  const doc = await mock.workspace.openTextDocument(uri),
    before = doc.getText();
  mock.configuration['code-kanban.default-template'] = { ...template(), lists: [] };
  await expect(ensureDefaultLayout(doc as never, true)).rejects.toThrow('at least one column');
  expect(doc.getText()).toBe(before);
  mock.configuration['code-kanban.default-template'] = template();
  mock.save.mockResolvedValue(false);
  await expect(ensureDefaultLayout(doc as never, true)).rejects.toThrow('could not be saved');
  expect(doc.getText()).toBe(before);
});
