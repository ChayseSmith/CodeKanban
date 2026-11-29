import { randomUUID } from 'node:crypto';
import * as vscode from 'vscode';
import { newCard, type Kanban } from './kanban/models/kanban';

export const selectionLines = (text: string): string[] =>
  text
    .split(/\r\n|\n|\r/)
    .map((line) => line.trim())
    .filter(Boolean);

export function timestampTitle(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getFullYear() % 100)} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function appendSelection(
  board: Kanban,
  lines: string[],
  column: string,
  title?: string,
  parented = false
): number {
  if (parented) {
    const first = board.lists[0];
    if (!first) throw new Error('The selected board has no columns. Add a column first.');
    if (!title?.trim()) throw new Error('Enter a parent work item title.');
    const parent = { ...newCard(randomUUID(), first.id), title: title.trim() };
    first.cards.push(
      parent,
      ...lines.map((line) => ({ ...newCard(randomUUID(), first.id), title: line, parentId: parent.id }))
    );
    return lines.length + 1;
  }
  const normalized = column.trim().toLowerCase();
  const list =
    board.lists.find((list) => list.id === column) ??
    board.lists.find((list) => normalized && list.title.trim().toLowerCase() === normalized) ??
    board.lists[0];
  if (!list) throw new Error('The selected board has no columns. Add a column first.');
  const cards =
    title === undefined
      ? lines.map((line) => ({ ...newCard(randomUUID(), list.id), title: line }))
      : [
          {
            ...newCard(randomUUID(), list.id),
            title,
            checkboxes: lines.map((line) => ({ id: randomUUID(), title: line, checked: false })),
          },
        ];
  list.cards.push(...cards);
  return cards.length;
}

export async function addEditorSelection(
  asTasks: boolean | 'parented',
  captureTarget: () => Promise<(lines: string[], title?: string) => Promise<void>>
): Promise<void> {
  try {
    const editor = vscode.window.activeTextEditor;
    const lines = editor ? selectionLines(editor.document.getText(editor.selection)) : [];
    if (!lines.length) {
      await vscode.window.showInformationMessage('Select one or more nonblank lines to add to Code Kanban.');
      return;
    }
    const add = await captureTarget();
    let title: string | undefined;
    if (asTasks) {
      const value = timestampTitle();
      title = await vscode.window.showInputBox({
        title:
          asTasks === 'parented' ? 'Add Selection as Parented Work Items' : 'Add Selection as Tasks in a Work Item',
        prompt: 'Work item title',
        value,
        valueSelection: [0, value.length],
        validateInput: (input) => (input.trim() ? undefined : 'Enter a work item title.'),
      });
      if (title === undefined) return;
      title = title.trim();
      if (!title) return;
    }
    await add(lines, title);
  } catch (error) {
    await vscode.window.showErrorMessage(`Code Kanban: ${error instanceof Error ? error.message : String(error)}`);
  }
}
