import * as vscode from 'vscode';
import { fromJson, type Kanban } from './kanban/models/kanban';

export function columnOnlyTemplate(board: Kanban): Kanban {
  if (!board.lists.length) throw new Error('A default template must have at least one column.');
  return {
    lists: board.lists.map(({ id, title, color }) => ({
      id,
      title,
      ...(color === undefined ? {} : { color }),
      cards: [],
    })),
    archive: { lists: [], cards: [] },
    settings: { labels: [] },
  };
}
export async function applyBoardDefault(uri: vscode.Uri): Promise<void> {
  const document = await vscode.workspace.openTextDocument(uri);
  const board = await fromJson(document.getText());
  const template = columnOnlyTemplate(board);
  const configuration = vscode.workspace.getConfiguration(undefined, uri);
  const existing = configuration.inspect?.('code-kanban.default-template');
  const target =
    existing?.workspaceFolderValue !== undefined
      ? vscode.ConfigurationTarget.WorkspaceFolder
      : existing?.workspaceValue !== undefined
        ? vscode.ConfigurationTarget.Workspace
        : vscode.ConfigurationTarget.Global;
  await configuration.update('code-kanban.default-template', template, target);
}
