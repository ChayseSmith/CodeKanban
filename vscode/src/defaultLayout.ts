import * as vscode from 'vscode';
import { createDefaultBoard } from './createDefaultBoard';
import { fromJson, recordColumnMove, type Kanban, type List } from './kanban/models/kanban';
import { uuid } from './kanban/utils';

export function matchesDefaultLayout(board: Kanban, template: Kanban): boolean {
  return (
    board.lists.length === template.lists.length &&
    board.lists.every((list, index) => {
      const target = template.lists[index];
      return list.title === target.title && (list.color ?? '').toLowerCase() === (target.color ?? '').toLowerCase();
    })
  );
}
export function migrateDefaultLayout(board: Kanban, template: Kanban): Kanban {
  if (!template.lists.length) throw new Error('The default template must contain at least one column.');
  const used = new Set<string>();
  const lists: List[] = template.lists.map((column) => {
    const existing = board.lists.find((list) => list.title === column.title && !used.has(list.id));
    const id = existing?.id ?? uuid();
    used.add(id);
    return { ...column, id, cards: [] };
  });
  for (const source of board.lists)
    for (const card of source.cards) {
      // A stale ownership reference is repaired into the first column.
      const target =
        (card.listId === source.id ? lists.find((list) => list.title === source.title) : undefined) ?? lists[0];
      target.cards.push({ ...recordColumnMove(card, source, target), listId: target.id });
    }
  return { ...board, lists, settings: { ...board.settings, skipDefaultLayoutPrompt: false } };
}

export async function ensureDefaultLayout(document: vscode.TextDocument, force = false): Promise<boolean> {
  const before = document.getText();
  await fromJson(before);
  const board = JSON.parse(before) as Kanban;
  if (!force && board.settings.skipDefaultLayoutPrompt) return false;
  const template = await createDefaultBoard(document.uri);
  if (!template.lists.length) throw new Error('The default template must contain at least one column.');
  if (!force && matchesDefaultLayout(board, template)) return false;
  const answer = force
    ? 'Yes'
    : await vscode.window.showInformationMessage(
        "This board doesn't match the default.",
        { modal: true, detail: 'Should I migrate to use default settings?' },
        'Yes',
        'No'
      );
  if (answer !== 'Yes' && answer !== 'No') return false;
  const updated =
    answer === 'Yes'
      ? migrateDefaultLayout(board, template)
      : {
          ...board,
          settings: { ...board.settings, skipDefaultLayoutPrompt: true },
        };
  if (document.getText() !== before)
    throw new Error('The board changed while the migration prompt was open. Please reopen it and try again.');
  const after = JSON.stringify(updated, null, 2);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), after);
  if (!(await vscode.workspace.applyEdit(edit))) throw new Error('The board layout could not be updated.');
  try {
    if (!(await document.save())) throw new Error('The board layout could not be saved.');
  } catch (error) {
    if (document.getText() === after) {
      const rollback = new vscode.WorkspaceEdit();
      rollback.replace(document.uri, new vscode.Range(0, 0, document.lineCount, 0), before);
      await vscode.workspace.applyEdit(rollback);
    }
    throw error;
  }
  return true;
}
