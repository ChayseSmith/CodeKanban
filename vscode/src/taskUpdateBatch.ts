import * as vscode from 'vscode';
import { fromJson, type Kanban } from './kanban/models/kanban';

export type TaskChange = { requestId: string; boardId: string; listId: string; cardId: string; taskId: string; fields: { checked?: boolean; title?: string } };
export class TaskUpdateBatch {
  private changes: TaskChange[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private running?: Promise<void>;
  constructor(private readonly run: (changes: TaskChange[]) => Promise<void>) {}
  add(change: TaskChange) {
    this.changes.push(change);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => { void this.flush().catch(() => undefined); }, 4000);
  }
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.running) {
      await this.running;
      return this.flush();
    }
    const changes = this.changes.splice(0);
    if (!changes.length) return;
    const run = this.run(changes);
    this.running = run;
    try { await run; }
    catch (error) { this.changes.unshift(...changes); throw error; }
    finally { if (this.running === run) this.running = undefined; }
  }
}
export function parseTaskChange(message: Record<string, unknown>, boardId?: string): TaskChange {
  const fields = message.fields as TaskChange['fields'] | undefined;
  if (typeof message.requestId !== 'string' || typeof (boardId ?? message.boardId) !== 'string' ||
      typeof message.listId !== 'string' || typeof message.cardId !== 'string' || typeof message.taskId !== 'string' ||
      !fields || (fields.checked !== undefined && typeof fields.checked !== 'boolean') ||
      (fields.title !== undefined && typeof fields.title !== 'string')) throw new Error('Invalid task update.');
  return { requestId: message.requestId, boardId: boardId ?? message.boardId as string,
    listId: message.listId, cardId: message.cardId, taskId: message.taskId,
    fields: { ...(fields.checked === undefined ? {} : { checked: fields.checked }), ...(fields.title === undefined ? {} : { title: fields.title }) } };
}
export async function saveTaskChanges(changes: TaskChange[]) {
  const ids = [...new Set(changes.map((change) => change.boardId))];
  for (const id of ids) {
    const uri = vscode.Uri.parse(id);
    const document = await vscode.workspace.openTextDocument(uri);
    const before = document.getText();
    await fromJson(before);
    const board = JSON.parse(before) as Kanban;
    for (const change of changes.filter((item) => item.boardId === id)) {
      const cards = board.lists.flatMap((list) => list.cards).filter((item) => item.id === change.cardId);
      const tasks = cards.length === 1 ? cards[0].checkboxes.filter((item) => item.id === change.taskId) : [];
      const task = tasks.length === 1 ? tasks[0] : undefined;
      if (!task) throw new Error(`A task was moved or removed on ${uri.fsPath}; its changes could not be saved.`);
      Object.assign(task, change.fields);
    }
    if (document.getText() !== before) throw new Error(`The board changed while updating tasks: ${uri.fsPath}`);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(uri, new vscode.Range(0, 0, document.lineCount, 0), JSON.stringify(board, null, 2));
    if (!(await vscode.workspace.applyEdit(edit)) || !(await document.save())) throw new Error(`Could not save tasks on ${uri.fsPath}.`);
  }
}

/** Allow a pending source-board edit to follow our just-saved task changes without losing them. */
export function canRebaseTaskChanges(baseText: string, currentText: string, proposed: Kanban): boolean {
  try {
    const base = JSON.parse(baseText) as Kanban;
    const current = JSON.parse(currentText) as Kanban;
    const allCards = (board: Kanban) => [...board.lists.flatMap((list) => list.cards), ...board.archive.cards];
    const currentCards = allCards(current);
    const proposedCards = allCards(proposed);
    for (const original of allCards(base)) {
      const latest = currentCards.find((card) => card.id === original.id);
      if (!latest) continue;
      const candidate = proposedCards.find((card) => card.id === original.id);
      for (const task of original.checkboxes) {
        const updated = latest.checkboxes.find((item) => item.id === task.id);
        if (!updated) continue;
        const desired = candidate?.checkboxes.find((item) => item.id === task.id);
        for (const field of ['checked', 'title'] as const) {
          if (task[field] === updated[field]) continue;
          if (desired && desired[field] !== updated[field]) return false;
          if (field === 'checked') task.checked = updated.checked;
          else task.title = updated.title;
        }
      }
    }
    return JSON.stringify(base) === JSON.stringify(current);
  } catch { return false; }
}
