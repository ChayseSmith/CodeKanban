import { beforeEach, expect, it, vi } from 'vitest';
import { createFolderBoard } from '../createFolderBoard';
import { buildInitialKanban } from '../buildInitialKanban';
import * as mock from './vscodeMock';
const folder = mock.Uri.parse('file:///workspace/folder%20name');
const target = mock.Uri.joinPath(folder, '.todo.kanban');
beforeEach(() => {
  vi.clearAllMocks();
  mock.files.clear();
  for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
  mock.configuration['code-kanban.default-lists'] = ['First', 'Last'];
  mock.save.mockResolvedValue(true);
  mock.workspace.fs.stat.mockImplementation(async (uri: mock.Uri) => {
    if (uri.toString() === folder.toString()) return { type: mock.FileType.Directory };
    if (mock.files.has(uri.toString())) return { type: mock.FileType.File };
    throw new mock.FileSystemError('FileNotFound');
  });
});
it('creates the default board inside the clicked folder and opens it', async () => {
  await createFolderBoard(folder as never, [folder] as never);
  expect(JSON.parse(mock.files.get(target.toString())!).lists.map((list: { title: string }) => list.title)).toEqual([
    'First',
    'Last',
  ]);
  expect(mock.save).toHaveBeenCalledOnce();
  expect(mock.commands.executeCommand).toHaveBeenCalledWith('vscode.openWith', target, 'code-kanban.edit');
});
it('uses the complete configured template', async () => {
  const template = buildInitialKanban(['Custom']);
  mock.configuration['code-kanban.default-template'] = template;
  await createFolderBoard(folder as never);
  expect(JSON.parse(mock.files.get(target.toString())!)).toEqual(template);
  expect(mock.commands.executeCommand).toHaveBeenCalledWith('code-kanban.cache-board', target);
});
it('opens an existing board in the workspace view without changing its contents', async () => {
  mock.files.set(target.toString(), 'existing content');
  await createFolderBoard(folder as never);
  expect(mock.files.get(target.toString())).toBe('existing content');
  expect(mock.commands.executeCommand).toHaveBeenCalledWith('code-kanban.open-workspace-board', target);
  expect(mock.save).not.toHaveBeenCalled();
  expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
});
it('does nothing for multiple selected items, files, or no folder', async () => {
  await createFolderBoard(folder as never, [folder, target] as never);
  await createFolderBoard();
  mock.files.set(target.toString(), 'file');
  await createFolderBoard(target as never);
  expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
});
it('does not create a file with an invalid template', async () => {
  mock.configuration['code-kanban.default-template'] = { invalid: true };
  await createFolderBoard(folder as never);
  expect(mock.files.has(target.toString())).toBe(false);
  expect(mock.window.showErrorMessage).toHaveBeenCalledWith(
    expect.stringContaining('Invalid code-kanban.default-template')
  );
});
it('reports filesystem errors instead of treating them as a missing file', async () => {
  mock.workspace.fs.stat.mockRejectedValueOnce(new mock.FileSystemError('NoPermissions'));
  await createFolderBoard(folder as never);
  expect(mock.workspace.applyEdit).not.toHaveBeenCalled();
  expect(mock.window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining('NoPermissions'));
});
