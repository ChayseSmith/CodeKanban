import * as vscode from 'vscode';
import { appendFile } from 'node:fs/promises';
import * as path from 'node:path';
import { homedir } from 'node:os';
import { updateAudit, type AuditEntry } from './auditHistory';
import { fromJson, type Kanban } from './kanban/models/kanban';
import { randomUUID } from 'node:crypto';

export function configuredMasterBoard(): vscode.Uri | undefined {
  const value = vscode.workspace.getConfiguration().get<string>('code-kanban.master-board')?.trim();
  if (!value) return undefined;
  const expanded = value.startsWith('~/') || value.startsWith('~\\') ? path.join(homedir(), value.slice(2)) : value;
  if (path.isAbsolute(expanded)) return vscode.Uri.file(expanded);
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(expanded)) return vscode.Uri.parse(expanded);
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder ? vscode.Uri.joinPath(folder.uri, expanded.replaceAll('\\', '/')) : undefined;
}
export function actionLogUri(master: vscode.Uri): vscode.Uri {
  return vscode.Uri.joinPath(master, '..', `${master.path.split('/').at(-1)}.log`);
}
export function auditLogDetails(entry: AuditEntry) {
  return {
    timestamp: entry.at,
    event: 'board-change',
    action: entry.action,
    board: { uri: entry.boardId, name: entry.boardLabel },
    previousBoard: entry.previousBoardId,
    column: { id: entry.card?.listId, name: entry.column },
    workItem: entry.card ? { id: entry.card.id, title: entry.card.title, parentId: entry.card.parentId } : undefined,
  };
}
export class ActionLog {
  private pending: Promise<void> = Promise.resolve();
  private readonly sessionId = randomUUID();
  constructor(
    private readonly report: (error: unknown) => void = (error) => console.warn('Code Kanban action log:', error)
  ) {}
  write(master: vscode.Uri | undefined, records: Array<Record<string, unknown>>): Promise<void> {
    if (!master || !records.length) return this.pending;
    const target = actionLogUri(master);
    const text =
      records
        .map((record) =>
          JSON.stringify({
            timestamp: new Date().toISOString(),
            sessionId: this.sessionId,
            processId: process.pid,
            ...record,
          })
        )
        .join('\n') + '\n';
    this.pending = this.pending
      .then(async () => {
        if (target.scheme === 'file') await appendFile(target.fsPath, text, 'utf8');
        else {
          let previous: Uint8Array = new Uint8Array();
          try {
            previous = await vscode.workspace.fs.readFile(target);
          } catch (error) {
            if (!(error instanceof vscode.FileSystemError) || error.code !== 'FileNotFound') throw error;
          }
          const next = Buffer.concat([previous, Buffer.from(text, 'utf8')]);
          await vscode.workspace.fs.writeFile(target, next);
        }
      })
      .catch((error) => {
        this.report(error);
      });
    return this.pending;
  }
}
export const masterActionLog = new ActionLog();

/** Save events originate in this window; filesystem observations in other windows never write change logs. */
export class SavedBoardLog {
  private baselines = new Map<string, string>();
  private pending: Promise<void> = Promise.resolve();
  constructor(
    private readonly master: () => vscode.Uri | undefined,
    private readonly writer: Pick<ActionLog, 'write'> = masterActionLog
  ) {}
  opened(document: Pick<vscode.TextDocument, 'uri' | 'getText'>) {
    if (document.uri.path.endsWith('.kanban')) this.baselines.set(document.uri.toString(), document.getText());
  }
  externallyReloaded(
    document: Pick<vscode.TextDocument, 'uri' | 'getText'> & { isDirty?: boolean },
    contentChanged: boolean
  ) {
    if (contentChanged && document.isDirty === false) this.opened(document);
  }
  saved(document: Pick<vscode.TextDocument, 'uri' | 'getText'>): Promise<void> {
    if (!document.uri.path.endsWith('.kanban')) return this.pending;
    const uri = document.uri,
      after = document.getText(),
      before = this.baselines.get(uri.toString());
    this.baselines.set(uri.toString(), after);
    if (before === after) return this.pending;
    const master = this.master();
    this.pending = this.pending
      .then(async () => {
        if (!master) return;
        await fromJson(after);
        const board = JSON.parse(after) as Kanban;
        if (before === undefined) {
          await this.writer.write(master, [{ event: 'board-saved', board: { uri: uri.toString(), name: uri.fsPath } }]);
          return;
        }
        let previous: Kanban;
        try {
          await fromJson(before);
          previous = JSON.parse(before) as Kanban;
        } catch {
          previous = { lists: [], archive: { lists: [], cards: [] }, settings: { labels: [] } };
        }
        const entries: AuditEntry[] = [];
        const baseline = { id: uri.toString(), label: uri.fsPath, board: previous };
        updateAudit(
          { initialized: true, boards: [baseline], entries: [] },
          [{ ...baseline, board }],
          new Date().toISOString(),
          1,
          (entry) => entries.push(entry)
        );
        await this.writer.write(master, entries.map(auditLogDetails));
      })
      .catch((error) => console.warn('Code Kanban saved-board logging:', error));
    return this.pending;
  }
}
