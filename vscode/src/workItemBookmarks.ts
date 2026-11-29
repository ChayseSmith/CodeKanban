import * as vscode from 'vscode';

export async function openWorkItemBookmark(uri: unknown, line: unknown, character: unknown): Promise<void> {
  if (
    typeof uri !== 'string' ||
    typeof line !== 'number' ||
    !Number.isInteger(line) ||
    line < 0 ||
    typeof character !== 'number' ||
    !Number.isInteger(character) ||
    character < 0
  )
    throw new Error('Invalid bookmark location.');
  const document = await vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
  const position = document.validatePosition(new vscode.Position(line, character));
  const editor = await vscode.window.showTextDocument(document, { selection: new vscode.Range(position, position) });
  editor.revealRange(new vscode.Range(position, position));
}
