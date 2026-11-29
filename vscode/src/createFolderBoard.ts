import * as vscode from 'vscode';
import { createDefaultBoard } from './createDefaultBoard';

/** Explorer passes the clicked resource followed by the current selection. */
export async function createFolderBoard(folder?: vscode.Uri, selection?: vscode.Uri[]): Promise<void> {
  if (!folder || (selection && (selection.length !== 1 || selection[0].toString() !== folder.toString()))) return;
  try {
    if (!((await vscode.workspace.fs.stat(folder)).type & vscode.FileType.Directory)) return;
    const target = vscode.Uri.joinPath(folder, '.todo.kanban');
    let exists = false;
    try {
      await vscode.workspace.fs.stat(target);
      exists = true;
    } catch (error) {
      if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') throw error;
    }
    if (exists) {
      await vscode.commands.executeCommand('code-kanban.open-workspace-board', target);
      return;
    }
    const board = await createDefaultBoard(folder);
    const edit = new vscode.WorkspaceEdit();
    edit.createFile(target, { overwrite: false, ignoreIfExists: false });
    edit.insert(target, new vscode.Position(0, 0), JSON.stringify(board, null, 2));
    if (!(await vscode.workspace.applyEdit(edit)))
      throw new Error('The board could not be created. It may already exist.');
    const document = await vscode.workspace.openTextDocument(target);
    if (!(await document.save()))
      throw new Error('The board was created but could not be saved. Its contents remain in the editor.');
    await vscode.commands.executeCommand('code-kanban.cache-board', target);
    await vscode.commands.executeCommand('vscode.openWith', target, 'code-kanban.edit');
  } catch (error) {
    await vscode.window.showErrorMessage(
      `Cannot create board: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}
